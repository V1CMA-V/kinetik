import type { CardTransaction } from '@/features/accounts/credit-card';
import { activeMsiPlans } from '@/features/accounts/msi-plans';

const CARD = 'card';
const TODAY = '2026-12-02';

const tx = (id: string, overrides: Partial<CardTransaction>) => ({
  id,
  kind: 'expense' as const,
  account_id: CARD,
  to_account_id: null,
  amount: 0,
  occurred_on: TODAY,
  installment_months: null,
  ...overrides,
});

describe('activeMsiPlans', () => {
  it('counts billed and pending installments by cut', () => {
    // Cut on the 14th: installments on Sep 14, Oct 14, Nov 14, Dec 14, Jan 14, Feb 14.
    const plans = activeMsiPlans(
      CARD,
      14,
      [tx('a', { amount: 600, occurred_on: '2026-09-01', installment_months: 6 })],
      TODAY,
    );
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({
      months: 6,
      billed: 3,
      left: 3,
      monthly: 100,
      remainingAmount: 300,
      nextCut: '2026-12-14',
      lastCut: '2027-02-14',
    });
  });

  it('puts the rounding remainder in the last installment', () => {
    const [plan] = activeMsiPlans(
      CARD,
      14,
      [tx('a', { amount: 1000, occurred_on: '2026-11-20', installment_months: 3 })],
      TODAY,
    );
    expect(plan).toMatchObject({ billed: 0, monthly: 333.33, remainingAmount: 1000 });
  });

  it('skips finished plans, regular charges, other cards and future purchases', () => {
    const plans = activeMsiPlans(
      CARD,
      14,
      [
        tx('done', { amount: 300, occurred_on: '2026-08-01', installment_months: 3 }),
        tx('regular', { amount: 300, occurred_on: '2026-11-01' }),
        tx('other', {
          amount: 300,
          occurred_on: '2026-11-01',
          installment_months: 3,
          account_id: 'x',
        }),
        tx('future', { amount: 300, occurred_on: '2026-12-10', installment_months: 3 }),
        tx('late', { amount: 1200, occurred_on: '2026-11-01', installment_months: 12 }),
        tx('soon', { amount: 300, occurred_on: '2026-11-01', installment_months: 3 }),
      ],
      TODAY,
    );
    expect(plans.map((p) => p.transaction.id)).toEqual(['soon', 'late']);
  });
});
