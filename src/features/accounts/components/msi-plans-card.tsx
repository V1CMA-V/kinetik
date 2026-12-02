import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Text } from '@/components/ui/text';
import type { CardTransaction } from '@/features/accounts/credit-card';
import type { MsiPlan } from '@/features/accounts/msi-plans';
import { useTransactionsByIds } from '@/features/transactions/api';
import { useFormatMoney } from '@/hooks/use-format-money';
import { formatMonth, formatShortDate } from '@/lib/date';

type Props = {
  plans: MsiPlan<CardTransaction & { id: string }>[];
  currency: string;
};

/** Credit card: active "meses sin intereses" purchases, how many installments are billed and left. */
export function MsiPlansCard({ plans, currency }: Props) {
  const formatAmount = useFormatMoney();
  const details = useTransactionsByIds(plans.map((p) => p.transaction.id));

  if (!plans.length) return null;
  const remaining = plans.reduce((sum, p) => sum + p.remainingAmount, 0);
  const nextBill = plans.reduce((sum, p) => sum + p.monthly, 0);

  return (
    <View className="gap-3 rounded-card border border-line bg-card p-4">
      <View className="flex-row items-start gap-3">
        <View className="flex-1 gap-0.5">
          <Text className="text-base font-semibold text-ink">Compras a meses</Text>
          <Text className="text-sm text-ink-muted">
            {plans.length} {plans.length === 1 ? 'plan activo' : 'planes activos'}, unos{' '}
            {formatAmount(nextBill, currency)} al mes
          </Text>
        </View>
        <View className="items-end">
          <Text className="font-display text-xl font-bold tabular-nums text-ink">
            {formatAmount(remaining, currency)}
          </Text>
          <Text className="text-xs text-ink-muted">por pagar</Text>
        </View>
      </View>

      <View className="border-t border-line">
        {plans.map((p, i) => {
          const t = details.data?.get(p.transaction.id);
          const title = t?.description || t?.category || 'Compra a meses';
          return (
            <Pressable
              key={p.transaction.id}
              accessibilityRole="button"
              onPress={() =>
                router.push({ pathname: '/transactions/[id]', params: { id: p.transaction.id } })
              }
              className={`gap-2 py-3 active:opacity-70 ${i < plans.length - 1 ? 'border-b border-line' : ''}`}
            >
              <View className="flex-row items-baseline justify-between gap-3">
                <Text numberOfLines={1} className="flex-1 text-sm font-semibold text-ink">
                  {title}
                </Text>
                <Text className="text-sm font-semibold tabular-nums text-ink">
                  {formatAmount(p.monthly, currency)}/mes
                </Text>
              </View>
              <View className="h-2 overflow-hidden rounded-full bg-sunken">
                <View
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${(p.billed / p.months) * 100}%` }}
                />
              </View>
              <View className="flex-row justify-between gap-3">
                <Text className="text-xs tabular-nums text-ink-muted">
                  Llevas {p.billed} de {p.months}, {p.left === 1 ? 'falta 1' : `faltan ${p.left}`}
                </Text>
                <Text className="text-xs tabular-nums text-ink-muted">
                  Quedan {formatAmount(p.remainingAmount, currency)}
                </Text>
              </View>
              <Text className="text-xs text-ink-muted">
                Comprado el {formatShortDate(p.transaction.occurred_on)} por{' '}
                {formatAmount(p.transaction.amount, currency)}. Siguiente mensualidad en el corte
                del {formatShortDate(p.nextCut)}, termina en {formatMonth(p.lastCut).toLowerCase()}.
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
