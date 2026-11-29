import {
  buildCardLedger,
  type CardLedger,
  type LedgerStatement,
} from '@/features/accounts/credit-card';
import {
  computeCreditHealth,
  type CreditHealthAccount,
  statementOutcome,
  utilizationStatus,
} from '@/features/accounts/credit-health';

const TODAY = '2026-11-20';

const card = (id: string, overrides: Partial<CreditHealthAccount> = {}): CreditHealthAccount => ({
  id,
  name: id,
  type: 'credit_card',
  balance: 0,
  credit_limit: 10000,
  currency: 'MXN',
  is_active: true,
  ...overrides,
});

const stmt = (overrides: Partial<LedgerStatement>): LedgerStatement => ({
  cutDate: '2026-10-15',
  dueDate: '2026-11-05',
  status: 'closed',
  charges: 1000,
  refunds: 0,
  msiInstallments: 0,
  total: 1000,
  categories: [],
  tracked: true,
  paid: 1000,
  remaining: 0,
  carriedIn: 0,
  paidOn: '2026-11-01',
  overdue: false,
  ...overrides,
});

const ledger = (statements: LedgerStatement[]): CardLedger => ({
  lastCutDate: '2026-11-15',
  nextCutDate: '2026-12-15',
  statements,
  unapplied: 0,
});

const onTime = (cutDate: string, dueDate: string) => stmt({ cutDate, dueDate, paidOn: dueDate });
const late = (cutDate: string, dueDate: string, paidOn: string) =>
  stmt({ cutDate, dueDate, paidOn });
const unpaid = (cutDate: string, dueDate: string) =>
  stmt({ cutDate, dueDate, paid: 0, remaining: 1000, paidOn: null, overdue: dueDate < TODAY });

const health = (cards: CreditHealthAccount[], ledgers: Record<string, CardLedger | null> = {}) =>
  computeCreditHealth({ cards, ledgers, today: TODAY });

describe('utilizationStatus', () => {
  it('uses the 10/30/50% thresholds', () => {
    expect(utilizationStatus(0)).toBe('excellent');
    expect(utilizationStatus(0.0999)).toBe('excellent');
    expect(utilizationStatus(0.1)).toBe('good');
    expect(utilizationStatus(0.2999)).toBe('good');
    expect(utilizationStatus(0.3)).toBe('high');
    expect(utilizationStatus(0.4999)).toBe('high');
    expect(utilizationStatus(0.5)).toBe('critical');
    expect(utilizationStatus(1.2)).toBe('critical');
  });
});

describe('computeCreditHealth: utilization', () => {
  it('returns an empty summary without cards', () => {
    expect(health([])).toEqual({
      creditCards: 0,
      cards: [],
      total: null,
      cardsWithoutLimit: 0,
      cardsWithoutLimitIds: [],
      history: { onTime: 0, missed: 0, streak: 0 },
    });
  });

  it('measures a card from its negative balance', () => {
    const h = health([card('a', { balance: -19255.6, credit_limit: 25600 })]);
    expect(h.cards).toHaveLength(1);
    const [a] = h.cards;
    expect(a.debt).toBe(19255.6);
    expect(a.limit).toBe(25600);
    expect(a.utilization).toBeCloseTo(0.7522, 4);
    expect(a.status).toBe('critical');
    // 19,255.60 - 7,680
    expect(a.toTarget).toBe(11575.6);
    expect(h.total).toEqual({
      debt: 19255.6,
      limit: 25600,
      utilization: a.utilization,
      status: 'critical',
      toTarget: 11575.6,
    });
  });

  it('treats an overpaid card as owing nothing', () => {
    const [a] = health([card('a', { balance: 500 })]).cards;
    expect(a.debt).toBe(0);
    expect(a.utilization).toBe(0);
    expect(a.status).toBe('excellent');
    expect(a.toTarget).toBe(0);
  });

  it('needs nothing to reach the target when already under 30%', () => {
    const [a] = health([card('a', { balance: -2500 })]).cards;
    expect(a.status).toBe('good');
    expect(a.toTarget).toBe(0);
  });

  it('adds the cards up for the total and sorts them by utilization', () => {
    const h = health([
      card('low', { balance: -500, credit_limit: 10000 }),
      card('high', { balance: -4000, credit_limit: 5000 }),
      card('mid', { balance: -3500, credit_limit: 10000 }),
    ]);
    expect(h.cards.map((c) => c.accountId)).toEqual(['high', 'mid', 'low']);
    expect(h.cards.map((c) => c.status)).toEqual(['critical', 'high', 'excellent']);
    expect(h.total?.debt).toBe(8000);
    expect(h.total?.limit).toBe(25000);
    expect(h.total?.utilization).toBeCloseTo(0.32);
    expect(h.total?.status).toBe('high');
    expect(h.total?.toTarget).toBe(500);
  });

  it('lets an overpaid card lower the total only through its limit', () => {
    const h = health([
      card('a', { balance: -4000, credit_limit: 10000 }),
      card('b', { balance: 1000, credit_limit: 10000 }),
    ]);
    expect(h.total?.debt).toBe(4000);
    expect(h.total?.utilization).toBeCloseTo(0.2);
  });

  it('rounds the amount to pay to cents', () => {
    const [a] = health([card('a', { balance: -1000.005, credit_limit: 1000.01 })]).cards;
    expect(a.toTarget).toBe(Math.round((1000.005 - 0.3 * 1000.01) * 100) / 100);
  });

  it('counts cards without a limit (null or 0) but does not measure them', () => {
    const h = health([
      card('a', { credit_limit: null, balance: -900 }),
      card('b', { credit_limit: 0, balance: -900 }),
      card('c', { balance: -1000 }),
    ]);
    expect(h.creditCards).toBe(3);
    expect(h.cardsWithoutLimit).toBe(2);
    expect(h.cardsWithoutLimitIds).toEqual(['a', 'b']);
    expect(h.cards.map((c) => c.accountId)).toEqual(['c']);
    expect(h.total?.debt).toBe(1000);
  });

  it('has no total when no card has a limit', () => {
    const h = health([card('a', { credit_limit: null })]);
    expect(h.creditCards).toBe(1);
    expect(h.total).toBeNull();
    expect(h.cards).toEqual([]);
    expect(h.cardsWithoutLimit).toBe(1);
  });

  it('only measures cards in the given currency', () => {
    const cards = [
      card('mxn', { balance: -1000 }),
      card('usd', { balance: -900, credit_limit: 1000, currency: 'USD' }),
      card('usd-no-limit', { credit_limit: null, currency: 'USD' }),
    ];
    const mxn = health(cards);
    expect(mxn.creditCards).toBe(3);
    expect(mxn.cards.map((c) => c.accountId)).toEqual(['mxn']);
    expect(mxn.total?.utilization).toBeCloseTo(0.1);
    expect(mxn.cardsWithoutLimit).toBe(0);

    const usd = computeCreditHealth({ cards, ledgers: {}, currency: 'USD', today: TODAY });
    expect(usd.cards.map((c) => c.accountId)).toEqual(['usd']);
    expect(usd.total?.status).toBe('critical');
    expect(usd.cardsWithoutLimit).toBe(1);
  });

  it('ignores other account types and archived cards', () => {
    const h = health([
      { ...card('debit'), type: 'debit', balance: 5000 },
      card('archived', { is_active: false, balance: -9000 }),
    ]);
    expect(h.creditCards).toBe(0);
    expect(h.cards).toEqual([]);
    expect(h.total).toBeNull();
  });
});

describe('statementOutcome', () => {
  it('is on time when settled on or before the due date', () => {
    expect(statementOutcome(stmt({ paidOn: '2026-11-05' }), TODAY)).toBe('onTime');
    // Paid ahead, even before the cut.
    expect(statementOutcome(stmt({ paidOn: '2026-10-10' }), TODAY)).toBe('onTime');
  });

  it('is a miss when settled late or still unpaid after the due date', () => {
    expect(statementOutcome(stmt({ paidOn: '2026-11-06' }), TODAY)).toBe('missed');
    expect(statementOutcome(unpaid('2026-10-15', '2026-11-05'), TODAY)).toBe('missed');
    // Partially paid by the due date is still a miss.
    expect(statementOutcome(stmt({ paid: 400, remaining: 600, paidOn: null }), TODAY)).toBe(
      'missed',
    );
  });

  it('does not count a statement whose due date has not passed', () => {
    expect(statementOutcome(unpaid('2026-11-15', '2026-12-05'), TODAY)).toBeNull();
    // Due today: there's still time.
    expect(statementOutcome(unpaid('2026-11-01', TODAY), TODAY)).toBeNull();
  });

  it('ignores open, untracked and zero statements', () => {
    expect(statementOutcome(stmt({ status: 'open' }), TODAY)).toBeNull();
    expect(statementOutcome(stmt({ status: 'upcoming' }), TODAY)).toBeNull();
    expect(
      statementOutcome(stmt({ tracked: false, paid: 0, remaining: 0, paidOn: null }), TODAY),
    ).toBeNull();
    expect(
      statementOutcome(stmt({ total: 0, paid: 0, remaining: 0, paidOn: null }), TODAY),
    ).toBeNull();
  });
});

describe('computeCreditHealth: on-time history', () => {
  it('has nothing to measure without ledgers', () => {
    const h = health([card('a')], { a: null });
    expect(h.history).toEqual({ onTime: 0, missed: 0, streak: 0 });
    expect(h.cards[0].history).toEqual({ onTime: 0, missed: 0, streak: 0 });
  });

  it('counts the streak from the most recent statement back to the first miss', () => {
    const h = health([card('a')], {
      a: ledger([
        onTime('2026-06-15', '2026-07-05'),
        late('2026-07-15', '2026-08-05', '2026-08-10'),
        onTime('2026-08-15', '2026-09-05'),
        onTime('2026-09-15', '2026-10-05'),
        onTime('2026-10-15', '2026-11-05'),
        // Not due yet: neither on time nor a miss.
        unpaid('2026-11-15', '2026-12-05'),
        stmt({ cutDate: '2026-12-15', dueDate: '2027-01-05', status: 'open', paidOn: null }),
      ]),
    });
    expect(h.history).toEqual({ onTime: 4, missed: 1, streak: 3 });
    expect(h.cards[0].history).toEqual(h.history);
  });

  it('has no streak when the most recent statement was missed', () => {
    const h = health([card('a')], {
      a: ledger([onTime('2026-09-15', '2026-10-05'), unpaid('2026-10-15', '2026-11-05')]),
    });
    expect(h.history).toEqual({ onTime: 1, missed: 1, streak: 0 });
  });

  it('skips zero and untracked statements', () => {
    const h = health([card('a')], {
      a: ledger([
        stmt({ cutDate: '2026-08-15', dueDate: '2026-09-05', tracked: false, paidOn: null }),
        stmt({ cutDate: '2026-09-15', dueDate: '2026-10-05', total: 0, paid: 0, paidOn: null }),
        onTime('2026-10-15', '2026-11-05'),
      ]),
    });
    expect(h.history).toEqual({ onTime: 1, missed: 0, streak: 1 });
  });

  it('merges every card by due date for the overall streak', () => {
    const h = health([card('a'), card('b', { credit_limit: null })], {
      a: ledger([onTime('2026-09-15', '2026-10-05'), onTime('2026-10-15', '2026-11-05')]),
      // Card b missed one due between card a's two statements.
      b: ledger([late('2026-09-28', '2026-10-18', '2026-10-25')]),
    });
    expect(h.history).toEqual({ onTime: 2, missed: 1, streak: 1 });
    expect(h.cards[0].history).toEqual({ onTime: 2, missed: 0, streak: 2 });
  });

  it('includes cards in other currencies in the history', () => {
    const h = health([card('usd', { currency: 'USD' })], {
      usd: ledger([onTime('2026-10-15', '2026-11-05')]),
    });
    expect(h.cards).toEqual([]);
    expect(h.history).toEqual({ onTime: 1, missed: 0, streak: 1 });
  });

  it('works with a real ledger', () => {
    const CARD = 'card';
    const charge = (amount: number, occurred_on: string) => ({
      kind: 'expense' as const,
      account_id: CARD,
      to_account_id: null,
      amount,
      occurred_on,
      installment_months: null,
    });
    const payment = (amount: number, occurred_on: string) => ({
      kind: 'transfer' as const,
      account_id: 'debit',
      to_account_id: CARD,
      amount,
      occurred_on,
      installment_months: null,
    });
    const real = buildCardLedger(
      CARD,
      { statementDay: 15, paymentDueDay: 5 },
      [
        // Cut Sep 15, due Oct 5: paid on time.
        charge(1000, '2026-08-20'),
        payment(1000, '2026-10-01'),
        // Cut Oct 15, due Nov 5: paid late.
        charge(500, '2026-09-20'),
        payment(500, '2026-11-10'),
        // Cut Nov 15, due Dec 5: not due yet.
        charge(300, '2026-10-20'),
      ],
      TODAY,
    );
    const h = health([card(CARD, { balance: -300 })], { [CARD]: real });
    expect(h.history).toEqual({ onTime: 1, missed: 1, streak: 0 });
  });
});
