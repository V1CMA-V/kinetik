import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { phaseOutcome } from '@/features/plan/format';
import type { FinancialPlan } from '@/features/plan/plan';
import { useFormatMoney } from '@/hooks/use-format-money';

import { HomeSection } from './home-section';

/** Home teaser of the plan: the phase you're in and when it's done. */
export function PlanSummary({ plan }: { plan: FinancialPlan }) {
  const formatAmount = useFormatMoney();
  const { currentPhase: phase, phases, monthlySurplus } = plan;
  const open = () => router.push('/accounts/plan');
  const saving = monthlySurplus >= 0;

  return (
    <HomeSection title="Tu plan" action={{ label: 'Ver plan', onPress: open }}>
      <Pressable
        accessibilityRole="button"
        onPress={open}
        className="gap-1 rounded-card border border-line bg-card p-4 active:opacity-80"
      >
        <Text className="text-xs font-medium text-ink-muted">
          {phase ? `Fase ${phases.indexOf(phase) + 1} de ${phases.length}` : 'Todo cubierto'}
        </Text>
        <Text className="text-base font-semibold text-ink">
          {phase ? phase.name : 'Todas tus fases están cubiertas'}
        </Text>
        {phase ? <Text className="text-sm text-accent-ink">{phaseOutcome(phase)}</Text> : null}
        <View className="flex-row justify-between gap-3 pt-1">
          <Text className="text-xs text-ink-muted">
            {saving ? 'Te sobra al mes' : 'Gastas más de lo que ganas'}
          </Text>
          <Text
            className={`text-xs font-semibold tabular-nums ${saving ? 'text-income' : 'text-expense'}`}
          >
            {formatAmount(Math.abs(monthlySurplus))}
          </Text>
        </View>
      </Pressable>
    </HomeSection>
  );
}
