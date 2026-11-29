import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { groupedRowClass } from '@/components/ui/grouped';
import { Text } from '@/components/ui/text';
import { formatTargetMonth } from '@/features/goals/format';
import { useFormatMoney } from '@/hooks/use-format-money';

import { phaseShortName } from '../format';
import type { PlanMonth, PlanPhase } from '../plan';

/** Months shown before "Ver más". */
const COLLAPSED = 12;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Income, MSI and budgets of each month, and where what's left goes. */
export function PlanMonths({ months, phases }: { months: PlanMonth[]; phases: PlanPhase[] }) {
  const formatAmount = useFormatMoney();
  const [expanded, setExpanded] = useState(false);
  const names = new Map(phases.map((p) => [p.id, phaseShortName(p)]));
  const shown = expanded ? months : months.slice(0, COLLAPSED);

  return (
    <View className="gap-3">
      <Text className="text-lg font-bold text-ink">Mes por mes</Text>
      <View>
        {shown.map((m, i) => {
          const label = m.partial
            ? `Resto de ${formatTargetMonth(m.month)}`
            : capitalize(formatTargetMonth(m.month));
          const positive = m.surplus >= 0;
          const destinations = [
            ...m.allocations.map((a) => `${names.get(a.phaseId)} ${formatAmount(a.amount)}`),
            ...(m.free > 0 ? [`Libre ${formatAmount(m.free)}`] : []),
          ];
          return (
            <View key={m.month} className={`gap-1 px-4 py-3.5 ${groupedRowClass(i, shown.length)}`}>
              <View className="flex-row items-baseline justify-between gap-3">
                <Text className="text-base font-semibold text-ink">{label}</Text>
                <Text
                  className={`text-base font-bold tabular-nums ${positive ? 'text-income' : 'text-expense'}`}
                >
                  {positive ? '+' : '−'}
                  {formatAmount(Math.abs(m.surplus))}
                </Text>
              </View>
              <Text className="text-xs tabular-nums text-ink-muted">
                Ingreso {formatAmount(m.income)} · MSI {formatAmount(m.msi)} · Gastos{' '}
                {formatAmount(m.budgets)}
              </Text>
              {positive ? (
                destinations.length ? (
                  <Text className="text-xs font-medium tabular-nums text-ink">
                    {destinations.join(' · ')}
                  </Text>
                ) : null
              ) : (
                <Text className="text-xs font-medium tabular-nums text-expense">
                  Se suma a tu deuda: {formatAmount(-m.surplus)}
                </Text>
              )}
            </View>
          );
        })}
      </View>
      {months.length > COLLAPSED ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => setExpanded((e) => !e)}
          className="self-center active:opacity-70"
        >
          <Text className="text-sm font-semibold text-accent-ink">
            {expanded ? 'Ver menos' : `Ver los ${months.length} meses`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
