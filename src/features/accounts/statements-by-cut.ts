/**
 * Card statements grouped by the month their cut falls in (pure, no React/Supabase).
 *
 * A statement belongs to the month of its cut, not of its due date: a card that
 * cuts on Nov 7 and is due Dec 2 counts in November. Each card has exactly one
 * cut per month (clamped to the month's last day).
 */
import {
  buildCardLedger,
  type CardLedger,
  type CardTransaction,
  type CategoryAmount,
  cutOnOrBefore,
  type LedgerStatement,
} from './credit-card';

export type CycleCard = {
  accountId: string;
  name: string;
  currency: string;
  statementDay: number;
  paymentDueDay: number;
  /** Day the card was added to the app (see `CardCycle.trackedSince`). */
  trackedSince: string | null;
};

export type CutMonthStatement = LedgerStatement & { accountId: string; name: string };

export type CutMonth = {
  total: number;
  /** Earliest cut first. */
  statements: CutMonthStatement[];
  /** Charges of every statement by category, highest first. */
  categories: CategoryAmount[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;

function toGroup(statements: CutMonthStatement[]): CutMonth {
  const byCategory = new Map<string, number>();
  for (const s of statements) {
    for (const c of s.categories) {
      byCategory.set(c.category, (byCategory.get(c.category) ?? 0) + c.amount);
    }
  }
  return {
    total: round2(statements.reduce((sum, s) => sum + s.total, 0)),
    statements: statements.sort((a, b) => a.cutDate.localeCompare(b.cutDate) || b.total - a.total),
    categories: [...byCategory.entries()]
      .map(([category, amount]) => ({ category, amount: round2(amount) }))
      .sort((a, b) => b.amount - a.amount),
  };
}

function ledgersOf(
  cards: CycleCard[],
  transactions: CardTransaction[],
  today: string,
  currency: string,
) {
  return cards.flatMap((card) => {
    if (card.currency !== currency) return [];
    const ledger = buildCardLedger(card.accountId, card, transactions, today);
    return ledger ? [{ card, ledger }] : [];
  });
}

const withCard = (card: CycleCard, s: LedgerStatement): CutMonthStatement => ({
  ...s,
  accountId: card.accountId,
  name: card.name,
});

/** Statements of every `currency` card whose cut falls in the month of `month`. */
export function groupStatementsByCutMonth(
  cards: CycleCard[],
  transactions: CardTransaction[],
  month: string,
  today: string,
  currency: string,
): CutMonth {
  const [y, m] = month.split('-').map(Number);
  const monthEnd = `${month.slice(0, 7)}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;

  const statements: CutMonthStatement[] = [];
  for (const { card, ledger } of ledgersOf(cards, transactions, today, currency)) {
    const cut = cutOnOrBefore(monthEnd, card.statementDay);
    const s = ledger.statements.find((x) => x.cutDate === cut);
    if (s && s.total > 0) statements.push(withCard(card, s));
  }
  return toGroup(statements);
}

export type CurrentCuts = {
  /** Last closed statement of each card, plus older ones still unpaid. */
  closed: CutMonth;
  /** Some closed statement still has something to pay. */
  hasPending: boolean;
  /** Statement in progress of each card. */
  open: CutMonth;
};

/** Where each `currency` card stands today: closed statements and the ones in progress. */
export function currentCuts(
  cards: CycleCard[],
  transactions: CardTransaction[],
  today: string,
  currency: string,
): CurrentCuts {
  const closed: CutMonthStatement[] = [];
  const open: CutMonthStatement[] = [];
  for (const { card, ledger } of ledgersOf(cards, transactions, today, currency)) {
    for (const s of ledger.statements) {
      if (s.total === 0) continue;
      if (s.status === 'open') open.push(withCard(card, s));
      else if (s.status === 'closed' && (s.cutDate === ledger.lastCutDate || s.remaining > 0)) {
        closed.push(withCard(card, s));
      }
    }
  }
  return {
    closed: toGroup(closed),
    hasPending: closed.some((s) => s.remaining > 0),
    open: toGroup(open),
  };
}

/** The statement of a card that closes at `cut`, if the card had one. */
export function statementAt(ledger: CardLedger | null | undefined, cut: string) {
  return ledger?.statements.find((s) => s.cutDate === cut) ?? null;
}
