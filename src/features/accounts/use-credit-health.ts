import { useMemo } from 'react';

import { today } from '@/lib/date';

import { useAccounts } from './api';
import { DEFAULT_CURRENCY } from './constants';
import { computeCreditHealth } from './credit-health';
import { useCreditCardStatements } from './statements';

/** Utilization and on-time payment history of the active credit cards. */
export function useCreditHealth() {
  const accounts = useAccounts();
  const { ledgers, isPending, error } = useCreditCardStatements();
  const now = today();

  const health = useMemo(
    () =>
      computeCreditHealth({
        cards: accounts.data ?? [],
        ledgers,
        currency: DEFAULT_CURRENCY,
        today: now,
      }),
    [accounts.data, ledgers, now],
  );

  return { health, isPending, error };
}
