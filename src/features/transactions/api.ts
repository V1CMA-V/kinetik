import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { accountKeys } from '@/features/accounts/api';
import { monthRange } from '@/lib/date';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import { supabase } from '@/lib/supabase';
import type { TablesInsert, TablesUpdate } from '@/types/database';

const TRANSACTION_SELECT = `
  *,
  account:accounts!transactions_account_id_fkey (id, name, institution, type, statement_day, household_id),
  to_account:accounts!transactions_to_account_id_fkey (id, name, institution, type, household_id)
`;

export const transactionKeys = {
  all: ['transactions'] as const,
  month: (month: string) => [...transactionKeys.all, 'month', month] as const,
  history: () => [...transactionKeys.all, 'history'] as const,
  detail: (id: string) => [...transactionKeys.all, 'detail', id] as const,
  byIds: (ids: string[]) => [...transactionKeys.all, 'ids', ...ids] as const,
  account: (accountId: string, start: string, end: string) =>
    [...transactionKeys.all, 'account', accountId, start, end] as const,
};

/** Transactions of the month that contains `month` (any `YYYY-MM-DD` in it). */
export function useMonthTransactions(month: string) {
  const { start, end } = monthRange(month);

  return useQuery({
    queryKey: transactionKeys.month(start),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('transactions')
        .select(TRANSACTION_SELECT)
        .gte('occurred_on', start)
        .lte('occurred_on', end)
        .order('occurred_on', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

export type Transaction = NonNullable<ReturnType<typeof useMonthTransactions>['data']>[number];

/** Every transaction you can see, newest first (for search across months and export). */
export function fetchAllTransactions() {
  return fetchAllPages((from, to) =>
    supabase
      .from('transactions')
      .select(TRANSACTION_SELECT)
      .order('occurred_on', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to),
  );
}

/** Whole history; only fetched while `enabled` (e.g. searching in "Todo el historial"). */
export function useAllTransactions(enabled: boolean) {
  return useQuery({
    queryKey: transactionKeys.history(),
    queryFn: fetchAllTransactions,
    enabled,
  });
}

/**
 * Transactions of one account between `start` and `end` (inclusive, `YYYY-MM-DD`):
 * the ones made from it and the transfers into it.
 */
export function useAccountTransactions(accountId: string, start: string, end: string) {
  return useQuery({
    queryKey: transactionKeys.account(accountId, start, end),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('transactions')
        .select(TRANSACTION_SELECT)
        .or(`account_id.eq.${accountId},to_account_id.eq.${accountId}`)
        .gte('occurred_on', start)
        .lte('occurred_on', end)
        .order('occurred_on', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

/** Transactions by id, keyed by id (ids of a card statement, for example). */
export function useTransactionsByIds(ids: string[]) {
  const sorted = [...ids].sort();
  return useQuery({
    queryKey: transactionKeys.byIds(sorted),
    enabled: sorted.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('transactions')
        .select(TRANSACTION_SELECT)
        .in('id', sorted);
      if (error) throw error;
      return new Map(data.map((t) => [t.id, t]));
    },
  });
}

/** A single transaction; `null` if it doesn't exist (e.g. right after deleting it). */
export function useTransaction(id: string) {
  return useQuery({
    queryKey: transactionKeys.detail(id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('transactions')
        .select(TRANSACTION_SELECT)
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

function useInvalidateMoney() {
  const queryClient = useQueryClient();
  // Balances change through a DB trigger, so accounts must be refetched too.
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: transactionKeys.all }),
      queryClient.invalidateQueries({ queryKey: accountKeys.all }),
    ]);
}

export function useCreateTransaction() {
  const invalidate = useInvalidateMoney();

  return useMutation({
    mutationFn: async (transaction: TablesInsert<'transactions'>) => {
      const { error } = await supabase.from('transactions').insert(transaction);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

/** The DB trigger reverts the old row's effect on balances and applies the new one. */
export function useUpdateTransaction() {
  const invalidate = useInvalidateMoney();

  return useMutation({
    mutationFn: async ({ id, values }: { id: string; values: TablesUpdate<'transactions'> }) => {
      const { error } = await supabase.from('transactions').update(values).eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useDeleteTransaction() {
  const invalidate = useInvalidateMoney();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('transactions').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}
