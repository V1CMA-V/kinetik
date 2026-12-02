import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import type {
  CurrentCuts,
  CutMonth,
  CutMonthStatement,
} from '@/features/accounts/statements-by-cut';
import { useFormatMoney } from '@/hooks/use-format-money';
import { formatMonth, formatShortDate } from '@/lib/date';
import { useThemeColors } from '@/theme/colors';

import { CategoryBreakdown } from './category-breakdown';

function statusLabel(s: CutMonthStatement) {
  const due = `pagas antes del ${formatShortDate(s.dueDate)}`;
  if (s.status === 'open') return `En curso, cierra el ${formatShortDate(s.cutDate)}, ${due}`;
  if (s.status === 'upcoming')
    return `Solo meses sin intereses, cierra el ${formatShortDate(s.cutDate)}`;
  return `Corte del ${formatShortDate(s.cutDate)}, ${due}`;
}

const monthNameOf = (iso: string) => formatMonth(iso).split(' ')[0].toLowerCase();

function Footnote() {
  return (
    <Text className="text-xs text-ink-muted">
      Cada corte cuenta en el mes en que cierra, aunque lo pagues el mes siguiente. Incluye las
      mensualidades a meses sin intereses de ese corte.
    </Text>
  );
}

/** Card statements of the month their cut falls in, whatever month they're due. */
export function CardStatementsByCut({
  month,
  monthName,
  selectedMonth,
}: {
  month: CutMonth;
  monthName: string;
  /** Any `YYYY-MM-DD` of the month on screen, to open a category's charges. */
  selectedMonth: string;
}) {
  if (!month.statements.length) {
    return <Text className="text-sm text-ink-muted">Sin cortes con cargos en {monthName}.</Text>;
  }
  return (
    <View className="gap-3">
      <StatementGroup title={`Cortes de ${monthName}`} group={month} />
      <CutCategories group={month} monthName={monthName} selectedMonth={selectedMonth} />
      <Footnote />
    </View>
  );
}

/**
 * Today's view: the statements in progress and the last closed ones. Closed
 * statements only show while something is left to pay; once paid they fold
 * into a row that opens them on demand.
 */
export function CurrentCardCuts({
  cuts,
  month,
  monthName,
  selectedMonth,
}: {
  cuts: CurrentCuts;
  /** Statements whose cut falls in the current month, for the category breakdown. */
  month: CutMonth;
  monthName: string;
  /** Any `YYYY-MM-DD` of the current month, to open a category's charges. */
  selectedMonth: string;
}) {
  const colors = useThemeColors();
  const [showPaid, setShowPaid] = useState(false);
  const { closed, open, hasPending } = cuts;

  const closedMonths = [...new Set(closed.statements.map((s) => s.cutDate.slice(0, 7)))];
  const closedTitle =
    closedMonths.length === 1
      ? `Cortes de ${monthNameOf(`${closedMonths[0]}-01`)}`
      : 'Últimos cortes';
  const showClosed = closed.statements.length > 0 && (hasPending || showPaid);

  if (!closed.statements.length && !open.statements.length) {
    return <Text className="text-sm text-ink-muted">Aún no hay cargos en tus tarjetas.</Text>;
  }

  return (
    <View className="gap-3">
      {showClosed ? (
        <StatementGroup
          title={closedTitle}
          subtitle={hasPending ? 'Tienes pagos pendientes' : 'Ya pagaste todos'}
          group={closed}
          onHide={hasPending ? undefined : () => setShowPaid(false)}
        />
      ) : closed.statements.length ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setShowPaid(true)}
          className="flex-row items-center gap-3 rounded-card border border-line bg-card px-4 py-3.5 active:opacity-80"
        >
          <Icon
            ios="checkmark.circle.fill"
            android="check_circle"
            color={colors.income}
            size={20}
          />
          <Text className="flex-1 text-sm font-medium text-ink">{closedTitle}: todo pagado</Text>
          <Text className="text-sm font-semibold text-accent">Ver</Text>
        </Pressable>
      ) : null}
      {open.statements.length ? (
        <StatementGroup
          title="Cortes en curso"
          subtitle="Aún no cierran, siguen sumando hasta su corte"
          group={open}
        />
      ) : null}
      <CutCategories group={month} monthName={monthName} selectedMonth={selectedMonth} />
      <Footnote />
    </View>
  );
}

function StatementGroup({
  title,
  subtitle,
  group,
  onHide,
}: {
  title: string;
  subtitle?: string;
  group: CutMonth;
  onHide?: () => void;
}) {
  const formatAmount = useFormatMoney();

  return (
    <View className="gap-3 rounded-card border border-line bg-card p-4">
      <View className="flex-row items-baseline justify-between gap-3">
        <View className="flex-1 gap-0.5">
          <Text className="text-base font-semibold text-ink">{title}</Text>
          {subtitle ? <Text className="text-xs text-ink-muted">{subtitle}</Text> : null}
        </View>
        <Text className="font-display text-xl font-bold tabular-nums text-ink">
          {formatAmount(group.total)}
        </Text>
      </View>
      {onHide ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={onHide}
          className="self-start active:opacity-70"
        >
          <Text className="text-xs font-semibold text-accent">Ocultar</Text>
        </Pressable>
      ) : null}
      <View className="gap-2.5 border-t border-line pt-3">
        {group.statements.map((s) => (
          <Pressable
            key={`${s.accountId}-${s.cutDate}`}
            accessibilityRole="button"
            onPress={() =>
              router.push({
                pathname: '/accounts/[id]',
                params: { id: s.accountId, cut: s.cutDate },
              })
            }
            className="flex-row items-center gap-3 active:opacity-70"
          >
            <View className="flex-1 gap-0.5">
              <Text numberOfLines={1} className="text-sm font-semibold text-ink">
                {s.name}
              </Text>
              <Text numberOfLines={1} className="text-xs text-ink-muted">
                {statusLabel(s)}
              </Text>
              {s.status === 'closed' && s.carriedIn > 0 ? (
                <Text numberOfLines={1} className="text-xs font-medium tabular-nums text-warning">
                  Arrastra {formatAmount(s.carriedIn)} sin pagar de cortes anteriores
                </Text>
              ) : null}
            </View>
            <View className="items-end gap-0.5">
              <Text className="text-sm font-semibold tabular-nums text-ink">
                {formatAmount(s.total)}
              </Text>
              <PaymentBadge statement={s} />
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** How a statement was paid: settled, partly paid, overdue or paid ahead. */
function PaymentBadge({ statement: s }: { statement: CutMonthStatement }) {
  const formatAmount = useFormatMoney();
  if (!s.tracked) return null;

  if (s.status !== 'closed') {
    return s.paid > 0 ? (
      <Text className="text-xs font-medium tabular-nums text-income">
        Abonado {formatAmount(s.paid)}
      </Text>
    ) : null;
  }

  const [label, tone] =
    s.remaining === 0
      ? [s.paidOn ? `Pagado el ${formatShortDate(s.paidOn)}` : 'Pagado', 'text-income']
      : s.overdue
        ? [`Vencido ${formatAmount(s.remaining)}`, 'text-expense']
        : s.paid > 0
          ? [`Faltan ${formatAmount(s.remaining)}`, 'text-warning']
          : [`Pendiente ${formatAmount(s.remaining)}`, 'text-expense'];
  return <Text className={`text-xs font-medium tabular-nums ${tone}`}>{label}</Text>;
}

/** What the statements of a month were spent on, MSI installments included. */
export function CutCategories({
  group,
  monthName,
  selectedMonth,
}: {
  group: CutMonth;
  monthName: string;
  selectedMonth: string;
}) {
  if (!group.categories.length) return null;
  const total = group.categories.reduce((sum, c) => sum + c.amount, 0);
  return (
    <View className="gap-3 rounded-card border border-line bg-card p-4">
      <View className="gap-0.5">
        <Text className="text-base font-semibold text-ink">
          En qué se fueron los cortes de {monthName}
        </Text>
        <Text className="text-xs text-ink-muted">
          Compras, disposiciones y mensualidades MSI, antes de devoluciones.
        </Text>
      </View>
      <CategoryBreakdown
        total={total}
        categories={group.categories}
        onPressCategory={(category) =>
          router.push({
            pathname: '/analysis/cut-category',
            params: { category, month: selectedMonth },
          })
        }
      />
    </View>
  );
}
