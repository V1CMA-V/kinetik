import type { CoveredPayment } from '@/features/accounts/payment-coverage';
import { computePaymentRisks, summarizePaymentRisks } from '@/features/accounts/payment-risk';

const payment = (overrides: Partial<CoveredPayment>): CoveredPayment => ({
  accountId: 'c1',
  name: 'Sams',
  institution: 'Invex',
  amount: 1000,
  dueDate: '2026-12-02',
  daysUntilDue: 3,
  leftAfter: 500,
  covered: true,
  incomeBefore: 0,
  leftAfterWithIncome: 500,
  coveredWithIncome: true,
  coveringPayday: null,
  ...overrides,
});

describe('computePaymentRisks', () => {
  it('leaves covered payments out', () => {
    expect(computePaymentRisks([payment({})])).toEqual([]);
    expect(computePaymentRisks([])).toEqual([]);
  });

  it('flags a payment your pay arrives too late for as short (real case)', () => {
    // $2,356 available, $7,722 due Dec 2, next payday Dec 13 (after the due date).
    const risks = computePaymentRisks([
      payment({
        amount: 7722,
        leftAfter: -5366,
        covered: false,
        leftAfterWithIncome: -5366,
        coveredWithIncome: false,
      }),
    ]);
    expect(risks).toEqual([
      {
        accountId: 'c1',
        name: 'Sams',
        institution: 'Invex',
        amount: 7722,
        dueDate: '2026-12-02',
        daysUntilDue: 3,
        level: 'short',
        shortfall: 5366,
        coveringPayday: null,
        paydayDaysBeforeDue: null,
      },
    ]);
  });

  it('counts income in the shortfall', () => {
    const [risk] = computePaymentRisks([
      payment({
        amount: 5000,
        leftAfter: -3000,
        covered: false,
        incomeBefore: 2000,
        leftAfterWithIncome: -1000,
        coveredWithIncome: false,
      }),
    ]);
    expect(risk.level).toBe('short');
    expect(risk.shortfall).toBe(1000);
  });

  it('caps the shortfall at the payment amount (cumulative deficit)', () => {
    const risks = computePaymentRisks([
      payment({
        accountId: 'a',
        amount: 3000,
        leftAfter: -1000,
        covered: false,
        leftAfterWithIncome: -1000,
        coveredWithIncome: false,
      }),
      payment({
        accountId: 'b',
        dueDate: '2026-12-05',
        amount: 500,
        leftAfter: -1500,
        covered: false,
        leftAfterWithIncome: -1500,
        coveredWithIncome: false,
      }),
    ]);
    expect(risks.map((r) => [r.accountId, r.shortfall])).toEqual([
      ['a', 1000],
      ['b', 500],
    ]);
  });

  it('rounds the shortfall to cents', () => {
    const [risk] = computePaymentRisks([
      payment({
        leftAfter: -100.004,
        covered: false,
        leftAfterWithIncome: -100.004,
        coveredWithIncome: false,
      }),
    ]);
    expect(risk.shortfall).toBe(100);
  });

  it('flags a payment covered only by a payday as needs_payday', () => {
    const [risk] = computePaymentRisks([
      payment({
        dueDate: '2026-12-15',
        daysUntilDue: 16,
        leftAfter: -500,
        covered: false,
        incomeBefore: 8000,
        leftAfterWithIncome: 7500,
        coveredWithIncome: true,
        coveringPayday: '2026-12-13',
      }),
    ]);
    expect(risk).toMatchObject({
      level: 'needs_payday',
      shortfall: 0,
      coveringPayday: '2026-12-13',
      paydayDaysBeforeDue: 2,
    });
  });

  it('treats an overdue payment that today money does not cover as short', () => {
    const [risk] = computePaymentRisks([
      payment({
        dueDate: '2026-11-27',
        daysUntilDue: -2,
        amount: 2000,
        leftAfter: -800,
        covered: false,
        // Defensive: even if income were reported, it can't arrive in time.
        incomeBefore: 5000,
        leftAfterWithIncome: 4200,
        coveredWithIncome: true,
        coveringPayday: '2026-11-30',
      }),
    ]);
    expect(risk).toMatchObject({ level: 'short', shortfall: 800, coveringPayday: null });
  });

  it('skips covered overdue payments and zero amounts', () => {
    expect(
      computePaymentRisks([
        payment({ daysUntilDue: -1, dueDate: '2026-11-28' }),
        payment({ amount: 0, covered: false, coveredWithIncome: false, leftAfter: -10 }),
      ]),
    ).toEqual([]);
  });

  it('sorts by due date', () => {
    const risks = computePaymentRisks([
      payment({
        accountId: 'late',
        dueDate: '2026-12-20',
        leftAfter: -10,
        covered: false,
        leftAfterWithIncome: -10,
        coveredWithIncome: false,
      }),
      payment({
        accountId: 'soon',
        dueDate: '2026-12-01',
        leftAfter: -10,
        covered: false,
        leftAfterWithIncome: -10,
        coveredWithIncome: false,
      }),
    ]);
    expect(risks.map((r) => r.accountId)).toEqual(['soon', 'late']);
  });
});

describe('summarizePaymentRisks', () => {
  it('is empty without risks', () => {
    expect(summarizePaymentRisks([])).toEqual({
      level: null,
      count: 0,
      shortCount: 0,
      totalShortfall: 0,
    });
  });

  it('reports short as the worst level and adds up shortfalls', () => {
    const risks = computePaymentRisks([
      payment({
        accountId: 'a',
        leftAfter: -300.1,
        covered: false,
        leftAfterWithIncome: -300.1,
        coveredWithIncome: false,
      }),
      payment({
        accountId: 'b',
        dueDate: '2026-12-10',
        leftAfter: -500,
        covered: false,
        incomeBefore: 8000,
        leftAfterWithIncome: 7500,
        coveringPayday: '2026-12-05',
      }),
      payment({
        accountId: 'c',
        dueDate: '2026-12-20',
        leftAfter: -500.2,
        covered: false,
        leftAfterWithIncome: -200.2,
        coveredWithIncome: false,
      }),
    ]);
    expect(summarizePaymentRisks(risks)).toEqual({
      level: 'short',
      count: 3,
      shortCount: 2,
      totalShortfall: 500.3,
    });
  });

  it('reports needs_payday when nothing is short', () => {
    const risks = computePaymentRisks([
      payment({ leftAfter: -1, covered: false, coveringPayday: '2026-12-01' }),
    ]);
    expect(summarizePaymentRisks(risks)).toMatchObject({ level: 'needs_payday', count: 1 });
  });
});
