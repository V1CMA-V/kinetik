import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { groupedRowClass } from '@/components/ui/grouped';
import { Text } from '@/components/ui/text';
import {
  type CreditHealth,
  type OnTimeHistory,
  TARGET_UTILIZATION,
  type UtilizationStatus,
} from '@/features/accounts/credit-health';
import { useFormatMoney } from '@/hooks/use-format-money';

import { HomeCard, HomeSection } from './home-section';

const STATUS_LABEL: Record<UtilizationStatus, string> = {
  excellent: 'Excelente',
  good: 'Saludable',
  high: 'Alto',
  critical: 'Muy alto',
};

const STATUS_TEXT: Record<UtilizationStatus, string> = {
  excellent: 'text-income',
  good: 'text-income',
  high: 'text-warning',
  critical: 'text-expense',
};

const STATUS_BAR: Record<UtilizationStatus, string> = {
  excellent: 'bg-income',
  good: 'bg-income',
  high: 'bg-warning',
  critical: 'bg-expense',
};

/** Whole percent; under 1% but above 0 reads as "<1%". */
function formatPercent(ratio: number) {
  if (ratio > 0 && ratio < 0.01) return '<1%';
  return `${Math.round(ratio * 100)}%`;
}

function historyLabel({ onTime, missed, streak }: OnTimeHistory) {
  if (onTime + missed === 0) return 'Aún no hay cortes cerrados para medir';
  if (streak === 1) return 'Tu último corte se pagó completo y a tiempo';
  if (streak > 1) return `${streak} cortes seguidos pagados completos y a tiempo`;
  return 'Tu último corte no se pagó completo a tiempo';
}

function UtilizationBar({ ratio, status }: { ratio: number; status: UtilizationStatus }) {
  return (
    <View
      className="h-2.5 justify-center"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Uso de tu crédito"
      accessibilityValue={{ min: 0, max: 100, now: Math.min(100, Math.round(ratio * 100)) }}
    >
      <View className="h-2 overflow-hidden rounded-full bg-sunken">
        <View
          className={`h-full rounded-full ${STATUS_BAR[status]}`}
          style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }}
        />
      </View>
      {/* Marker at the 30% goal. */}
      <View
        className="absolute h-full w-0.5 rounded-full bg-ink"
        style={{ left: `${TARGET_UTILIZATION * 100}%` }}
      />
    </View>
  );
}

/** How much of their credit the user is using and whether they pay their statements on time. */
export function CreditHealthSection({ health }: { health: CreditHealth }) {
  const formatAmount = useFormatMoney();
  if (!health.creditCards) return null;

  const { total, cards, history, cardsWithoutLimit, cardsWithoutLimitIds } = health;
  const target = formatPercent(TARGET_UTILIZATION);

  return (
    <HomeSection title="Salud crediticia">
      <HomeCard className="gap-3">
        {total ? (
          <>
            <View
              className="flex-row items-baseline justify-between gap-3"
              accessible
              accessibilityLabel={`Usas ${formatPercent(total.utilization)} de tu crédito, ${STATUS_LABEL[total.status]}`}
            >
              <View className="flex-1 gap-0.5">
                <Text className="text-xs text-ink-muted">Uso de tu crédito</Text>
                <Text className="font-display text-2xl font-bold tabular-nums text-ink">
                  {formatPercent(total.utilization)}
                </Text>
              </View>
              <Text className={`text-base font-semibold ${STATUS_TEXT[total.status]}`}>
                {STATUS_LABEL[total.status]}
              </Text>
            </View>
            <UtilizationBar ratio={total.utilization} status={total.status} />
            <Text className="text-xs tabular-nums text-ink-muted">
              {formatAmount(total.debt)} de {formatAmount(total.limit)}
            </Text>
            <Text className="text-sm text-ink">
              {total.toTarget > 0
                ? `Paga ${formatAmount(total.toTarget)} para bajar del ${target} de uso`
                : `Vas bien: mantén tu uso abajo del ${target}`}
            </Text>
          </>
        ) : cardsWithoutLimit > 0 ? (
          <Text className="text-sm text-ink">
            Agrega el límite de crédito de tus tarjetas para medir cuánto usas.
          </Text>
        ) : null}
        <Text
          className={`text-xs font-medium ${
            history.onTime + history.missed === 0
              ? 'text-ink-muted'
              : history.streak > 0
                ? 'text-income'
                : 'text-warning'
          }`}
        >
          {historyLabel(history)}
        </Text>
      </HomeCard>

      {cards.length ? (
        <View>
          {cards.map((c, i) => (
            <Pressable
              key={c.accountId}
              accessibilityRole="button"
              accessibilityLabel={`${c.name}, ${formatAmount(c.debt, c.currency)} de ${formatAmount(c.limit, c.currency)}, uso ${formatPercent(c.utilization)}, ${STATUS_LABEL[c.status]}`}
              onPress={() =>
                router.push({ pathname: '/accounts/[id]', params: { id: c.accountId } })
              }
              className={`flex-row items-center gap-3 px-4 py-3.5 active:opacity-80 ${groupedRowClass(i, cards.length)}`}
            >
              <View className="flex-1 gap-0.5">
                <Text numberOfLines={1} className="text-base font-semibold text-ink">
                  {c.name}
                </Text>
                <Text numberOfLines={1} className="text-xs tabular-nums text-ink-muted">
                  {formatAmount(c.debt, c.currency)} de {formatAmount(c.limit, c.currency)}
                </Text>
              </View>
              <Text className={`text-base font-bold tabular-nums ${STATUS_TEXT[c.status]}`}>
                {formatPercent(c.utilization)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {cardsWithoutLimit > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            cardsWithoutLimitIds.length === 1
              ? router.push({
                  pathname: '/accounts/[id]/edit',
                  params: { id: cardsWithoutLimitIds[0] },
                })
              : router.push('/accounts')
          }
        >
          <Text className="text-xs text-ink-muted">
            {cardsWithoutLimit === 1
              ? '1 tarjeta no tiene límite de crédito. '
              : `${cardsWithoutLimit} tarjetas no tienen límite de crédito. `}
            <Text className="text-xs font-semibold text-accent-ink">Agregar</Text>
          </Text>
        </Pressable>
      ) : null}
    </HomeSection>
  );
}
