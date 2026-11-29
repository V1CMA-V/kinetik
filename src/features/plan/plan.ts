/**
 * Financial plan, month by month (pure, no React/Supabase).
 *
 * Projects what's left of each month and where it goes, in phases:
 * 1. Pay off the debt with interest: card debt minus the MSI installments not
 *    billed yet (those are paid month by month, at 0%). The money in your
 *    payment accounts goes to it first.
 * 2. Build the emergency fund.
 * 3. Your savings goals, one after the other (by target date, then the order given).
 * Each phase starts when the previous one is done; what's left after every
 * phase is `free`.
 *
 * Month by month:
 * - Income: only the fixed pay of the schedule (never variable income), paydays
 *   after `today`.
 * - MSI: installments billed in the month (by the card's cut, same rule as budgets).
 * - Budgets work as the month's spending: per category, the larger of its budget
 *   and its MSI (a budget already includes the MSI of its category, so they
 *   aren't counted twice). MSI of categories without a budget count in full.
 * - The current month only counts what's left of it: paydays after today, MSI
 *   cut after today and the budgets prorated to the days left.
 * - A month that spends more than it earns adds the difference to the debt.
 * - Interest isn't projected: the plan is an estimate to steer by, not a statement.
 */
import { installmentCuts } from '@/features/accounts/credit-card';
import { amountInMonth, type BudgetExpense } from '@/features/budgets/progress';
import { type IncomeSchedule, paydaysBetween } from '@/features/income/schedule';
import { addDays, addMonths, monthRange, parseISODate } from '@/lib/date';

/** Months projected (the current one included). */
export const PLAN_MONTHS = 36;

const FALLBACK_CATEGORY = 'Otros';

export type PlanCard = {
  accountId: string;
  name: string;
  /** What's owed on the card (0 or more). */
  debt: number;
  /** MSI installments not billed yet (part of `debt`). */
  msiPending: number;
};

export type PlanGoal = {
  id: string;
  name: string;
  target: number;
  saved: number;
  targetDate: string | null;
};

export type PlanEmergencyFund = {
  /** Goal that holds it, `null` when the plan suggests one. */
  goalId: string | null;
  target: number;
  saved: number;
};

export type PlanInput = {
  /** `YYYY-MM-DD`. */
  today: string;
  /** `null` = no income profile (nothing to plan with). */
  income: IncomeSchedule | null;
  budgets: { category: string; amount: number }[];
  /** Card expenses; only MSI ones (`installment_months`) are used. */
  expenses: (BudgetExpense & { account_id: string })[];
  cards: PlanCard[];
  /** Money in the accounts you pay your cards with. */
  available: number;
  emergency: PlanEmergencyFund;
  /** Active goals (the emergency fund's goal left out). */
  goals: PlanGoal[];
  months?: number;
};

export type PlanAllocation = { phaseId: string; amount: number };

export type PlanMonth = {
  /** First day of the month, `YYYY-MM-01`. */
  month: string;
  /** The current month: only what's left of it is counted. */
  partial: boolean;
  income: number;
  msi: number;
  /** Spending on top of the MSI (budgets minus the MSI already in them). */
  budgets: number;
  /** income - msi - budgets (negative = the month adds debt). */
  surplus: number;
  allocations: PlanAllocation[];
  /** Surplus left after every phase. */
  free: number;
  /** Debt with interest at the end of the month. */
  debtLeft: number;
};

export type PlanPhaseKind = 'debt' | 'emergency' | 'goal';

export type PlanPhase = {
  /** `debt`, `emergency` or the goal id. */
  id: string;
  kind: PlanPhaseKind;
  name: string;
  /** Amount to reach (the debt to pay off, for `debt`). */
  target: number;
  /** Already covered when the plan starts. */
  startingAmount: number;
  /** Month in which it's done; `null` when not within the horizon. */
  doneMonth: string | null;
  /** Done before the plan starts. */
  doneAlready: boolean;
  /** Month it starts receiving money (`null` if it never does within the horizon). */
  startMonth: string | null;
  /** The goal's own target date. */
  targetDate: string | null;
  /** Emergency fund suggested by the plan (no goal holds it). */
  suggested?: boolean;
};

export type MsiRelease = {
  accountId: string;
  name: string;
  /** First month without the installments (`YYYY-MM-01`). */
  month: string;
  /** What's freed each month from then on. */
  monthly: number;
  plans: number;
};

export type FinancialPlan = {
  months: PlanMonth[];
  phases: PlanPhase[];
  /** Phase you are in today (first one not done yet); `null` when every phase is done. */
  currentPhase: PlanPhase | null;
  releases: MsiRelease[];
  /** Card debt with interest today (before using the available money). */
  revolvingDebt: number;
  /** Surplus of the first full month (the "normal" month right now). */
  monthlySurplus: number;
  monthlyIncome: number;
  monthlyBudgets: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

function daysInMonth(month: string) {
  return parseISODate(monthRange(month).end).getDate();
}

/** MSI billed between `from` and `to` (inclusive), by category. */
function msiByCategory(expenses: PlanInput['expenses'], from: string, to: string) {
  const byCategory = new Map<string, number>();
  for (const t of expenses) {
    if (t.kind !== 'expense' || !t.installment_months) continue;
    const amount = amountInMonth(t, from, to);
    if (!amount) continue;
    const category = t.category || FALLBACK_CATEGORY;
    byCategory.set(category, (byCategory.get(category) ?? 0) + amount);
  }
  return byCategory;
}

/** Per card, when its MSI plans end and what each month frees up. */
export function msiReleases(
  expenses: PlanInput['expenses'],
  cardNames: Record<string, string>,
  today: string,
): MsiRelease[] {
  const byKey = new Map<string, MsiRelease>();
  for (const t of expenses) {
    if (t.kind !== 'expense' || !t.installment_months) continue;
    const statementDay = t.account?.statement_day;
    // Last month with an installment (same rule as the budgets).
    const lastCut = statementDay
      ? installmentCuts(t.occurred_on, t.installment_months, statementDay).at(-1)!
      : addMonths(t.occurred_on, t.installment_months);
    if (lastCut <= today) continue;
    const month = addMonths(lastCut, 1);
    const key = `${t.account_id}:${month}`;
    const monthly = round2(t.amount / t.installment_months);
    const existing = byKey.get(key);
    if (existing) {
      existing.monthly = round2(existing.monthly + monthly);
      existing.plans += 1;
    } else {
      byKey.set(key, {
        accountId: t.account_id,
        name: cardNames[t.account_id] ?? 'Tarjeta',
        month,
        monthly,
        plans: 1,
      });
    }
  }
  return [...byKey.values()].sort(
    (a, b) => a.month.localeCompare(b.month) || b.monthly - a.monthly,
  );
}

/** Goals by target date (undated last), keeping the given order otherwise. */
export function orderGoals(goals: PlanGoal[]) {
  return goals
    .map((g, i) => ({ g, i }))
    .sort((a, b) => {
      const da = a.g.targetDate ?? '9999-12-31';
      const db = b.g.targetDate ?? '9999-12-31';
      return da.localeCompare(db) || a.i - b.i;
    })
    .map(({ g }) => g);
}

export function computeFinancialPlan(input: PlanInput): FinancialPlan {
  const { today, income, budgets, expenses, cards } = input;
  const horizon = input.months ?? PLAN_MONTHS;

  const revolvingDebt = round2(
    cards.reduce((sum, c) => sum + Math.max(0, c.debt - c.msiPending), 0),
  );
  const available = Math.max(0, input.available);
  let debt = round2(Math.max(0, revolvingDebt - available));
  // Money left after paying the debt goes to the emergency fund.
  const leftoverCash = round2(Math.max(0, available - revolvingDebt));

  type Bucket = PlanPhase & { remaining: number };
  const emergencySaved = round2(input.emergency.saved + leftoverCash);
  const buckets: Bucket[] = [
    {
      id: 'debt',
      kind: 'debt',
      name: 'Salir de deuda con intereses',
      target: revolvingDebt,
      startingAmount: round2(revolvingDebt - debt),
      remaining: debt,
      doneMonth: null,
      doneAlready: debt === 0,
      startMonth: null,
      targetDate: null,
    },
    {
      id: 'emergency',
      kind: 'emergency',
      name: 'Fondo de emergencia',
      target: round2(input.emergency.target),
      startingAmount: Math.min(emergencySaved, input.emergency.target),
      remaining: round2(Math.max(0, input.emergency.target - emergencySaved)),
      doneMonth: null,
      doneAlready: emergencySaved >= input.emergency.target,
      startMonth: null,
      targetDate: null,
      suggested: input.emergency.goalId === null,
    },
    ...orderGoals(input.goals).map((g): Bucket => ({
      id: g.id,
      kind: 'goal',
      name: g.name,
      target: round2(g.target),
      startingAmount: Math.min(round2(g.saved), g.target),
      remaining: round2(Math.max(0, g.target - g.saved)),
      doneMonth: null,
      doneAlready: g.saved >= g.target,
      startMonth: null,
      targetDate: g.targetDate,
    })),
  ];

  const budgetTotal = round2(budgets.reduce((sum, b) => sum + b.amount, 0));
  const months: PlanMonth[] = [];

  for (let i = 0; i < horizon; i++) {
    const month = addMonths(today, i);
    const { end } = monthRange(month);
    const partial = i === 0;
    // The current month: only from tomorrow on.
    const from = partial ? addDays(today, 1) : month;
    const share = partial
      ? Math.max(0, (daysInMonth(month) - parseISODate(today).getDate()) / daysInMonth(month))
      : 1;

    const monthIncome =
      income && income.pay_amount > 0 && from <= end
        ? round2(paydaysBetween(income, from, end).length * income.pay_amount)
        : 0;

    const msi = from <= end ? msiByCategory(expenses, from, end) : new Map<string, number>();
    const msiTotal = round2([...msi.values()].reduce((a, b) => a + b, 0));
    // Per category, the budget already includes its MSI.
    let spending = 0;
    const budgeted = new Set<string>();
    for (const b of budgets) {
      budgeted.add(b.category);
      spending += Math.max(b.amount * share, msi.get(b.category) ?? 0);
    }
    for (const [category, amount] of msi) if (!budgeted.has(category)) spending += amount;
    spending = round2(spending);

    const surplus = round2(monthIncome - spending);
    const allocations: PlanAllocation[] = [];
    let rest = surplus;

    if (surplus < 0) {
      // Spending more than you earn ends up on the cards.
      const debtBucket = buckets[0];
      // `target` stays today's debt; `debtLeft` shows what the month added.
      debtBucket.remaining = round2(debtBucket.remaining - surplus);
      debtBucket.doneMonth = null;
      debtBucket.doneAlready = false;
      rest = 0;
    }

    for (const bucket of buckets) {
      if (bucket.remaining <= 0) continue;
      if (rest <= 0) break;
      const amount = round2(Math.min(bucket.remaining, rest));
      bucket.remaining = round2(bucket.remaining - amount);
      rest = round2(rest - amount);
      bucket.startMonth ??= month;
      allocations.push({ phaseId: bucket.id, amount });
      if (bucket.remaining <= 0) bucket.doneMonth = month;
    }

    months.push({
      month,
      partial,
      income: monthIncome,
      msi: msiTotal,
      budgets: round2(spending - msiTotal),
      surplus,
      allocations,
      free: round2(Math.max(0, rest)),
      debtLeft: buckets[0].remaining,
    });
  }

  const phases: PlanPhase[] = buckets.map((b) => {
    const phase: PlanPhase & { remaining?: number } = { ...b };
    delete phase.remaining;
    return phase;
  });
  const currentPhase = phases.find((p) => !p.doneAlready) ?? null;
  const firstFull = months[1] ?? months[0];
  const cardNames = Object.fromEntries(cards.map((c) => [c.accountId, c.name]));

  return {
    months,
    phases,
    currentPhase,
    releases: msiReleases(expenses, cardNames, today),
    revolvingDebt,
    monthlySurplus: firstFull?.surplus ?? 0,
    monthlyIncome: firstFull?.income ?? 0,
    monthlyBudgets: budgetTotal,
  };
}

/** Emergency fund: a goal named like one, otherwise a suggested month of budgets. */
export function pickEmergencyFund(
  goals: PlanGoal[],
  budgets: { amount: number }[],
  savings: number,
): { emergency: PlanEmergencyFund; goals: PlanGoal[] } {
  const goal = goals.find((g) => /emergencia/i.test(g.name));
  if (goal) {
    return {
      emergency: { goalId: goal.id, target: goal.target, saved: goal.saved },
      goals: goals.filter((g) => g !== goal),
    };
  }
  const target = round2(budgets.reduce((sum, b) => sum + b.amount, 0));
  return { emergency: { goalId: null, target, saved: round2(Math.max(0, savings)) }, goals };
}
