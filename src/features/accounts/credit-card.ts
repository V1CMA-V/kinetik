/**
 * Credit-card statement cycle math (pure, no React/Supabase).
 *
 * Conventions:
 * - Dates are local `YYYY-MM-DD` strings, so they compare correctly as strings.
 * - A cut (día de corte) or due day that doesn't exist in a month is clamped to
 *   the month's last day (corte 31 → Feb 28/29).
 * - Charges: expenses and transfers out of the card (disposiciones). Refunds:
 *   income on the card. Payments: transfers into the card.
 * - MSI installment k (1..n) is billed in the statement that closes at the k-th
 *   cut on or after the purchase date.
 * - Payments go to the oldest closed statement with something left to pay (as
 *   banks apply them); what's left over prepays the statement in progress on
 *   the payment date. Unpaid statements carry over to the following ones.
 */

export type CardTransaction = {
  kind: 'expense' | 'income' | 'transfer';
  account_id: string;
  to_account_id: string | null;
  amount: number;
  occurred_on: string;
  installment_months: number | null;
  category?: string | null;
};

export type CardCycle = {
  statementDay: number | null;
  paymentDueDay: number | null;
  /**
   * Date the card was added to the app. Statements closed before the cut prior
   * to it aren't tracked: the debt from back then is in the opening balance,
   * and payments aren't matched to them. Omitted = every statement is tracked.
   */
  trackedSince?: string | null;
};

export type CreditCardStatement = {
  /** Cut that closed the last statement (≤ today). */
  lastCutDate: string;
  /** Next cut (> today). */
  nextCutDate: string;
  /** Due date of the statement that closed on `lastCutDate`. */
  dueDate: string;
  /** Negative when the due date already passed. */
  daysUntilDue: number;
  /**
   * "Pago para no generar intereses" of the last closed statement: its own
   * charges plus what was still unpaid from earlier statements at its cut.
   */
  statementAmount: number;
  paidSinceCut: number;
  /** Left to pay of every closed statement (the last one and earlier unpaid ones). */
  remainingToPay: number;
  /** Part of `remainingToPay` from statements before the last one. */
  previousUnpaid: number;
  /** Part of `remainingToPay` whose due date already passed. */
  overdueAmount: number;
  /** Every closed statement with something left, oldest first, each with its own due date. */
  unpaidStatements: UnpaidStatement[];
  isPaid: boolean;
  /** Statement in progress, closing at `nextCutDate`. */
  currentPeriod: CurrentPeriod;
  /** Unbilled MSI installments (after the last cut). */
  msiPending: number;
  activeMsiPlans: number;
};

export type UnpaidStatement = {
  cutDate: string;
  dueDate: string;
  /** Left to pay of this statement alone. */
  amount: number;
  /** Negative when the due date already passed. */
  daysUntilDue: number;
};

export type CurrentPeriod = {
  /** Non-MSI charges since the last cut. */
  charges: number;
  /** Refunds (income on the card) since the last cut. */
  refunds: number;
  /** MSI installments billed at the next cut. */
  msiInstallments: number;
  /** MSI plans with an installment billed at the next cut. */
  msiPlans: number;
  /** Estimated "pago para no generar intereses" of the next statement (its own charges). */
  total: number;
  /** Payments already applied to it (paid ahead, before its cut). */
  prepaid: number;
  /** `total` minus `prepaid`. */
  remaining: number;
  /** Due date of the statement that closes at the next cut. */
  dueDate: string;
};

const pad = (n: number) => String(n).padStart(2, '0');
const round2 = (n: number) => Math.round(n * 100) / 100;

const lastDayOfMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

/** `day` of the given month (0-based, may overflow into other years), clamped to its last day. */
function clampedDate(year: number, month: number, day: number) {
  const normalized = new Date(year, month, 1);
  const y = normalized.getFullYear();
  const m = normalized.getMonth();
  return `${y}-${pad(m + 1)}-${pad(Math.min(day, lastDayOfMonth(y, m)))}`;
}

const parts = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m: m - 1, d };
};

/** Same day-of-month `n` months after the cut (clamped). Assumes `iso` is a cut date. */
function shiftCut(cut: string, months: number, statementDay: number) {
  const { y, m } = parts(cut);
  return clampedDate(y, m + months, statementDay);
}

/** First cut on or after `iso`. */
export function cutOnOrAfter(iso: string, statementDay: number) {
  const { y, m } = parts(iso);
  const cut = clampedDate(y, m, statementDay);
  return cut >= iso ? cut : clampedDate(y, m + 1, statementDay);
}

/** Last cut on or before `iso`. */
export function cutOnOrBefore(iso: string, statementDay: number) {
  const { y, m } = parts(iso);
  const cut = clampedDate(y, m, statementDay);
  return cut <= iso ? cut : clampedDate(y, m - 1, statementDay);
}

/** First date after the cut whose day-of-month is `paymentDueDay` (clamped). */
export function dueDateForCut(cut: string, paymentDueDay: number) {
  const { y, m } = parts(cut);
  const due = clampedDate(y, m, paymentDueDay);
  return due > cut ? due : clampedDate(y, m + 1, paymentDueDay);
}

/** Whole days from `a` to `b` (b - a), ignoring DST. */
export function daysBetween(a: string, b: string) {
  const pa = parts(a);
  const pb = parts(b);
  return Math.round((Date.UTC(pb.y, pb.m, pb.d) - Date.UTC(pa.y, pa.m, pa.d)) / 86_400_000);
}

/** Splits an MSI purchase in cents; the rounding remainder goes to the last installment. */
export function installmentAmounts(amount: number, months: number) {
  const monthly = round2(amount / months);
  const last = round2(amount - monthly * (months - 1));
  return Array.from({ length: months }, (_, i) => (i === months - 1 ? last : monthly));
}

/** Cut dates at which each installment of an MSI purchase is billed. */
export function installmentCuts(purchasedOn: string, months: number, statementDay: number) {
  const first = cutOnOrAfter(purchasedOn, statementDay);
  return Array.from({ length: months }, (_, i) => shiftCut(first, i, statementDay));
}

/** Fallback for expenses saved without a category (same as budgets). */
export const FALLBACK_CATEGORY = 'Otros';
/** Cash withdrawals and transfers out of the card. */
export const WITHDRAWAL_CATEGORY = 'Disposiciones';

export type CategoryAmount = { category: string; amount: number };

export type LedgerStatement = {
  cutDate: string;
  dueDate: string;
  /** closed: already cut; open: in progress; upcoming: later, only known MSI. */
  status: StatementStatus;
  /** Non-MSI charges of the period. */
  charges: number;
  /** Refunds (income on the card) of the period. */
  refunds: number;
  /** MSI installments billed at this cut. */
  msiInstallments: number;
  /** Its own charges: charges - refunds + MSI, never negative. */
  total: number;
  /** Gross charges (purchases, withdrawals and MSI) by category, highest first. */
  categories: CategoryAmount[];
  /** False for statements from before the card was tracked: no payment status. */
  tracked: boolean;
  /** Payments applied to it (always 0 when untracked). */
  paid: number;
  /** `total` minus `paid` (always 0 when untracked). */
  remaining: number;
  /** Unpaid from earlier statements at its cut (carried into its payment). */
  carriedIn: number;
  /** Date of the payment that settled it; null while something is left. */
  paidOn: string | null;
  /** Closed, something left to pay and past its due date. */
  overdue: boolean;
};

export type CardLedger = {
  lastCutDate: string;
  nextCutDate: string;
  /** Oldest first, from the first statement with activity to the last known MSI. */
  statements: LedgerStatement[];
  /** Payments beyond everything owed (e.g. paying off debt from before the app). */
  unapplied: number;
};

type Bucket = { charges: number; refunds: number; msi: number; categories: Map<string, number> };

const dayAfter = (iso: string) => {
  const { y, m, d } = parts(iso);
  const next = new Date(y, m, d + 1);
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
};

/**
 * Every statement of a card with what it charged and how it was paid. Returns
 * `null` when the card has no configured cycle. `transactions` may include
 * unrelated rows; only those that touch `accountId` are used.
 */
export function buildCardLedger(
  accountId: string,
  cycle: CardCycle,
  transactions: CardTransaction[],
  today: string,
): CardLedger | null {
  const { statementDay, paymentDueDay, trackedSince } = cycle;
  if (!statementDay || !paymentDueDay) return null;

  const lastCutDate = cutOnOrBefore(today, statementDay);
  const nextCutDate = shiftCut(lastCutDate, 1, statementDay);
  const trackedFrom = trackedSince ? cutOnOrBefore(trackedSince, statementDay) : null;

  const buckets = new Map<string, Bucket>();
  const bucketAt = (cut: string) => {
    let b = buckets.get(cut);
    if (!b) {
      b = { charges: 0, refunds: 0, msi: 0, categories: new Map() };
      buckets.set(cut, b);
    }
    return b;
  };
  const addCategory = (b: Bucket, category: string, amount: number) =>
    b.categories.set(category, (b.categories.get(category) ?? 0) + amount);

  const payments: { date: string; amount: number }[] = [];
  for (const t of transactions) {
    // Future-dated rows haven't happened yet.
    if (t.occurred_on > today) continue;
    if (t.to_account_id === accountId) {
      if (t.account_id !== accountId) payments.push({ date: t.occurred_on, amount: t.amount });
      continue;
    }
    if (t.account_id !== accountId) continue;

    if (t.kind === 'expense' && t.installment_months) {
      const cuts = installmentCuts(t.occurred_on, t.installment_months, statementDay);
      const amounts = installmentAmounts(t.amount, t.installment_months);
      cuts.forEach((cut, i) => {
        const b = bucketAt(cut);
        b.msi += amounts[i];
        addCategory(b, t.category || FALLBACK_CATEGORY, amounts[i]);
      });
      continue;
    }

    const b = bucketAt(cutOnOrAfter(t.occurred_on, statementDay));
    if (t.kind === 'income') {
      b.refunds += t.amount;
    } else {
      // Expenses and cash withdrawals/transfers out of the card are charges.
      b.charges += t.amount;
      addCategory(
        b,
        t.kind === 'transfer' ? WITHDRAWAL_CATEGORY : t.category || FALLBACK_CATEGORY,
        t.amount,
      );
    }
  }

  // From the first statement with charges (at least the last closed one) to the
  // last one with known MSI (at least the one in progress).
  const known = [...buckets.keys()].sort();
  const earliest = known[0];
  const latest = known[known.length - 1];
  const first = earliest && earliest < lastCutDate ? earliest : lastCutDate;
  const last = latest && latest > nextCutDate ? latest : nextCutDate;
  const cuts: string[] = [];
  for (let i = 0; ; i++) {
    const cut = shiftCut(first, i, statementDay);
    if (cut > last) break;
    cuts.push(cut);
  }

  const rows = cuts.map((cut) => {
    const b = buckets.get(cut);
    const own = round2((b?.charges ?? 0) - (b?.refunds ?? 0) + (b?.msi ?? 0));
    const tracked = !trackedFrom || cut >= trackedFrom;
    // Refunds beyond the charges of a closed statement are a credit, applied
    // like a payment (an open one can still get charges that use it up).
    if (own < 0 && tracked && cut <= lastCutDate) {
      payments.push({ date: dayAfter(cut), amount: -own });
    }
    return {
      cut,
      bucket: b,
      total: Math.max(0, own),
      tracked,
      paid: 0,
      allocations: [] as { date: string; amount: number }[],
    };
  });

  // Payments for debt the ledger doesn't know settled that debt, not ours:
  // - up to the first tracked cut, they pay the untracked statement before it;
  // - up to the due date of the statement before the first row (out of the
  //   history window, or the opening debt of a new card), they pay that one.
  const firstTracked = rows.find((r) => r.tracked);
  const unknownDue = dueDateForCut(shiftCut(rows[0].cut, -1, statementDay), paymentDueDay);
  const startsAfter = !firstTracked
    ? null
    : trackedFrom && trackedFrom > unknownDue
      ? trackedFrom
      : unknownDue;
  let unapplied = 0;
  const apply = (row: (typeof rows)[number], date: string, amount: number) => {
    const take = round2(Math.min(amount, row.total - row.paid));
    if (take <= 0) return amount;
    row.paid = round2(row.paid + take);
    row.allocations.push({ date, amount: take });
    return round2(amount - take);
  };

  payments.sort((a, b) => a.date.localeCompare(b.date));
  for (const p of payments) {
    if (!startsAfter || p.date <= startsAfter) continue;
    let left = p.amount;
    // Oldest closed statement first (a payment on the cut day doesn't cover it yet)...
    for (const row of rows) {
      if (left <= 0 || row.cut >= p.date) break;
      if (row.tracked) left = apply(row, p.date, left);
    }
    // ...then ahead, the statement in progress on the payment date.
    const inProgress = rows.find((r) => r.cut >= p.date);
    if (left > 0 && inProgress?.tracked) left = apply(inProgress, p.date, left);
    unapplied = round2(unapplied + left);
  }

  const statements = rows.map((row, k): LedgerStatement => {
    const status: StatementStatus =
      row.cut <= lastCutDate ? 'closed' : row.cut === nextCutDate ? 'open' : 'upcoming';
    const dueDate = dueDateForCut(row.cut, paymentDueDay);
    const remaining = row.tracked ? round2(row.total - row.paid) : 0;
    const carriedIn = round2(
      rows.slice(0, k).reduce((sum, prev) => {
        if (!prev.tracked) return sum;
        const paidByCut = prev.allocations
          .filter((a) => a.date <= row.cut)
          .reduce((s, a) => s + a.amount, 0);
        return sum + Math.max(0, prev.total - paidByCut);
      }, 0),
    );
    return {
      cutDate: row.cut,
      dueDate,
      status,
      charges: round2(row.bucket?.charges ?? 0),
      refunds: round2(row.bucket?.refunds ?? 0),
      msiInstallments: round2(row.bucket?.msi ?? 0),
      total: row.total,
      categories: [...(row.bucket?.categories ?? new Map<string, number>()).entries()]
        .map(([category, amount]) => ({ category, amount: round2(amount) }))
        .filter((c) => c.amount > 0)
        .sort((a, b) => b.amount - a.amount),
      tracked: row.tracked,
      paid: row.tracked ? row.paid : 0,
      remaining,
      carriedIn,
      paidOn:
        row.tracked && row.total > 0 && remaining === 0
          ? (row.allocations[row.allocations.length - 1]?.date ?? null)
          : null,
      overdue: status === 'closed' && remaining > 0 && dueDate < today,
    };
  });

  return { lastCutDate, nextCutDate, statements, unapplied };
}

/**
 * Statement summary of a credit card. Returns `null` when the card has no
 * configured cycle. `transactions` may include unrelated rows; only those that
 * touch `accountId` are used.
 */
export function computeCardStatement(
  accountId: string,
  cycle: CardCycle,
  transactions: CardTransaction[],
  today: string,
): CreditCardStatement | null {
  const ledger = buildCardLedger(accountId, cycle, transactions, today);
  const { statementDay } = cycle;
  if (!ledger || !statementDay) return null;

  const { lastCutDate, nextCutDate, statements } = ledger;
  const lastStatement = statements.find((s) => s.cutDate === lastCutDate)!;
  const open = statements.find((s) => s.cutDate === nextCutDate)!;
  const unpaid = statements.filter((s) => s.status === 'closed' && s.remaining > 0);
  const sum = (list: LedgerStatement[]) => round2(list.reduce((t, s) => t + s.remaining, 0));

  const remainingToPay = sum(unpaid);
  // With older statements unpaid, the payment that matters is the oldest one due.
  const dueDate = unpaid[0]?.dueDate ?? lastStatement.dueDate;

  let paidSinceCut = 0;
  let currentMsiPlans = 0;
  let msiPending = 0;
  let activeMsiPlans = 0;
  for (const t of transactions) {
    if (t.occurred_on > today) continue;
    if (t.to_account_id === accountId && t.account_id !== accountId) {
      if (t.occurred_on > lastCutDate) paidSinceCut += t.amount;
      continue;
    }
    if (t.account_id !== accountId || t.kind !== 'expense' || !t.installment_months) continue;
    const cuts = installmentCuts(t.occurred_on, t.installment_months, statementDay);
    const amounts = installmentAmounts(t.amount, t.installment_months);
    let pendingHere = false;
    cuts.forEach((cut, i) => {
      if (cut === nextCutDate) currentMsiPlans += 1;
      if (cut > lastCutDate) {
        msiPending += amounts[i];
        pendingHere = true;
      }
    });
    if (pendingHere) activeMsiPlans += 1;
  }

  return {
    lastCutDate,
    nextCutDate,
    dueDate,
    daysUntilDue: daysBetween(today, dueDate),
    statementAmount: lastStatement.tracked
      ? round2(lastStatement.total + lastStatement.carriedIn)
      : lastStatement.total,
    paidSinceCut: round2(paidSinceCut),
    remainingToPay,
    previousUnpaid: sum(unpaid.filter((s) => s.cutDate < lastCutDate)),
    overdueAmount: sum(unpaid.filter((s) => s.overdue)),
    unpaidStatements: unpaid.map((s) => ({
      cutDate: s.cutDate,
      dueDate: s.dueDate,
      amount: s.remaining,
      daysUntilDue: daysBetween(today, s.dueDate),
    })),
    isPaid: remainingToPay === 0,
    currentPeriod: {
      charges: open.charges,
      refunds: open.refunds,
      msiInstallments: open.msiInstallments,
      msiPlans: currentMsiPlans,
      total: open.total,
      prepaid: open.paid,
      remaining: open.tracked ? open.remaining : open.total,
      dueDate: open.dueDate,
    },
    msiPending: round2(msiPending),
    activeMsiPlans,
  };
}

/** Days of the statement that closes at `cut`: from the day after the previous cut to the cut. */
export function statementPeriod(cut: string, statementDay: number) {
  const previous = parts(shiftCut(cut, -1, statementDay));
  const start = new Date(previous.y, previous.m, previous.d + 1);
  return {
    start: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    end: cut,
  };
}

/** Cut `n` statements after `cut` (negative goes back). */
export function shiftStatementCut(cut: string, n: number, statementDay: number) {
  return shiftCut(cut, n, statementDay);
}

export type StatementStatus = 'closed' | 'open' | 'upcoming';

export type StatementForecast = {
  cutDate: string;
  dueDate: string;
  /**
   * - closed: last closed statement, still to pay (after payments since the cut).
   * - open: statement in progress, closes at the next cut.
   * - upcoming: later statements, only their already-known MSI installments.
   */
  status: StatementStatus;
  amount: number;
};

/**
 * Payments a card has coming up, one per statement: what's left of the closed
 * ones (if anything), the one in progress (minus what was paid ahead) and
 * `upcoming` later ones with MSI installments already billed to them.
 * Statements with nothing to pay are skipped.
 */
export function forecastCardStatements(
  accountId: string,
  cycle: CardCycle,
  transactions: CardTransaction[],
  today: string,
  upcoming = 2,
): StatementForecast[] {
  const statement = computeCardStatement(accountId, cycle, transactions, today);
  const ledger = buildCardLedger(accountId, cycle, transactions, today);
  const { statementDay, paymentDueDay } = cycle;
  if (!statement || !ledger || !statementDay || !paymentDueDay) return [];

  const forecasts: StatementForecast[] = [
    // One per closed statement still unpaid, each due on its own date.
    ...statement.unpaidStatements.map((u) => ({
      cutDate: u.cutDate,
      dueDate: u.dueDate,
      status: 'closed' as const,
      amount: u.amount,
    })),
    {
      cutDate: statement.nextCutDate,
      dueDate: statement.currentPeriod.dueDate,
      status: 'open',
      amount: statement.currentPeriod.remaining,
    },
  ];

  for (let i = 1; i <= upcoming; i++) {
    const cut = shiftCut(statement.nextCutDate, i, statementDay);
    const later = ledger.statements.find((s) => s.cutDate === cut);
    forecasts.push({
      cutDate: cut,
      dueDate: dueDateForCut(cut, paymentDueDay),
      status: 'upcoming',
      amount: later?.msiInstallments ?? 0,
    });
  }

  return forecasts.filter((f) => f.amount > 0);
}
