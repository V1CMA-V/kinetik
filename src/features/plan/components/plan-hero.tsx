import { View } from 'react-native';

import { Text } from '@/components/ui/text';
import { useFormatMoney } from '@/hooks/use-format-money';

import { phaseOutcome } from '../format';
import type { FinancialPlan } from '../plan';

/** The phase you're in today, what's left of it and when it's done. */
export function PlanHero({ plan }: { plan: FinancialPlan }) {
  const formatAmount = useFormatMoney();
  const { currentPhase: phase, phases, monthlySurplus, monthlyIncome } = plan;
  const step = phase ? phases.indexOf(phase) + 1 : null;
  const left = phase ? Math.max(0, phase.target - phase.startingAmount) : 0;
  const saving = monthlySurplus >= 0;

  return (
    <View className="gap-5 rounded-card bg-ink p-5">
      <View className="gap-1">
        <Text className="text-sm font-medium text-surface/70">
          {phase ? `Fase ${step} de ${phases.length} · ${phase.name}` : 'Tu plan'}
        </Text>
        {phase ? (
          <>
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              className="font-display text-4xl font-bold tabular-nums text-surface"
            >
              {formatAmount(left)}
            </Text>
            <Text className="text-sm font-semibold text-accent">{phaseOutcome(phase)}</Text>
          </>
        ) : (
          <Text className="font-display text-2xl font-bold text-surface">
            Todas tus fases están cubiertas
          </Text>
        )}
      </View>

      <View className="flex-row justify-between gap-3 border-t border-surface/15 pt-3">
        <View className="gap-0.5">
          <Text className="text-xs font-medium text-surface/70">Ingreso al mes</Text>
          <Text className="text-base font-semibold tabular-nums text-surface">
            {formatAmount(monthlyIncome)}
          </Text>
        </View>
        <View className="items-end gap-0.5">
          <Text className="text-xs font-medium text-surface/70">
            {saving ? 'Te sobra al mes' : 'Te falta al mes'}
          </Text>
          <Text
            className={`text-base font-bold tabular-nums ${saving ? 'text-surface' : 'text-accent'}`}
          >
            {formatAmount(Math.abs(monthlySurplus))}
          </Text>
        </View>
      </View>
    </View>
  );
}
