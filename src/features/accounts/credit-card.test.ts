import {
  buildCardLedger,
  type CardTransaction,
  computeCardStatement,
  forecastCardStatements,
  cutOnOrAfter,
  cutOnOrBefore,
  daysBetween,
  dueDateForCut,
  installmentAmounts,
  installmentCuts,
  statementPeriod,
} from '@/features/accounts/credit-card';

const CARD = 'card';
const DEBIT = 'debit';
const CYCLE = { statementDay: 15, paymentDueDay: 5 };
const TODAY = '2026-11-20';

const tx = (overrides: Partial<CardTransaction>): CardTransaction => ({
  kind: 'expense',
  account_id: CARD,
  to_account_id: null,
  amount: 0,
  occurred_on: TODAY,
  installment_months: null,
  ...overrides,
});

const payment = (amount: number, occurred_on: string) =>
  tx({ kind: 'transfer', account_id: DEBIT, to_account_id: CARD, amount, occurred_on });

describe('statement cuts', () => {
  it('clamps a cut day that does not exist in the month', () => {
    expect(cutOnOrAfter('2026-02-10', 31)).toBe('2026-02-28');
    expect(cutOnOrAfter('2028-02-10', 31)).toBe('2028-02-29');
  });

  it('finds the cut on or around a date', () => {
    expect(cutOnOrAfter('2026-11-15', 15)).toBe('2026-11-15');
    expect(cutOnOrAfter('2026-11-16', 15)).toBe('2026-12-15');
    expect(cutOnOrBefore('2026-11-14', 15)).toBe('2026-10-15');
    expect(cutOnOrAfter('2026-12-20', 15)).toBe('2027-01-15');
  });

  it('puts the due date after the cut', () => {
    expect(dueDateForCut('2026-11-15', 5)).toBe('2026-12-05');
    expect(dueDateForCut('2026-11-05', 25)).toBe('2026-11-25');
  });
});

describe('MSI installments', () => {
  it('gives the rounding remainder to the last installment', () => {
    const amounts = installmentAmounts(1000, 3);
    expect(amounts).toEqual([333.33, 333.33, 333.34]);
    expect(amounts.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1000, 2);
  });

  it('bills each installment at a consecutive cut', () => {
    expect(installmentCuts('2026-11-20', 3, 15)).toEqual([
      '2026-12-15',
      '2027-01-15',
      '2027-02-15',
    ]);
  });
});

describe('daysBetween', () => {
  it('counts whole days across months and years', () => {
    expect(daysBetween('2026-11-20', '2026-12-05')).toBe(15);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-12-05', '2026-11-20')).toBe(-15);
  });
});

describe('computeCardStatement', () => {
  it('returns null when the card has no cycle', () => {
    expect(
      computeCardStatement(CARD, { statementDay: null, paymentDueDay: 5 }, [], TODAY),
    ).toBeNull();
    expect(
      computeCardStatement(CARD, { statementDay: 15, paymentDueDay: null }, [], TODAY),
    ).toBeNull();
  });

  it('summarizes the last statement, the current period and MSI plans', () => {
    const s = computeCardStatement(
      CARD,
      CYCLE,
      [
        // Last statement (Oct 16 – Nov 15).
        tx({ amount: 1000, occurred_on: '2026-10-20' }),
        tx({ kind: 'income', amount: 200, occurred_on: '2026-11-01' }),
        // Paid before the last cut: belongs to the previous statement.
        payment(100, '2026-11-10'),
        // Current period (after Nov 15).
        payment(500, '2026-11-17'),
        tx({ kind: 'transfer', to_account_id: DEBIT, amount: 300, occurred_on: '2026-11-18' }),
        tx({ kind: 'income', amount: 50, occurred_on: '2026-11-19' }),
        // MSI 3000 in 3: billed at Oct 15, Nov 15 and Dec 15.
        tx({ amount: 3000, occurred_on: '2026-10-01', installment_months: 3 }),
        // Ignored: future-dated and other accounts.
        tx({ amount: 999, occurred_on: '2026-11-25' }),
        tx({ account_id: DEBIT, amount: 999, occurred_on: '2026-11-01' }),
      ],
      TODAY,
    );

    // The Oct 15 statement (MSI 1000) got only 100 + 500 of the payments, oldest
    // first: 400 is overdue and carried into the Nov 15 statement.
    expect(s).toEqual({
      lastCutDate: '2026-11-15',
      nextCutDate: '2026-12-15',
      dueDate: '2026-11-05',
      daysUntilDue: -15,
      statementAmount: 2700,
      paidSinceCut: 500,
      remainingToPay: 2200,
      previousUnpaid: 400,
      overdueAmount: 400,
      unpaidStatements: [
        { cutDate: '2026-10-15', dueDate: '2026-11-05', amount: 400, daysUntilDue: -15 },
        { cutDate: '2026-11-15', dueDate: '2026-12-05', amount: 1800, daysUntilDue: 15 },
      ],
      isPaid: false,
      currentPeriod: {
        charges: 300,
        refunds: 50,
        msiInstallments: 1000,
        msiPlans: 1,
        total: 1250,
        prepaid: 0,
        remaining: 1250,
        dueDate: '2027-01-05',
      },
      msiPending: 1000,
      activeMsiPlans: 1,
    });
  });

  it('is paid once the payments cover the statement, even when overpaid', () => {
    const s = computeCardStatement(
      CARD,
      CYCLE,
      [tx({ amount: 800, occurred_on: '2026-11-01' }), payment(1000, '2026-11-16')],
      TODAY,
    );
    expect(s?.remainingToPay).toBe(0);
    expect(s?.isPaid).toBe(true);
  });

  it('never reports a negative statement when refunds exceed charges', () => {
    const s = computeCardStatement(
      CARD,
      CYCLE,
      [tx({ kind: 'income', amount: 500, occurred_on: '2026-11-01' })],
      TODAY,
    );
    expect(s?.statementAmount).toBe(0);
    expect(s?.isPaid).toBe(true);
  });

  it('marks the due date as overdue with negative days', () => {
    const s = computeCardStatement(CARD, CYCLE, [], '2026-12-10');
    expect(s?.dueDate).toBe('2026-12-05');
    expect(s?.daysUntilDue).toBe(-5);
  });
});

describe('buildCardLedger', () => {
  const ledgerOf = (txs: CardTransaction[], today = TODAY, trackedSince?: string) =>
    buildCardLedger(CARD, { ...CYCLE, trackedSince }, txs, today)!;
  const at = (ledger: ReturnType<typeof ledgerOf>, cut: string) =>
    ledger.statements.find((s) => s.cutDate === cut)!;

  it('applies payments to the oldest unpaid statement first', () => {
    const ledger = ledgerOf([
      tx({ amount: 1000, occurred_on: '2026-09-20' }), // Oct 15 cut
      tx({ amount: 600, occurred_on: '2026-10-20' }), // Nov 15 cut
      payment(400, '2026-10-30'), // only the Oct statement is closed
      payment(900, '2026-11-18'),
    ]);
    expect(at(ledger, '2026-10-15')).toMatchObject({
      paid: 1000,
      remaining: 0,
      paidOn: '2026-11-18',
    });
    expect(at(ledger, '2026-11-15')).toMatchObject({
      paid: 300,
      remaining: 300,
      carriedIn: 600,
    });
  });

  it('carries what was left unpaid into the next statement and marks it overdue', () => {
    const s = computeCardStatement(
      CARD,
      CYCLE,
      [
        tx({ amount: 1000, occurred_on: '2026-09-20' }),
        payment(700, '2026-10-30'),
        tx({ amount: 500, occurred_on: '2026-10-20' }),
      ],
      TODAY,
    )!;
    expect(s.statementAmount).toBe(800); // 500 + 300 carried
    expect(s.previousUnpaid).toBe(300);
    expect(s.overdueAmount).toBe(300);
    expect(s.remainingToPay).toBe(800);
    expect(s.dueDate).toBe('2026-11-05');
  });

  it('prepays the statement in progress with what is left over', () => {
    const s = computeCardStatement(
      CARD,
      CYCLE,
      [
        tx({ amount: 300, occurred_on: '2026-11-10' }),
        tx({ amount: 200, occurred_on: '2026-11-17' }),
        payment(450, '2026-11-18'),
      ],
      TODAY,
    )!;
    expect(s.isPaid).toBe(true);
    expect(s.currentPeriod).toMatchObject({ total: 200, prepaid: 150, remaining: 50 });
  });

  it('does not track statements from before the card was added', () => {
    const ledger = ledgerOf(
      [
        tx({ amount: 1000, occurred_on: '2026-08-20' }), // Sep 15 cut: before tracking
        tx({ amount: 500, occurred_on: '2026-10-20' }), // Nov 15 cut
        payment(5000, '2026-10-25'), // paying off the old debt
      ],
      TODAY,
      '2026-10-25',
    );
    expect(at(ledger, '2026-09-15')).toMatchObject({ tracked: false, remaining: 0, total: 1000 });
    // Tracking starts at the Oct 15 cut, so the payment covers what's billed since.
    expect(at(ledger, '2026-11-15')).toMatchObject({ tracked: true, paid: 500, carriedIn: 0 });
    expect(ledger.unapplied).toBe(4500);
  });

  it('does not prepay with a payment for the statement before tracking started', () => {
    // Card added Nov 18: tracking starts at the Nov 15 cut. The Oct 30 payment
    // paid the Oct 15 statement (from before the app), not the Nov 15 one.
    const ledger = ledgerOf(
      [tx({ amount: 700, occurred_on: '2026-11-01' }), payment(900, '2026-10-30')],
      TODAY,
      '2026-11-18',
    );
    expect(at(ledger, '2026-11-15')).toMatchObject({ tracked: true, paid: 0, remaining: 700 });
  });

  it('does not prepay with a payment for debt from before the first known statement', () => {
    // History starts at the Dec 15 statement; the Dec 1 payment settled the
    // Nov 15 one (out of the window, due Dec 5), so the Jan statement is unpaid.
    const s = computeCardStatement(
      CARD,
      CYCLE,
      [tx({ amount: 1000, occurred_on: '2026-12-01' }), payment(1000, '2026-12-01')],
      '2026-12-20',
    )!;
    expect(s.remainingToPay).toBe(1000);
  });

  it('keeps a refund credit of the open statement out until it closes', () => {
    const s = computeCardStatement(
      CARD,
      CYCLE,
      [
        tx({ amount: 1000, occurred_on: '2026-11-01' }),
        tx({ kind: 'income', amount: 300, occurred_on: '2026-11-18' }),
      ],
      TODAY,
    )!;
    expect(s.remainingToPay).toBe(1000);
  });

  it('lists each unpaid statement with its own due date', () => {
    const s = computeCardStatement(
      CARD,
      CYCLE,
      [
        tx({ amount: 1000, occurred_on: '2026-09-20' }), // Oct 15 cut, due Nov 5
        tx({ amount: 500, occurred_on: '2026-10-20' }), // Nov 15 cut, due Dec 5
      ],
      TODAY,
    )!;
    expect(s.unpaidStatements).toEqual([
      { cutDate: '2026-10-15', dueDate: '2026-11-05', amount: 1000, daysUntilDue: -15 },
      { cutDate: '2026-11-15', dueDate: '2026-12-05', amount: 500, daysUntilDue: 15 },
    ]);
    expect(forecastCardStatements(CARD, CYCLE, [], TODAY)).toEqual([]);
  });

  it('groups charges by category, MSI included and withdrawals apart', () => {
    const ledger = ledgerOf([
      tx({ amount: 300, occurred_on: '2026-11-01', category: 'Comida' }),
      tx({ amount: 200, occurred_on: '2026-11-02', category: 'Comida' }),
      tx({ amount: 900, occurred_on: '2026-10-20', category: 'Hogar', installment_months: 3 }),
      tx({ kind: 'transfer', to_account_id: DEBIT, amount: 100, occurred_on: '2026-11-03' }),
      tx({ amount: 50, occurred_on: '2026-11-04' }),
    ]);
    expect(at(ledger, '2026-11-15').categories).toEqual([
      { category: 'Comida', amount: 500 },
      { category: 'Hogar', amount: 300 },
      { category: 'Disposiciones', amount: 100 },
      { category: 'Otros', amount: 50 },
    ]);
  });
});

describe('statementPeriod', () => {
  it('runs from the day after the previous cut to the cut', () => {
    expect(statementPeriod('2026-12-15', 15)).toEqual({ start: '2026-11-16', end: '2026-12-15' });
  });

  it('handles clamped cuts at month end', () => {
    expect(statementPeriod('2026-03-31', 31)).toEqual({ start: '2026-03-01', end: '2026-03-31' });
    expect(statementPeriod('2027-01-31', 31)).toEqual({ start: '2027-01-01', end: '2027-01-31' });
  });
});

describe('forecastCardStatements', () => {
  it('splits the closed statement, the one in progress and later MSI installments', () => {
    const txs = [
      tx({ amount: 1000, occurred_on: '2026-11-10' }), // closed at the Nov 15 cut
      tx({ amount: 400, occurred_on: '2026-11-18' }), // after the cut: Dec 15 statement
      tx({ amount: 300, occurred_on: '2026-11-19', installment_months: 3 }),
    ];
    expect(forecastCardStatements(CARD, CYCLE, txs, TODAY)).toEqual([
      { cutDate: '2026-11-15', dueDate: '2026-12-05', status: 'closed', amount: 1000 },
      { cutDate: '2026-12-15', dueDate: '2027-01-05', status: 'open', amount: 500 },
      { cutDate: '2027-01-15', dueDate: '2027-02-05', status: 'upcoming', amount: 100 },
      { cutDate: '2027-02-15', dueDate: '2027-03-05', status: 'upcoming', amount: 100 },
    ]);
  });

  it('skips a paid statement and statements with nothing charged', () => {
    const txs = [tx({ amount: 1000, occurred_on: '2026-11-10' }), payment(1000, '2026-11-17')];
    expect(forecastCardStatements(CARD, CYCLE, txs, TODAY)).toEqual([]);
  });

  it('returns nothing for a card without a cycle', () => {
    expect(
      forecastCardStatements(CARD, { statementDay: null, paymentDueDay: 5 }, [], TODAY),
    ).toEqual([]);
  });
});
