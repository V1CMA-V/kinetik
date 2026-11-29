/**
 * Credit health of the user's credit cards (pure, no React/Supabase).
 *
 * Two habits weigh the most in a Buró de Crédito score: keeping the used credit
 * low (utilization = debt / limit, ideally under 30%) and paying each statement
 * in full by its due date.
 *
 * - Utilization only counts active cards in `currency` with a `credit_limit`
 *   above 0. Card debt is a negative balance; an overpaid card owes 0.
 * - On-time history uses every active credit card (any currency), from the
 *   statements of its ledger: closed, tracked and with something to pay. One is
 *   on time when it was settled (`paidOn`) on or before its due date, and a miss
 *   when it was settled late or is still unpaid after its due date. Unpaid ones
 *   whose due date hasn't passed yet don't count either way.
 */
import type { CardLedger, LedgerStatement } from './credit-card';
import { DEFAULT_CURRENCY } from './constants';

export type UtilizationStatus = 'excellent' | 'good' | 'high' | 'critical';

/** Utilization the user should stay under. */
export const TARGET_UTILIZATION = 0.3;

export type CreditHealthAccount = {
  id: string;
  name: string;
  type: string;
  balance: number;
  credit_limit: number | null;
  currency: string;
  is_active: boolean;
};

export type OnTimeHistory = {
  /** Closed statements paid in full by their due date. */
  onTime: number;
  /** Closed statements paid late or still unpaid after their due date. */
  missed: number;
  /** Consecutive most recent closed statements paid in full on time. */
  streak: number;
};

export type Utilization = {
  /** What's owed (0 for a card paid in excess). */
  debt: number;
  limit: number;
  /** `debt / limit`, 0..∞ (over 1 when over the limit). */
  utilization: number;
  status: UtilizationStatus;
  /** Payment that takes the utilization down to 30%. */
  toTarget: number;
};

export type CreditHealthCard = Utilization & {
  accountId: string;
  name: string;
  currency: string;
  history: OnTimeHistory;
};

export type CreditHealth = {
  /** Active credit cards, any currency, with a limit or not. */
  creditCards: number;
  /** Cards in `currency` with a limit, highest utilization first. */
  cards: CreditHealthCard[];
  /** Every card in `cards` together; `null` when there are none. */
  total: Utilization | null;
  /** Active cards in `currency` without a credit limit (can't measure them). */
  cardsWithoutLimit: number;
  /** Their ids, in the order the cards were given. */
  cardsWithoutLimitIds: string[];
  /** Every active credit card's statements together, by due date. */
  history: OnTimeHistory;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function utilizationStatus(utilization: number): UtilizationStatus {
  if (utilization < 0.1) return 'excellent';
  if (utilization < TARGET_UTILIZATION) return 'good';
  if (utilization < 0.5) return 'high';
  return 'critical';
}

function utilizationOf(debt: number, limit: number): Utilization {
  const utilization = debt / limit;
  return {
    debt: round2(debt),
    limit: round2(limit),
    utilization,
    status: utilizationStatus(utilization),
    toTarget: round2(Math.max(0, debt - TARGET_UTILIZATION * limit)),
  };
}

type Outcome = 'onTime' | 'missed';

/** How a statement was paid; `null` when it doesn't count (yet). */
export function statementOutcome(s: LedgerStatement, today: string): Outcome | null {
  if (s.status !== 'closed' || !s.tracked || s.total <= 0) return null;
  if (s.paidOn) return s.paidOn <= s.dueDate ? 'onTime' : 'missed';
  return s.dueDate < today ? 'missed' : null;
}

type Scored = { dueDate: string; cutDate: string; outcome: Outcome };

function scoreLedger(ledger: CardLedger | null | undefined, today: string): Scored[] {
  if (!ledger) return [];
  return ledger.statements.flatMap((s) => {
    const outcome = statementOutcome(s, today);
    return outcome ? [{ dueDate: s.dueDate, cutDate: s.cutDate, outcome }] : [];
  });
}

function summarize(scored: Scored[]): OnTimeHistory {
  const recentFirst = [...scored].sort(
    (a, b) => b.dueDate.localeCompare(a.dueDate) || b.cutDate.localeCompare(a.cutDate),
  );
  const firstMiss = recentFirst.findIndex((s) => s.outcome === 'missed');
  const onTime = scored.filter((s) => s.outcome === 'onTime').length;
  return {
    onTime,
    missed: scored.length - onTime,
    streak: firstMiss === -1 ? recentFirst.length : firstMiss,
  };
}

export function computeCreditHealth({
  cards,
  ledgers,
  currency = DEFAULT_CURRENCY,
  today,
}: {
  cards: CreditHealthAccount[];
  ledgers: Record<string, CardLedger | null>;
  currency?: string;
  today: string;
}): CreditHealth {
  const creditCards = cards.filter((c) => c.type === 'credit_card' && c.is_active);

  const scoredByCard = new Map(creditCards.map((c) => [c.id, scoreLedger(ledgers[c.id], today)]));
  const inCurrency = creditCards.filter((c) => c.currency === currency);
  const withLimit = inCurrency.filter((c) => (c.credit_limit ?? 0) > 0);
  const withoutLimit = inCurrency.filter((c) => !((c.credit_limit ?? 0) > 0));

  const measured = withLimit
    .map((c): CreditHealthCard => ({
      accountId: c.id,
      name: c.name,
      currency: c.currency,
      ...utilizationOf(Math.max(0, -c.balance), c.credit_limit!),
      history: summarize(scoredByCard.get(c.id) ?? []),
    }))
    .sort((a, b) => b.utilization - a.utilization || a.name.localeCompare(b.name));

  const totalDebt = withLimit.reduce((sum, c) => sum + Math.max(0, -c.balance), 0);
  const totalLimit = withLimit.reduce((sum, c) => sum + c.credit_limit!, 0);

  return {
    creditCards: creditCards.length,
    cards: measured,
    total: totalLimit > 0 ? utilizationOf(totalDebt, totalLimit) : null,
    cardsWithoutLimit: withoutLimit.length,
    cardsWithoutLimitIds: withoutLimit.map((c) => c.id),
    history: summarize([...scoredByCard.values()].flat()),
  };
}
