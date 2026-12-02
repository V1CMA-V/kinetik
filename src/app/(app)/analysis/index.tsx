import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { Screen } from '@/components/screen';
import { MonthSwitcher } from '@/components/ui/month-switcher';
import { DEFAULT_CURRENCY } from '@/features/accounts/constants';
import { groupPaymentsByMonth } from '@/features/accounts/payments-by-month';
import { useCreditCardStatements } from '@/features/accounts/statements';
import { currentCuts, groupStatementsByCutMonth } from '@/features/accounts/statements-by-cut';
import { Chip } from '@/components/ui/chip';
import {
  CardStatementsByCut,
  CurrentCardCuts,
} from '@/features/analysis/components/card-statements-by-cut';
import { useOwnMonthIncome } from '@/features/analysis/api';
import { CardPaymentsByMonth } from '@/features/analysis/components/card-payments-by-month';
import { CashflowCard } from '@/features/analysis/components/cashflow-card';
import { CategoryBreakdown } from '@/features/analysis/components/category-breakdown';
import {
  IncomeInsightsCard,
  IncomePrompt,
} from '@/features/analysis/components/income-insights-card';
import { MonthProjectionCard } from '@/features/analysis/components/month-projection';
import { NetWorthCard } from '@/features/analysis/components/net-worth-card';
import { computeIncomeInsights } from '@/features/analysis/income-insights';
import { computeProjection } from '@/features/analysis/projection';
import { useNetWorthHistory } from '@/features/analysis/use-net-worth-history';
import { useSpendingHistory } from '@/features/analysis/use-spending-history';
import { useBudgetProgress } from '@/features/budgets/api';
import { ScopeFilter, useScope } from '@/features/household/components/scope-filter';
import { useIncomeProfile } from '@/features/income/api';
import { useFormatMoney } from '@/hooks/use-format-money';
import { formatMonth, monthRange, today } from '@/lib/date';

export default function AnalysisScreen() {
  const formatAmount = useFormatMoney();
  const [month, setMonth] = useState(() => monthRange(today()).start);
  const scope = useScope();
  const history = useSpendingHistory(month, scope);
  const budgets = useBudgetProgress(month);
  const incomeProfile = useIncomeProfile();
  const ownIncome = useOwnMonthIncome(month);
  const cardStatements = useCreditCardStatements();
  const netWorth = useNetWorthHistory(month, scope);

  const selected = history.months[history.months.length - 1];
  const previous = history.months[history.months.length - 2];
  const current = selected.spending;
  const previousName = formatMonth(previous.month).split(' ')[0].toLowerCase();
  const monthName = formatMonth(month).split(' ')[0].toLowerCase();
  const isCurrentMonth = month === monthRange(today()).start;

  const comparison = useMemo(() => {
    const prev = previous.spending;
    if (!current || !prev || prev.total === 0) return null;
    const delta = current.total - prev.total;
    const ratio = delta / prev.total;

    // Category with the biggest increase vs. the previous month.
    const prevByCategory = new Map(prev.byCategory.map((c) => [c.category, c.amount]));
    let topRise: { category: string; amount: number } | null = null;
    for (const c of current.byCategory) {
      const rise = c.amount - (prevByCategory.get(c.category) ?? 0);
      if (rise > 0 && (!topRise || rise > topRise.amount)) {
        topRise = { category: c.category, amount: rise };
      }
    }
    return { delta, ratio, topRise };
  }, [current, previous.spending]);

  const projection = useMemo(
    () =>
      isCurrentMonth && current
        ? computeProjection(
            current.byDay,
            Number(today().slice(8, 10)),
            previous.spending?.byDay ?? null,
          )
        : null,
    [isCurrentMonth, current, previous.spending],
  );

  // Income is personal: it's compared against "Todo" or "Personal" spending, never
  // against the household-only view ("Compartido"), where the spending isn't just
  // yours and your own pay would make the share misleading. "Todo" includes what you
  // see of shared spending, like budgets do. Registered income is always what *you*
  // registered (any account), never a partner's.
  const incomeInsights = useMemo(() => {
    const profile = incomeProfile.data;
    if (!profile || !current || scope === 'shared' || ownIncome.data === undefined) return null;
    const { start, end } = monthRange(month);
    const insights = computeIncomeInsights({
      start,
      end,
      today: today(),
      schedule: profile,
      variableMonthly: profile.variable_monthly,
      spentToDate: projection ? projection.spentToDate : current.total,
      projectedSpending: projection?.projected ?? null,
      registeredIncome: ownIncome.data,
    });
    return insights.period === 'future' ? null : insights;
  }, [incomeProfile.data, current, scope, ownIncome.data, month, projection]);
  // Card payments due from the selected month on (only looking forward from now).
  const paymentMonths = useMemo(
    () =>
      isCurrentMonth
        ? groupPaymentsByMonth(cardStatements.forecasts, DEFAULT_CURRENCY).filter(
            (m) => m.month >= month,
          )
        : [],
    [isCurrentMonth, cardStatements.forecasts, month],
  );
  // Card statements by cut: where each card stands today in the current month,
  // the statements whose cut falls in the selected month otherwise.
  const [cardView, setCardView] = useState<'cut' | 'payment'>('cut');
  const { cycleCards, cardTransactions } = cardStatements;
  const now = today();
  const cuts = useMemo(() => {
    if (!cardTransactions) return null;
    const byMonth = groupStatementsByCutMonth(
      cycleCards,
      cardTransactions,
      month,
      now,
      DEFAULT_CURRENCY,
    );
    return isCurrentMonth
      ? ({
          kind: 'current',
          cuts: currentCuts(cycleCards, cardTransactions, now, DEFAULT_CURRENCY),
          month: byMonth,
        } as const)
      : ({ kind: 'month', month: byMonth } as const);
  }, [isCurrentMonth, cycleCards, cardTransactions, month, now]);

  const showIncomePrompt = scope !== 'shared' && incomeProfile.data === null;

  // Budgets cover all your spending, so they only compare against the "Todo" view.
  const budgetsByCategory = useMemo(
    () =>
      new Map(
        (scope === 'all' ? (budgets.data?.categories ?? []) : []).map((c) => [c.category, c]),
      ),
    [budgets.data, scope],
  );

  return (
    <Screen className="pt-6">
      <ScrollView
        contentContainerClassName="gap-6 pb-10"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={history.isRefetching}
            onRefresh={() => {
              history.refetch();
              budgets.refetch();
              incomeProfile.refetch();
              ownIncome.refetch();
              cardStatements.refetch();
              netWorth.refetch();
            }}
          />
        }
      >
        <View className="gap-4">
          <Text className="font-display text-3xl font-bold text-ink">Análisis</Text>
          <MonthSwitcher month={month} onChange={setMonth} />
          <ScopeFilter />
        </View>

        {history.isPending ? (
          <ActivityIndicator className="mt-8" />
        ) : history.error ? (
          <Text className="mt-8 text-center text-expense">{history.error.message}</Text>
        ) : (
          <>
            <CashflowCard
              monthName={monthName}
              income={selected.income ?? 0}
              expense={current?.total ?? 0}
              comparison={comparison ? { ...comparison, previousName } : null}
              history={history.months.map((m) => ({
                month: m.month,
                income: m.income,
                expense: m.spending?.total,
              }))}
              selected={month}
              onSelect={setMonth}
            />

            <View className="gap-3">
              <Text className="text-lg font-bold text-ink">Patrimonio</Text>
              {netWorth.data ? (
                <NetWorthCard months={netWorth.data} selected={month} onSelect={setMonth} />
              ) : netWorth.error ? (
                <Text className="text-sm text-expense">{netWorth.error.message}</Text>
              ) : (
                <ActivityIndicator />
              )}
            </View>

            {projection && projection.spentToDate + projection.scheduled > 0 ? (
              <View className="gap-3">
                <Text className="text-lg font-bold text-ink">Proyección del mes</Text>
                <MonthProjectionCard projection={projection} previousName={previousName} />
              </View>
            ) : null}

            {incomeInsights ? (
              <View className="gap-3">
                <Text className="text-lg font-bold text-ink">Frente a tu ingreso</Text>
                <IncomeInsightsCard
                  insights={incomeInsights}
                  monthName={monthName}
                  personalOnly={scope === 'personal'}
                />
              </View>
            ) : showIncomePrompt ? (
              <IncomePrompt />
            ) : null}

            {cardStatements.cycleCards.length ? (
              <View className="gap-3">
                <Text className="text-lg font-bold text-ink">Tarjetas</Text>
                {paymentMonths.length ? (
                  <View accessibilityRole="radiogroup" className="flex-row gap-2">
                    <Chip
                      label="Por corte"
                      selected={cardView === 'cut'}
                      onPress={() => setCardView('cut')}
                    />
                    <Chip
                      label="Por pago"
                      selected={cardView === 'payment'}
                      onPress={() => setCardView('payment')}
                    />
                  </View>
                ) : null}
                {cardView === 'payment' && paymentMonths.length ? (
                  <CardPaymentsByMonth months={paymentMonths} />
                ) : cuts?.kind === 'current' ? (
                  <CurrentCardCuts
                    cuts={cuts.cuts}
                    month={cuts.month}
                    monthName={monthName}
                    selectedMonth={month}
                  />
                ) : cuts?.kind === 'month' ? (
                  <CardStatementsByCut
                    month={cuts.month}
                    monthName={monthName}
                    selectedMonth={month}
                  />
                ) : cardStatements.error ? (
                  <Text className="text-sm text-expense">{cardStatements.error.message}</Text>
                ) : (
                  <ActivityIndicator />
                )}
              </View>
            ) : null}

            <View className="gap-3">
              <Text className="text-lg font-bold text-ink">Por categoría</Text>
              {current && current.byCategory.length ? (
                <CategoryBreakdown
                  total={current.total}
                  categories={current.byCategory}
                  budgets={budgetsByCategory}
                  onPressCategory={(category) =>
                    router.push({ pathname: '/analysis/category', params: { category, month } })
                  }
                />
              ) : (
                <Text className="text-sm text-ink-muted">Aún no hay gastos en {monthName}.</Text>
              )}
            </View>

            {comparison && comparison.delta !== 0 ? (
              <View className="rounded-card bg-ink p-4">
                <Text className="text-sm leading-5 text-surface">
                  Gastaste {formatAmount(Math.abs(comparison.delta))}{' '}
                  {comparison.delta > 0 ? 'más' : 'menos'} que en {previousName}.
                  {comparison.delta > 0 && comparison.topRise
                    ? ` Lo que más subió: ${comparison.topRise.category} (+${formatAmount(
                        comparison.topRise.amount,
                      )}).`
                    : ''}
                </Text>
              </View>
            ) : null}

            {current && current.installments > 0 ? (
              <Text className="text-center text-xs text-ink-muted">
                Las compras a meses cuentan solo la mensualidad de cada mes.
              </Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
