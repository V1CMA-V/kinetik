import type { CardTransaction } from '@/features/accounts/credit-card';
import {
  currentCuts,
  cutMonthCharges,
  type CycleCard,
  groupStatementsByCutMonth,
} from '@/features/accounts/statements-by-cut';

const SAMS = 'sams';
const BBVA = 'bbva';
const DEBIT = 'debit';
const TODAY = '2026-11-29';

const tx = (overrides: Partial<CardTransaction>): CardTransaction => ({
  kind: 'expense',
  account_id: SAMS,
  to_account_id: null,
  amount: 0,
  occurred_on: TODAY,
  installment_months: null,
  ...overrides,
});

const payment = (amount: number, occurred_on: string, to = SAMS) =>
  tx({ kind: 'transfer', account_id: DEBIT, to_account_id: to, amount, occurred_on });

const CARDS: CycleCard[] = [
  {
    accountId: SAMS,
    name: "Sam's",
    currency: 'MXN',
    statementDay: 7,
    paymentDueDay: 2,
    trackedSince: null,
  },
  {
    accountId: BBVA,
    name: 'BBVA',
    currency: 'MXN',
    statementDay: 31,
    paymentDueDay: 20,
    trackedSince: null,
  },
];

describe('groupStatementsByCutMonth', () => {
  it("puts Sam's November cut in November even though it's due in December", () => {
    const transactions = [
      tx({ amount: 800, occurred_on: '2026-10-20', category: 'Súper' }),
      tx({ amount: 500, occurred_on: '2026-11-07', category: 'Gasolina' }),
      tx({ kind: 'income', amount: 100, occurred_on: '2026-10-25' }),
    ];
    const november = groupStatementsByCutMonth(CARDS, transactions, '2026-11-01', TODAY, 'MXN');
    expect(november.total).toBe(1200);
    expect(november.statements).toMatchObject([
      {
        accountId: SAMS,
        cutDate: '2026-11-07',
        dueDate: '2026-12-02',
        status: 'closed',
        charges: 1300,
        refunds: 100,
        remaining: 1200,
      },
    ]);
    expect(november.categories).toEqual([
      { category: 'Súper', amount: 800 },
      { category: 'Gasolina', amount: 500 },
    ]);
    expect(
      groupStatementsByCutMonth(CARDS, transactions, '2026-12-01', TODAY, 'MXN').statements,
    ).toEqual([]);
  });

  it('shows how each closed statement was paid', () => {
    const transactions = [
      tx({ amount: 700, occurred_on: '2026-09-01' }), // Sep 7 cut
      payment(700, '2026-09-20'),
      tx({ amount: 400, occurred_on: '2026-09-20' }), // Oct 7 cut
      payment(100, '2026-10-10'),
    ];
    const sep = groupStatementsByCutMonth(CARDS, transactions, '2026-09-01', TODAY, 'MXN');
    expect(sep.statements).toMatchObject([{ remaining: 0, paidOn: '2026-09-20' }]);
    const oct = groupStatementsByCutMonth(CARDS, transactions, '2026-10-01', TODAY, 'MXN');
    expect(oct.statements).toMatchObject([{ paid: 100, remaining: 300, overdue: true }]);
  });

  it('marks the statement in progress and clamps a cut on day 31', () => {
    const transactions = [
      tx({ amount: 300, occurred_on: '2026-11-10' }),
      tx({ account_id: BBVA, amount: 450, occurred_on: '2026-11-15' }),
    ];
    expect(
      groupStatementsByCutMonth(CARDS, transactions, '2026-11-01', TODAY, 'MXN').statements,
    ).toMatchObject([{ accountId: BBVA, cutDate: '2026-11-30', status: 'open' }]);
    expect(
      groupStatementsByCutMonth(CARDS, transactions, '2026-12-01', TODAY, 'MXN').statements,
    ).toMatchObject([{ accountId: SAMS, cutDate: '2026-12-07', status: 'open', total: 300 }]);

    const feb = groupStatementsByCutMonth(
      CARDS,
      [tx({ account_id: BBVA, amount: 100, occurred_on: '2027-02-10' })],
      '2027-02-01',
      '2027-02-15',
      'MXN',
    );
    expect(feb.statements[0].cutDate).toBe('2027-02-28');
  });

  it('shows later months with only their MSI installments', () => {
    const transactions = [tx({ amount: 1200, occurred_on: '2026-11-10', installment_months: 3 })];
    const february = groupStatementsByCutMonth(CARDS, transactions, '2027-02-01', TODAY, 'MXN');
    expect(february.statements).toMatchObject([
      { accountId: SAMS, cutDate: '2027-02-07', status: 'upcoming', msiInstallments: 400 },
    ]);
  });

  it('leaves statements from before the card was added without payment status', () => {
    const cards = CARDS.map((c) => ({ ...c, trackedSince: '2026-11-01' }));
    const transactions = [tx({ amount: 700, occurred_on: '2026-09-01' })];
    expect(
      groupStatementsByCutMonth(cards, transactions, '2026-09-01', TODAY, 'MXN').statements,
    ).toMatchObject([{ cutDate: '2026-09-07', tracked: false, remaining: 0 }]);
    expect(
      groupStatementsByCutMonth(CARDS, transactions, '2026-09-01', TODAY, 'USD').statements,
    ).toEqual([]);
  });
});

describe('currentCuts', () => {
  it('splits closed statements (with older unpaid ones) from the ones in progress', () => {
    const transactions = [
      tx({ amount: 500, occurred_on: '2026-09-20' }), // Oct 7 cut, never paid
      tx({ amount: 800, occurred_on: '2026-10-20' }), // Nov 7 cut
      tx({ amount: 300, occurred_on: '2026-11-10' }), // in progress
      tx({ account_id: BBVA, amount: 450, occurred_on: '2026-11-15' }), // BBVA, cut Nov 30
    ];
    const cuts = currentCuts(CARDS, transactions, TODAY, 'MXN');
    expect(cuts.hasPending).toBe(true);
    expect(cuts.closed.statements).toMatchObject([
      { accountId: SAMS, cutDate: '2026-10-07', remaining: 500, overdue: true },
      { accountId: SAMS, cutDate: '2026-11-07', remaining: 800, carriedIn: 500 },
    ]);
    expect(cuts.open.statements).toMatchObject([
      { accountId: BBVA, cutDate: '2026-11-30', total: 450 },
      { accountId: SAMS, cutDate: '2026-12-07', total: 300 },
    ]);
    expect(cuts.open.total).toBe(750);
  });

  it('has nothing pending once every closed statement is paid', () => {
    const transactions = [
      tx({ amount: 800, occurred_on: '2026-10-20' }),
      payment(800, '2026-11-20'),
    ];
    const cuts = currentCuts(CARDS, transactions, TODAY, 'MXN');
    expect(cuts.hasPending).toBe(false);
    expect(cuts.closed.statements).toMatchObject([
      { accountId: SAMS, remaining: 0, paidOn: '2026-11-20' },
    ]);
  });
});

describe('cutMonthCharges', () => {
  const withId = (id: string, overrides: Partial<CardTransaction>) => ({ ...tx(overrides), id });

  it('lists the charges behind a category of the cuts of a month', () => {
    const transactions = [
      withId('a', { amount: 800, occurred_on: '2026-10-20', category: 'Compras' }),
      withId('b', { amount: 300, occurred_on: '2026-11-05', category: 'Compras' }),
      withId('c', { amount: 500, occurred_on: '2026-11-01', category: 'Gasolina' }),
      // Next statement (cuts Dec 7).
      withId('d', { amount: 200, occurred_on: '2026-11-10', category: 'Compras' }),
      // MSI from September: installment 3 of 6 lands on the Nov 7 cut.
      withId('e', {
        amount: 600,
        occurred_on: '2026-09-01',
        category: 'Compras',
        installment_months: 6,
      }),
      withId('f', {
        amount: 150,
        occurred_on: '2026-11-20',
        account_id: BBVA,
        category: 'Compras',
      }),
      withId('g', { kind: 'income', amount: 50, occurred_on: '2026-11-02', category: 'Compras' }),
    ];
    const charges = cutMonthCharges(CARDS, transactions, '2026-11-01', TODAY, 'MXN', 'Compras');
    expect(
      charges.map((c) => [c.transaction.id, c.statement.cutDate, c.amount, c.installment]),
    ).toEqual([
      ['b', '2026-11-07', 300, null],
      ['a', '2026-11-07', 800, null],
      ['e', '2026-11-07', 100, { number: 3, of: 6 }],
      // BBVA cuts on the 31st, clamped to Nov 30.
      ['f', '2026-11-30', 150, null],
    ]);

    const group = groupStatementsByCutMonth(CARDS, transactions, '2026-11-01', TODAY, 'MXN');
    const compras = group.categories.find((c) => c.category === 'Compras')?.amount;
    expect(charges.reduce((sum, c) => sum + c.amount, 0)).toBe(compras);
  });

  it('lists transfers out of the card as disposiciones', () => {
    const transactions = [
      withId('a', {
        kind: 'transfer',
        to_account_id: DEBIT,
        amount: 1000,
        occurred_on: '2026-11-03',
      }),
    ];
    expect(
      cutMonthCharges(CARDS, transactions, '2026-11-01', TODAY, 'MXN', 'Disposiciones').map(
        (c) => c.transaction.id,
      ),
    ).toEqual(['a']);
  });
});
