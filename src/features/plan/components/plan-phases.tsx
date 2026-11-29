import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { groupedRowClass } from '@/components/ui/grouped';
import { Text } from '@/components/ui/text';
import { formatTargetMonth } from '@/features/goals/format';
import { useFormatMoney } from '@/hooks/use-format-money';

import { onTimeForTarget, phaseOutcome } from '../format';
import type { PlanPhase } from '../plan';

function PhaseDetail({ phase }: { phase: PlanPhase }) {
  const onTime = onTimeForTarget(phase);
  if (phase.suggested && !phase.doneAlready) {
    return (
      <Text className="text-xs text-ink-muted">
        Sugerido: un mes de tus presupuestos. Crea una meta con “emergencia” en el nombre para
        cambiarlo.
      </Text>
    );
  }
  if (onTime === null || !phase.targetDate) return null;
  const target = formatTargetMonth(phase.targetDate);
  return (
    <Text className={`text-xs font-medium ${onTime ? 'text-income' : 'text-warning'}`}>
      {onTime ? `A tiempo para tu fecha (${target})` : `Después de tu fecha (${target})`}
    </Text>
  );
}

/** Debt → emergency fund → goals, each with when it's done. */
export function PlanPhases({ phases }: { phases: PlanPhase[] }) {
  const formatAmount = useFormatMoney();

  return (
    <View className="gap-3">
      <Text className="text-lg font-bold text-ink">Fases</Text>
      <View>
        {phases.map((phase, i) => {
          const done = phase.doneAlready;
          const content = (
            <>
              <View
                className={`h-7 w-7 items-center justify-center rounded-full ${done ? 'bg-income' : 'bg-sunken'}`}
              >
                <Text className={`text-xs font-bold ${done ? 'text-surface' : 'text-ink'}`}>
                  {done ? '✓' : i + 1}
                </Text>
              </View>
              <View className="flex-1 gap-0.5">
                <Text numberOfLines={1} className="text-base font-semibold text-ink">
                  {phase.name}
                </Text>
                <Text
                  className={`text-xs font-medium ${done ? 'text-income' : phase.doneMonth ? 'text-ink-muted' : 'text-warning'}`}
                >
                  {phaseOutcome(phase)}
                </Text>
                <PhaseDetail phase={phase} />
              </View>
              <Text className="text-base font-bold tabular-nums text-ink">
                {formatAmount(phase.target)}
              </Text>
            </>
          );
          const className = `flex-row items-center gap-3 px-4 py-3.5 ${groupedRowClass(i, phases.length)}`;
          const goalPath = phase.kind === 'goal' ? phase.id : null;
          return goalPath ? (
            <Pressable
              key={phase.id}
              accessibilityRole="button"
              onPress={() =>
                router.push({ pathname: '/accounts/goals/[id]', params: { id: goalPath } })
              }
              className={`${className} active:opacity-80`}
            >
              {content}
            </Pressable>
          ) : (
            <View key={phase.id} className={className}>
              {content}
            </View>
          );
        })}
      </View>
    </View>
  );
}
