import { View } from 'react-native';

import { groupedRowClass } from '@/components/ui/grouped';
import { Text } from '@/components/ui/text';
import { formatTargetMonth } from '@/features/goals/format';
import { useFormatMoney } from '@/hooks/use-format-money';
import { addMonths } from '@/lib/date';

import type { MsiRelease } from '../plan';

/** When each card's MSI end and how much each month frees up. */
export function MsiReleases({ releases }: { releases: MsiRelease[] }) {
  const formatAmount = useFormatMoney();
  if (!releases.length) return null;

  return (
    <View className="gap-3">
      <Text className="text-lg font-bold text-ink">Meses sin intereses que terminan</Text>
      <View>
        {releases.map((r, i) => (
          <View
            key={`${r.accountId}:${r.month}`}
            className={`flex-row items-center gap-3 px-4 py-3.5 ${groupedRowClass(i, releases.length)}`}
          >
            <View className="flex-1 gap-0.5">
              <Text numberOfLines={1} className="text-base font-semibold text-ink">
                {r.name}
              </Text>
              <Text className="text-xs text-ink-muted">
                Última mensualidad en {formatTargetMonth(addMonths(r.month, -1))}
                {r.plans > 1 ? ` · ${r.plans} compras` : ''}
              </Text>
            </View>
            <View className="items-end gap-0.5">
              <Text className="text-base font-bold tabular-nums text-income">
                +{formatAmount(r.monthly)}
              </Text>
              <Text className="text-xs text-ink-muted">al mes</Text>
            </View>
          </View>
        ))}
      </View>
      <Text className="px-1 text-xs text-ink-muted">
        Tus presupuestos ya incluyen las MSI de su categoría. Cuando terminen, baja ese presupuesto
        para que lo que se libera vaya a tu plan y no a compras nuevas.
      </Text>
    </View>
  );
}
