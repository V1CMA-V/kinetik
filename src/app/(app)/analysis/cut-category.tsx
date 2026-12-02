import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, Pressable, SectionList, View } from 'react-native';

import { Screen } from '@/components/screen';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { DEFAULT_CURRENCY } from '@/features/accounts/constants';
import { useCreditCardStatements } from '@/features/accounts/statements';
import { cutMonthCharges } from '@/features/accounts/statements-by-cut';
import { useTransactionsByIds } from '@/features/transactions/api';
import { TransactionRow } from '@/features/transactions/components/transaction-row';
import { useFormatMoney } from '@/hooks/use-format-money';
import { formatMonth, formatShortDate, monthRange, today } from '@/lib/date';
import { useThemeColors } from '@/theme/colors';

/** Charges of one category in the card statements that close in a month. */
export default function CutCategoryScreen() {
  const params = useLocalSearchParams<{ category: string; month?: string }>();
  const category = params.category;
  const month = params.month ?? monthRange(today()).start;

  const formatAmount = useFormatMoney();
  const colors = useThemeColors();
  const cardStatements = useCreditCardStatements();
  const { cycleCards, cardTransactions } = cardStatements;
  const now = today();

  const charges = useMemo(
    () =>
      cardTransactions
        ? cutMonthCharges(cycleCards, cardTransactions, month, now, DEFAULT_CURRENCY, category)
        : [],
    [cycleCards, cardTransactions, month, now, category],
  );
  const details = useTransactionsByIds(charges.map((c) => c.transaction.id));

  const total = charges.reduce((sum, c) => sum + c.amount, 0);

  const sections = useMemo(() => {
    const byStatement = new Map<string, typeof charges>();
    for (const c of charges) {
      const key = `${c.statement.accountId}-${c.statement.cutDate}`;
      byStatement.set(key, [...(byStatement.get(key) ?? []), c]);
    }
    return [...byStatement.values()].map((data) => ({
      title: `${data[0].statement.name} · corte del ${formatShortDate(data[0].statement.cutDate)}`,
      total: data.reduce((sum, c) => sum + c.amount, 0),
      data,
    }));
  }, [charges]);

  const monthName = formatMonth(month).toLowerCase();
  const isPending = cardStatements.isPending || (charges.length > 0 && details.isPending);
  const error = cardStatements.error ?? details.error;

  return (
    <Screen className="pt-4">
      <SectionList
        sections={isPending ? [] : sections}
        keyExtractor={(item) => `${item.statement.cutDate}-${item.transaction.id}`}
        contentContainerClassName="pb-8"
        stickySectionHeadersEnabled={false}
        refreshing={details.isRefetching}
        onRefresh={() => {
          cardStatements.refetch();
          details.refetch();
        }}
        ListHeaderComponent={
          <View className="mb-2 gap-5">
            <View className="flex-row items-center gap-3">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Volver a análisis"
                hitSlop={4}
                onPress={() => router.back()}
                className="h-11 w-11 items-center justify-center rounded-full border border-line bg-card active:opacity-70"
                style={{ borderRadius: 22 }}
              >
                <Icon ios="chevron.left" android="chevron_left" color={colors.ink} />
              </Pressable>
              <View className="flex-1">
                <Text numberOfLines={1} className="text-base font-semibold text-ink">
                  {category}
                </Text>
                <Text className="text-xs text-ink-muted">Cortes de {monthName}</Text>
              </View>
            </View>

            <View className="gap-1 rounded-card border border-line bg-card p-4">
              <Text className="text-sm font-medium text-ink-muted">Cargado en tus tarjetas</Text>
              <Text
                adjustsFontSizeToFit
                numberOfLines={1}
                className="font-display text-3xl font-bold tabular-nums text-ink"
              >
                {formatAmount(total)}
              </Text>
              <Text className="text-xs text-ink-muted">
                Compras de cada corte que cierra en {monthName}. Las compras a meses cuentan solo la
                mensualidad de ese corte.
              </Text>
            </View>
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View className="mb-2 mt-5 flex-row items-baseline justify-between gap-3 px-1">
            <Text numberOfLines={1} className="flex-1 text-sm font-semibold text-ink-muted">
              {section.title}
            </Text>
            <Text className="text-sm font-semibold tabular-nums text-ink-muted">
              {formatAmount(section.total)}
            </Text>
          </View>
        )}
        renderItem={({ item }) => {
          const transaction = details.data?.get(item.transaction.id);
          if (!transaction) return null;
          return (
            <View className="mb-2 gap-1">
              <TransactionRow
                transaction={transaction}
                onPress={() =>
                  router.push({ pathname: '/transactions/[id]', params: { id: transaction.id } })
                }
              />
              {item.installment ? (
                <Text className="px-4 text-xs tabular-nums text-ink-muted">
                  En este corte: mensualidad {item.installment.number} de {item.installment.of},{' '}
                  {formatAmount(item.amount)}
                </Text>
              ) : null}
            </View>
          );
        }}
        ListEmptyComponent={
          isPending ? (
            <ActivityIndicator className="mt-8" />
          ) : error ? (
            <Text className="mt-8 text-center text-expense">{error.message}</Text>
          ) : (
            <Text className="mt-8 text-center text-ink-muted">
              Sin cargos de {category} en los cortes de {monthName}.
            </Text>
          )
        }
      />
    </Screen>
  );
}
