import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { addMonths, toISODate, today } from '@/lib/date';
import { supabase } from '@/lib/supabase';

import { accountKeys, useAccounts } from './api';
import {
  buildCardLedger,
  type CardCycle,
  type CardLedger,
  type CardTransaction,
  computeCardStatement,
  type CreditCardStatement,
  forecastCardStatements,
} from './credit-card';
import type { CardForecasts } from './payments-by-month';
import type { CycleCard } from './statements-by-cut';

/** MSI plans run up to 24 months, so older purchases can't be billed anymore. */
const HISTORY_MONTHS = 25;
/** PostgREST returns at most 1000 rows per request. */
const PAGE_SIZE = 1000;

/** Cycle of a card, tracked from the day it was added to the app. */
function cycleOf(card: {
  statement_day: number | null;
  payment_due_day: number | null;
  created_at: string;
}): CardCycle {
  return {
    statementDay: card.statement_day,
    paymentDueDay: card.payment_due_day,
    trackedSince: toISODate(new Date(card.created_at)),
  };
}

export type CardPayment = {
  accountId: string;
  name: string;
  institution: string | null;
  currency: string;
  amount: number;
  dueDate: string;
  daysUntilDue: number;
};

export type CardSummary = {
  accountId: string;
  name: string;
  institution: string | null;
  currency: string;
  statement: CreditCardStatement;
};

/**
 * Statement summaries of the active credit cards, keyed by account id. Cards
 * without día de corte / día límite de pago map to `null`. Uses one query for
 * the transactions of every card (charges on it or payments into it).
 */
export function useCreditCardStatements() {
  const accounts = useAccounts();
  const now = today();
  const since = addMonths(now, -HISTORY_MONTHS);

  const cards = useMemo(
    () => (accounts.data ?? []).filter((a) => a.type === 'credit_card'),
    [accounts.data],
  );
  const cardIds = useMemo(() => cards.map((c) => c.id).sort(), [cards]);

  const transactions = useQuery({
    queryKey: accountKeys.cardTransactions(cardIds, since),
    enabled: cardIds.length > 0,
    queryFn: async () => {
      const ids = cardIds.join(',');
      // Paged: a missing payment would throw off which statement each one settles.
      const rows: (CardTransaction & { id: string })[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
          .from('transactions')
          .select(
            'id, kind, account_id, to_account_id, amount, occurred_on, installment_months, category',
          )
          .or(`account_id.in.(${ids}),to_account_id.in.(${ids})`)
          .gte('occurred_on', since)
          .order('occurred_on', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        rows.push(...data);
        if (data.length < PAGE_SIZE) return rows;
      }
    },
  });

  const statements = useMemo(() => {
    const byAccount: Record<string, CreditCardStatement | null> = {};
    if (!transactions.data) return byAccount;
    for (const card of cards) {
      byAccount[card.id] = computeCardStatement(card.id, cycleOf(card), transactions.data, now);
    }
    return byAccount;
  }, [cards, transactions.data, now]);

  /** Every statement of each card with how it was paid, keyed by account id. */
  const ledgers = useMemo(() => {
    const byAccount: Record<string, CardLedger | null> = {};
    if (!transactions.data) return byAccount;
    for (const card of cards) {
      byAccount[card.id] = buildCardLedger(card.id, cycleOf(card), transactions.data, now);
    }
    return byAccount;
  }, [cards, transactions.data, now]);

  /** Pending card payments, soonest first (for the Home dashboard). */
  const upcomingPayments = useMemo<CardPayment[]>(
    () =>
      cards
        // One per unpaid statement, so each due date gets its own reminder.
        .flatMap((card) =>
          (statements[card.id]?.unpaidStatements ?? []).map((u) => ({
            accountId: card.id,
            name: card.name,
            institution: card.institution,
            currency: card.currency,
            amount: u.amount,
            dueDate: u.dueDate,
            daysUntilDue: u.daysUntilDue,
          })),
        )
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [cards, statements],
  );

  /** Every configured card with its statement, next payment first (for the Home dashboard). */
  const cardSummaries = useMemo<CardSummary[]>(() => {
    const nextDue = (s: CreditCardStatement) => (s.isPaid ? s.currentPeriod.dueDate : s.dueDate);
    return cards
      .flatMap((card) => {
        const statement = statements[card.id];
        if (!statement) return [];
        return [
          {
            accountId: card.id,
            name: card.name,
            institution: card.institution,
            currency: card.currency,
            statement,
          },
        ];
      })
      .sort((a, b) => nextDue(a.statement).localeCompare(nextDue(b.statement)));
  }, [cards, statements]);

  /** Upcoming statements of every configured card (closed, in progress and later MSI). */
  const forecasts = useMemo<CardForecasts[]>(() => {
    if (!transactions.data) return [];
    return cards.flatMap((card) => {
      if (!card.statement_day || !card.payment_due_day) return [];
      return [
        {
          accountId: card.id,
          name: card.name,
          currency: card.currency,
          forecasts: forecastCardStatements(card.id, cycleOf(card), transactions.data, now),
        },
      ];
    });
  }, [cards, transactions.data, now]);

  /** Cards with a configured cycle (for statements of any month). */
  const cycleCards = useMemo<CycleCard[]>(
    () =>
      cards.flatMap((card) =>
        card.statement_day && card.payment_due_day
          ? [
              {
                accountId: card.id,
                name: card.name,
                currency: card.currency,
                statementDay: card.statement_day,
                paymentDueDay: card.payment_due_day,
                trackedSince: cycleOf(card).trackedSince ?? null,
              },
            ]
          : [],
      ),
    [cards],
  );

  return {
    statements,
    forecasts,
    ledgers,
    cycleCards,
    cardTransactions: transactions.data,
    upcomingPayments,
    cardSummaries,
    isPending: accounts.isPending || (cardIds.length > 0 && transactions.isPending),
    error: accounts.error ?? transactions.error,
    // `refetch` ignores `enabled`, and an empty `in.()` filter is invalid.
    refetch: () => (cardIds.length > 0 ? transactions.refetch() : undefined),
  };
}
