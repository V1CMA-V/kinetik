import {
  computeFinancialPlan,
  msiReleases,
  orderGoals,
  pickEmergencyFund,
  type PlanInput,
} from './plan';

const semimonthly = {
  pay_amount: 8000,
  pay_frequency: 'semimonthly' as const,
  pay_day_1: 13,
  pay_day_2: 27,
  anchor_date: null,
};

function msi(
  amount: number,
  months: number,
  occurred_on: string,
  opts: { category?: string; statementDay?: number | null; accountId?: string } = {},
): PlanInput['expenses'][number] {
  return {
    kind: 'expense',
    amount,
    category: opts.category ?? 'Compras',
    occurred_on,
    installment_months: months,
    account_id: opts.accountId ?? 'card-1',
    account: { statement_day: opts.statementDay === undefined ? 10 : opts.statementDay },
  };
}

function input(overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    today: '2026-11-29',
    income: semimonthly,
    budgets: [],
    expenses: [],
    cards: [],
    available: 0,
    emergency: { goalId: null, target: 0, saved: 0 },
    goals: [],
    months: 12,
    ...overrides,
  };
}

describe('computeFinancialPlan', () => {
  it('only counts what is left of the current month', () => {
    const plan = computeFinancialPlan(input({ budgets: [{ category: 'Súper', amount: 3000 }] }));
    const [current, next] = plan.months;
    expect(current.month).toBe('2026-11-01');
    expect(current.partial).toBe(true);
    // No payday left after the 29th; 1 of 30 days of budget.
    expect(current.income).toBe(0);
    expect(current.budgets).toBe(100);
    expect(next.month).toBe('2026-12-01');
    expect(next.income).toBe(16000);
    expect(next.budgets).toBe(3000);
    expect(next.surplus).toBe(13000);
    expect(plan.monthlySurplus).toBe(13000);
  });

  it('separates the debt with interest from the MSI not billed yet', () => {
    const plan = computeFinancialPlan(
      input({
        cards: [
          { accountId: 'a', name: 'A', debt: 10000, msiPending: 6000 },
          { accountId: 'b', name: 'B', debt: 500, msiPending: 800 },
        ],
      }),
    );
    expect(plan.revolvingDebt).toBe(4000);
  });

  it('pays the debt first, then the emergency fund, then the goals in order', () => {
    const plan = computeFinancialPlan(
      input({
        // Last day of the month: nothing left of November to spend.
        today: '2026-11-30',
        cards: [{ accountId: 'a', name: 'A', debt: 20000, msiPending: 0 }],
        budgets: [{ category: 'Súper', amount: 6000 }],
        emergency: { goalId: null, target: 10000, saved: 0 },
        goals: [
          { id: 'mac', name: 'MacBook', target: 30000, saved: 0, targetDate: '2027-11-30' },
          { id: 'trip', name: 'Viaje', target: 5000, saved: 0, targetDate: '2027-03-01' },
        ],
      }),
    );
    const [debt, emergency, trip, mac] = plan.phases;
    expect(debt.kind).toBe('debt');
    // Dec: 10,000 to debt; Jan: the other 10,000.
    expect(debt.doneMonth).toBe('2027-01-01');
    // Feb fills the emergency fund.
    expect(emergency.doneMonth).toBe('2027-02-01');
    // Earlier target date goes first.
    expect(trip.id).toBe('trip');
    expect(trip.doneMonth).toBe('2027-03-01');
    expect(mac.startMonth).toBe('2027-03-01');
    // Mar: 5,000 left for the Mac; then 10,000 a month → Jun.
    expect(mac.doneMonth).toBe('2027-06-01');
    expect(plan.currentPhase?.id).toBe('debt');

    const march = plan.months.find((m) => m.month === '2027-03-01')!;
    expect(march.allocations).toEqual([
      { phaseId: 'trip', amount: 5000 },
      { phaseId: 'mac', amount: 5000 },
    ]);
    const july = plan.months.find((m) => m.month === '2027-07-01')!;
    expect(july.free).toBe(10000);
  });

  it('uses the money in your accounts for the debt and the rest for the fund', () => {
    const plan = computeFinancialPlan(
      input({
        cards: [{ accountId: 'a', name: 'A', debt: 3000, msiPending: 0 }],
        available: 5000,
        emergency: { goalId: null, target: 10000, saved: 1000 },
      }),
    );
    const [debt, emergency] = plan.phases;
    expect(debt.doneAlready).toBe(true);
    expect(emergency.startingAmount).toBe(3000);
    expect(emergency.doneMonth).toBe('2026-12-01');
  });

  it('does not count a budgeted category twice with its MSI', () => {
    const plan = computeFinancialPlan(
      input({
        budgets: [
          { category: 'Compras', amount: 1000 },
          { category: 'Súper', amount: 2000 },
        ],
        expenses: [
          // 600/month in Compras: under its budget.
          msi(3600, 6, '2026-11-15'),
          // 1,200/month in an unbudgeted category: counted in full.
          msi(7200, 6, '2026-11-15', { category: 'Viajes' }),
        ],
      }),
    );
    const dec = plan.months[1];
    expect(dec.msi).toBe(1800);
    // Compras max(1000, 600) + Súper 2000 + Viajes 1200 = 4200 → 2400 on top of MSI.
    expect(dec.budgets).toBe(2400);
    expect(dec.surplus).toBe(16000 - 4200);
  });

  it('counts MSI over the budget when it is larger', () => {
    const plan = computeFinancialPlan(
      input({
        budgets: [{ category: 'Compras', amount: 500 }],
        expenses: [msi(6000, 3, '2026-11-15')],
      }),
    );
    const dec = plan.months[1];
    expect(dec.msi).toBe(2000);
    expect(dec.budgets).toBe(0);
    // MSI ends after the Feb cut: March only spends the budget.
    expect(plan.months[4].month).toBe('2027-03-01');
    expect(plan.months[4].msi).toBe(0);
    expect(plan.months[4].budgets).toBe(500);
  });

  it('adds a month that spends more than it earns to the debt', () => {
    const plan = computeFinancialPlan(
      input({
        income: { ...semimonthly, pay_amount: 1000 },
        budgets: [{ category: 'Súper', amount: 3000 }],
        months: 3,
      }),
    );
    expect(plan.months[1].surplus).toBe(-1000);
    expect(plan.months[2].debtLeft).toBe(round(plan.months[0].budgets + 2000));
    expect(plan.phases[0].doneAlready).toBe(false);
    expect(plan.currentPhase?.id).toBe('debt');
  });

  it('plans nothing to income without an income profile', () => {
    const plan = computeFinancialPlan(
      input({
        income: null,
        cards: [{ accountId: 'a', name: 'A', debt: 1000, msiPending: 0 }],
      }),
    );
    expect(plan.months.every((m) => m.income === 0)).toBe(true);
    expect(plan.phases[0].doneMonth).toBeNull();
  });

  it('marks goals already reached and skips them', () => {
    const plan = computeFinancialPlan(
      input({
        goals: [{ id: 'g', name: 'Listo', target: 100, saved: 150, targetDate: null }],
      }),
    );
    const goal = plan.phases.find((p) => p.id === 'g')!;
    expect(goal.doneAlready).toBe(true);
    expect(goal.startingAmount).toBe(100);
    expect(plan.currentPhase).toBeNull();
  });
});

describe('msiReleases', () => {
  it('groups the plans of a card that end the same month', () => {
    const releases = msiReleases(
      [
        msi(6000, 6, '2026-10-17', { statementDay: 12, accountId: 'sams' }),
        msi(1200, 6, '2026-10-20', { statementDay: 12, accountId: 'sams' }),
        msi(1200, 3, '2026-09-11', { statementDay: 10, accountId: 'bano' }),
        // Already over.
        msi(900, 3, '2026-06-01', { statementDay: 10, accountId: 'bano' }),
      ],
      { sams: 'Sams', bano: 'Bano' },
      '2026-11-29',
    );
    expect(releases).toEqual([
      // Cuts Oct/Nov/Dec 10 → free from January.
      { accountId: 'bano', name: 'Bano', month: '2027-01-01', monthly: 400, plans: 1 },
      // Cuts Nov 12 … Apr 12 → free from May.
      { accountId: 'sams', name: 'Sams', month: '2027-05-01', monthly: 1200, plans: 2 },
    ]);
  });

  it('falls back to months after the purchase without a statement day', () => {
    const [release] = msiReleases(
      [msi(300, 3, '2026-11-05', { statementDay: null })],
      { 'card-1': 'Débito' },
      '2026-11-29',
    );
    // Installments Dec, Jan, Feb → free from March.
    expect(release.month).toBe('2027-03-01');
  });
});

describe('orderGoals', () => {
  it('sorts by target date with undated goals last, stable otherwise', () => {
    const goals = [
      { id: 'a', name: 'A', target: 1, saved: 0, targetDate: null },
      { id: 'b', name: 'B', target: 1, saved: 0, targetDate: '2027-05-01' },
      { id: 'c', name: 'C', target: 1, saved: 0, targetDate: null },
      { id: 'd', name: 'D', target: 1, saved: 0, targetDate: '2027-01-01' },
    ];
    expect(orderGoals(goals).map((g) => g.id)).toEqual(['d', 'b', 'a', 'c']);
  });
});

describe('pickEmergencyFund', () => {
  const goals = [
    { id: 'mac', name: 'MacBook', target: 70000, saved: 0, targetDate: null },
    { id: 'ef', name: 'Fondo de Emergencia', target: 20000, saved: 5000, targetDate: null },
  ];

  it('uses a goal named like an emergency fund', () => {
    const picked = pickEmergencyFund(goals, [{ amount: 1000 }], 999);
    expect(picked.emergency).toEqual({ goalId: 'ef', target: 20000, saved: 5000 });
    expect(picked.goals.map((g) => g.id)).toEqual(['mac']);
  });

  it('suggests a month of budgets funded by your savings otherwise', () => {
    const picked = pickEmergencyFund([goals[0]], [{ amount: 1000 }, { amount: 2500 }], 2340);
    expect(picked.emergency).toEqual({ goalId: null, target: 3500, saved: 2340 });
    expect(picked.goals).toHaveLength(1);
  });
});

function round(n: number) {
  return Math.round(n * 100) / 100;
}
