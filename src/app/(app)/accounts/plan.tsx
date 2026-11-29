import { router } from 'expo-router';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { Screen } from '@/components/screen';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { MsiReleases } from '@/features/plan/components/msi-releases';
import { PlanHero } from '@/features/plan/components/plan-hero';
import { PlanMonths } from '@/features/plan/components/plan-months';
import { PlanPhases } from '@/features/plan/components/plan-phases';
import { useFinancialPlan } from '@/features/plan/use-financial-plan';
import { useThemeColors } from '@/theme/colors';

function Prompt({
  label,
  href,
}: {
  label: string;
  href: '/profile/income' | '/transactions/budgets';
}) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push(href)}
      className="flex-row items-center gap-3 rounded-card border border-line bg-card px-4 py-3.5 active:opacity-80"
    >
      <Text className="flex-1 text-sm font-medium text-ink">{label}</Text>
      <Icon ios="chevron.right" android="chevron_right" color={colors['ink-muted']} size={18} />
    </Pressable>
  );
}

export default function PlanScreen() {
  const colors = useThemeColors();
  const { plan, hasIncome, incomeKnown, hasBudgets, isPending, isRefetching, error, refetch } =
    useFinancialPlan();

  return (
    <Screen className="pt-4">
      <ScrollView
        contentContainerClassName="gap-7 pb-10"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
      >
        <View className="flex-row items-center gap-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Volver"
            hitSlop={4}
            onPress={() => router.back()}
            className="h-11 w-11 items-center justify-center rounded-full border border-line bg-card active:opacity-70"
            style={{ borderRadius: 22 }}
          >
            <Icon ios="chevron.left" android="chevron_left" color={colors.ink} />
          </Pressable>
          <Text className="font-display text-3xl font-bold text-ink">Tu plan</Text>
        </View>

        {isPending ? (
          <ActivityIndicator className="mt-8" />
        ) : error ? (
          <Text className="mt-8 text-center text-expense">{error.message}</Text>
        ) : (
          <>
            {incomeKnown && !hasIncome ? (
              <Prompt label="Agrega tu ingreso para armar tu plan" href="/profile/income" />
            ) : null}
            {!hasBudgets ? (
              <Prompt
                label="Agrega presupuestos para saber cuánto gastas al mes"
                href="/transactions/budgets"
              />
            ) : null}

            <PlanHero plan={plan} />
            <PlanPhases phases={plan.phases} />
            <MsiReleases releases={plan.releases} />
            <PlanMonths months={plan.months} phases={plan.phases} />

            <Text className="px-1 text-xs text-ink-muted">
              Es una estimación: cuenta solo tu ingreso fijo, toma tus presupuestos como tu gasto
              del mes (con tus MSI incluidas) y no suma intereses. Lo que sobra va primero a tu
              deuda con intereses, luego a tu fondo de emergencia y después a tus metas.
            </Text>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
