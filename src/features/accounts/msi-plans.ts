/**
 * "Meses sin intereses" plans of a credit card (pure, no React/Supabase).
 *
 * Same rules as the card ledger: installment k is billed in the statement that
 * closes at the k-th cut on or after the purchase, and it counts as billed once
 * that cut is on or before today.
 */
import { type CardTransaction, installmentAmounts, installmentCuts } from './credit-card';

export type MsiPlan<T extends CardTransaction> = {
  transaction: T;
  months: number;
  /** Installments already billed (their cut passed). */
  billed: number;
  /** Installments still to bill. */
  left: number;
  /** Regular installment (the last one may differ by cents). */
  monthly: number;
  /** Sum of the installments still to bill. */
  remainingAmount: number;
  /** Cut that bills the next installment. */
  nextCut: string;
  /** Cut that bills the last installment. */
  lastCut: string;
};

/**
 * Active MSI plans charged to `accountId` (something left to bill), the ones
 * that finish soonest first.
 */
export function activeMsiPlans<T extends CardTransaction>(
  accountId: string,
  statementDay: number,
  transactions: T[],
  today: string,
): MsiPlan<T>[] {
  const plans: MsiPlan<T>[] = [];
  for (const t of transactions) {
    if (t.account_id !== accountId || t.kind !== 'expense' || !t.installment_months) continue;
    if (t.occurred_on > today) continue;
    const months = t.installment_months;
    const cuts = installmentCuts(t.occurred_on, months, statementDay);
    const amounts = installmentAmounts(t.amount, months);
    const billed = cuts.filter((cut) => cut <= today).length;
    if (billed >= months) continue;
    plans.push({
      transaction: t,
      months,
      billed,
      left: months - billed,
      monthly: amounts[0],
      remainingAmount: Math.round(amounts.slice(billed).reduce((sum, a) => sum + a, 0) * 100) / 100,
      nextCut: cuts[billed],
      lastCut: cuts[months - 1],
    });
  }
  return plans.sort(
    (a, b) => a.lastCut.localeCompare(b.lastCut) || b.remainingAmount - a.remainingAmount,
  );
}
