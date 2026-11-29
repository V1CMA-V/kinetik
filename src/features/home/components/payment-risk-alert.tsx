import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import type { PaymentRisk } from '@/features/accounts/payment-risk';
import { useFormatMoney } from '@/hooks/use-format-money';
import { formatShortDate } from '@/lib/date';
import { useThemeColors } from '@/theme/colors';

type Props = {
  /** From `computePaymentRisks(coverage.payments)`; nothing is rendered when empty. */
  risks: PaymentRisk[];
};

/** Risks listed in the card; the rest are summed up as "y N más". */
const MAX_SHOWN = 2;

function dueText(risk: PaymentRisk) {
  const date = formatShortDate(risk.dueDate);
  return risk.daysUntilDue < 0 ? `venció el ${date}` : `vence el ${date}`;
}

function daysText(days: number) {
  return days === 1 ? '1 día' : `${days} días`;
}

/** Top-of-Home warning: card payments you won't have the money for by their due date. */
export function PaymentRiskAlert({ risks }: Props) {
  const formatAmount = useFormatMoney();
  const colors = useThemeColors();
  if (!risks.length) return null;

  const anyShort = risks.some((r) => r.level === 'short');
  const shown = risks.slice(0, MAX_SHOWN);
  const more = risks.length - shown.length;
  const tone = anyShort ? 'text-expense' : 'text-warning';

  const describe = (r: PaymentRisk) => {
    if (r.level === 'short') {
      return `Te faltan ${formatAmount(r.shortfall)} para pagar ${r.name} (${dueText(r)}).`;
    }
    if (r.coveringPayday && r.paydayDaysBeforeDue != null) {
      return `${r.name} se cubre hasta tu pago del ${formatShortDate(r.coveringPayday)}, ${daysText(
        r.paydayDaysBeforeDue,
      )} antes de que venza.`;
    }
    return `${r.name} se cubre hasta tu siguiente pago, antes de que venza.`;
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Abre tu plan de pagos"
      onPress={() => router.push('/accounts/payments')}
      className={`gap-2 rounded-card px-4 py-3.5 active:opacity-80 ${
        anyShort ? 'bg-expense-soft' : 'bg-warning/15'
      }`}
    >
      <View className="flex-row items-center gap-2">
        <Icon
          ios="exclamationmark.triangle.fill"
          android="warning"
          color={anyShort ? colors.expense : colors.warning}
          size={18}
        />
        <Text className={`flex-1 text-base font-bold ${tone}`}>
          {risks.length === 1 ? 'Pago en riesgo' : 'Pagos en riesgo'}
        </Text>
        <Text className={`text-sm font-semibold ${tone}`}>Ver plan</Text>
      </View>
      {shown.map((r) => (
        <Text key={`${r.accountId}:${r.dueDate}`} className="text-sm tabular-nums text-ink">
          {describe(r)}
        </Text>
      ))}
      {more > 0 ? (
        <Text className="text-sm text-ink-muted">
          y {more === 1 ? '1 pago más' : `${more} pagos más`}
        </Text>
      ) : null}
      {anyShort ? (
        <Text className="text-xs text-ink-muted">
          Paga al menos el mínimo para evitar comisiones y reportes en Buró.
        </Text>
      ) : null}
    </Pressable>
  );
}
