/**
 * Card payments at risk of not being paid on time (pure, no React/Supabase).
 *
 * Built on top of `computePaymentCoverage` (payments are cumulative, soonest due first):
 * - `short`: not even your fixed pay before the due date covers it
 *   (`!coveredWithIncome`). An overdue payment that today's money doesn't cover is
 *   `short` too, since no income can arrive in time anymore.
 * - `needs_payday`: today's money isn't enough, but a payday before the due date
 *   covers it (`!covered && coveredWithIncome`); `coveringPayday` says which one.
 * - Covered payments are left out.
 * - `shortfall` is the money missing for THIS payment: coverage is cumulative, so
 *   the running deficit may include earlier payments; it's capped at the amount.
 */
import { daysBetween } from './credit-card';
import type { CoveredPayment } from './payment-coverage';

export type PaymentRiskLevel = 'short' | 'needs_payday';

export type PaymentRisk = {
  accountId: string;
  name: string;
  institution: string | null;
  amount: number;
  dueDate: string;
  daysUntilDue: number;
  level: PaymentRiskLevel;
  /** Money missing for this payment (income counted). > 0 for `short`, 0 for `needs_payday`. */
  shortfall: number;
  /** Payday that covers it (`needs_payday` only). */
  coveringPayday: string | null;
  /** Days between `coveringPayday` and the due date (`needs_payday` only). */
  paydayDaysBeforeDue: number | null;
};

export type PaymentRiskSummary = {
  /** `short` if any payment is short, otherwise `needs_payday`; null without risks. */
  level: PaymentRiskLevel | null;
  count: number;
  shortCount: number;
  /** Sum of the `short` shortfalls. */
  totalShortfall: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computePaymentRisks(payments: CoveredPayment[]): PaymentRisk[] {
  const risks: PaymentRisk[] = [];
  for (const p of payments) {
    if (p.amount <= 0 || p.covered) continue;
    const base = {
      accountId: p.accountId,
      name: p.name,
      institution: p.institution,
      amount: p.amount,
      dueDate: p.dueDate,
      daysUntilDue: p.daysUntilDue,
    };
    const overdue = p.daysUntilDue < 0;
    if (!overdue && p.coveredWithIncome) {
      risks.push({
        ...base,
        level: 'needs_payday',
        shortfall: 0,
        coveringPayday: p.coveringPayday,
        paydayDaysBeforeDue: p.coveringPayday ? daysBetween(p.coveringPayday, p.dueDate) : null,
      });
      continue;
    }
    // Overdue: only today's money counts.
    const left = overdue ? p.leftAfter : p.leftAfterWithIncome;
    risks.push({
      ...base,
      level: 'short',
      shortfall: round2(Math.min(p.amount, -left)),
      coveringPayday: null,
      paydayDaysBeforeDue: null,
    });
  }
  return risks.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function summarizePaymentRisks(risks: PaymentRisk[]): PaymentRiskSummary {
  const short = risks.filter((r) => r.level === 'short');
  return {
    level: short.length ? 'short' : risks.length ? 'needs_payday' : null,
    count: risks.length,
    shortCount: short.length,
    totalShortfall: round2(short.reduce((sum, r) => sum + r.shortfall, 0)),
  };
}
