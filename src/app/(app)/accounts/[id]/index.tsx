import { router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Chip } from '@/components/ui/chip';
import { MonthSwitcher } from '@/components/ui/month-switcher';
import { useAccount } from '@/features/accounts/api';
import { ACCOUNT_TYPE_SHORT } from '@/features/accounts/components/account-card';
import { MsiPlansCard } from '@/features/accounts/components/msi-plans-card';
import { ACCOUNT_TYPE_COLOR } from '@/features/accounts/constants';
import {
  type CreditCardStatement,
  dueDateForCut,
  type LedgerStatement,
  shiftStatementCut,
  statementPeriod,
} from '@/features/accounts/credit-card';
import { activeMsiPlans } from '@/features/accounts/msi-plans';
import { useCreditCardStatements } from '@/features/accounts/statements';
import { statementAt } from '@/features/accounts/statements-by-cut';
import { CategoryBreakdown } from '@/features/analysis/components/category-breakdown';
import { type Transaction, useAccountTransactions } from '@/features/transactions/api';
import { TransactionRow } from '@/features/transactions/components/transaction-row';
import { SharedBadge } from '@/features/household/components/shared-badge';
import { usePartner } from '@/features/household/api';
import { useFormatMoney } from '@/hooks/use-format-money';
import { useAuthStore } from '@/stores/auth-store';
import { formatDay, formatMonth, formatShortDate, monthRange, today } from '@/lib/date';
import { useThemeColors } from '@/theme/colors';

export default function AccountDetailScreen() {
  const { id, cut: initialCut } = useLocalSearchParams<{ id: string; cut?: string }>();
  const formatAmount = useFormatMoney();
  const colors = useThemeColors();
  const [month, setMonth] = useState(() => monthRange(today()).start);
  const [view, setView] = useState<'period' | 'month'>('period');
  /** Cut that closes the shown statement; null = the one in progress. */
  const [cut, setCut] = useState<string | null>(initialCut ?? null);

  const account = useAccount(id);
  const statements = useCreditCardStatements();
  const myId = useAuthStore((s) => s.session?.user.id);
  const { partner } = usePartner();

  const isCredit = account.data?.type === 'credit_card';
  const statementDay = account.data?.statement_day ?? null;
  const statement = statements.statements[id] ?? null;
  // Credit cards with a cycle show their movements by statement by default.
  const byPeriod = isCredit && view === 'period' && !!statement && !!statementDay;
  const openCut = statement?.nextCutDate ?? null;
  // A cut after the one in progress (linked from Análisis) shows the one in progress.
  const shownCut = cut && openCut && cut < openCut ? cut : openCut;
  const range =
    byPeriod && shownCut && statementDay
      ? statementPeriod(shownCut, statementDay)
      : monthRange(month);
  const transactions = useAccountTransactions(id, range.start, range.end);
  const shownStatement =
    byPeriod && shownCut ? statementAt(statements.ledgers[id], shownCut) : null;
  const cardTransactions = statements.cardTransactions;
  const msiPlans = useMemo(
    () =>
      isCredit && statementDay && cardTransactions
        ? activeMsiPlans(id, statementDay, cardTransactions, today())
        : [],
    [isCredit, statementDay, cardTransactions, id],
  );

  // Money in: income and transfers into the account (card payments, for credit cards).
  // Money out: expenses and transfers out of it.
  const { sections, moneyIn, moneyOut } = useMemo(() => {
    const byDay = new Map<string, Transaction[]>();
    let moneyIn = 0;
    let moneyOut = 0;
    for (const t of transactions.data ?? []) {
      if (t.kind === 'income' || (t.kind === 'transfer' && t.to_account_id === id)) {
        moneyIn += t.amount;
      } else {
        moneyOut += t.amount;
      }
      byDay.set(t.occurred_on, [...(byDay.get(t.occurred_on) ?? []), t]);
    }
    const sections = [...byDay.entries()].map(([day, data]) => ({ title: formatDay(day), data }));
    return { sections, moneyIn, moneyOut };
  }, [transactions.data, id]);

  if (account.isPending) {
    return (
      <Screen className="items-center justify-center">
        <ActivityIndicator />
      </Screen>
    );
  }

  if (!account.data) {
    return (
      <Screen className="justify-center gap-4">
        <Text className="text-center text-base text-ink-muted">
          {account.error?.message ?? 'No encontramos esta cuenta.'}
        </Text>
        <Button title="Volver" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  const current = account.data;
  const isMine = current.user_id === myId;
  const debt = Math.abs(Math.min(current.balance, 0));
  const maxFlow = Math.max(moneyIn, moneyOut);

  return (
    <Screen className="pt-4">
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerClassName="pb-8"
        stickySectionHeadersEnabled={false}
        refreshing={transactions.isRefetching}
        onRefresh={() => {
          account.refetch();
          statements.refetch();
          transactions.refetch();
        }}
        ListHeaderComponent={
          <View className="mb-2 gap-5">
            <View className="flex-row items-center justify-between gap-3">
              <RoundButton label="Volver a cuentas" onPress={() => router.back()}>
                <Icon ios="chevron.left" android="chevron_left" color={colors.ink} />
              </RoundButton>
              <Text
                numberOfLines={1}
                className="flex-1 text-center text-base font-semibold text-ink"
              >
                {current.name}
              </Text>
              {isMine ? (
                <RoundButton
                  label="Editar cuenta"
                  onPress={() =>
                    router.push({ pathname: '/accounts/[id]/edit', params: { id: current.id } })
                  }
                >
                  <Icon ios="pencil" android="edit" color={colors.ink} size={20} />
                </RoundButton>
              ) : (
                // Keeps the title centered.
                <View className="h-11 w-11" />
              )}
            </View>

            <View className="overflow-hidden rounded-card border border-line bg-card">
              <View className={`h-1.5 ${ACCOUNT_TYPE_COLOR[current.type]}`} />
              <View className="gap-4 p-5">
                <View className="flex-row items-center justify-between gap-3">
                  <Text
                    numberOfLines={1}
                    className="flex-shrink text-xs font-medium text-ink-muted"
                  >
                    {[ACCOUNT_TYPE_SHORT[current.type], current.institution]
                      .filter(Boolean)
                      .join(', ')}
                  </Text>
                  {current.household_id ? (
                    <SharedBadge owner={isMine ? null : (partner?.name ?? 'tu pareja')} />
                  ) : null}
                  {isCredit && current.statement_day && current.payment_due_day ? (
                    <Text className="text-xs font-medium text-ink-muted">
                      Corte día {current.statement_day}, pago día {current.payment_due_day}
                    </Text>
                  ) : null}
                </View>
                <View className="gap-1">
                  <Text className="text-sm font-medium text-ink-muted">
                    {isCredit ? 'Deuda total' : 'Saldo disponible'}
                  </Text>
                  <Text
                    adjustsFontSizeToFit
                    numberOfLines={1}
                    className="font-display text-4xl font-bold tabular-nums text-ink"
                  >
                    {formatAmount(isCredit ? debt : current.balance, current.currency)}
                  </Text>
                </View>
                {isCredit && current.credit_limit ? (
                  <View className="gap-1.5">
                    <View className="h-2 overflow-hidden rounded-full bg-sunken">
                      <View
                        className="h-full rounded-full bg-accent"
                        style={{
                          width: `${Math.min(100, (debt / current.credit_limit) * 100)}%`,
                        }}
                      />
                    </View>
                    <Text className="text-xs tabular-nums text-ink-muted">
                      Disponible{' '}
                      {formatAmount(Math.max(0, current.credit_limit - debt), current.currency)} de{' '}
                      {formatAmount(current.credit_limit, current.currency)}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {isCredit && statement ? (
              <>
                <PaymentStatus statement={statement} currency={current.currency} />
                <CurrentPeriodCard statement={statement} currency={current.currency} />
              </>
            ) : null}

            {msiPlans.length ? <MsiPlansCard plans={msiPlans} currency={current.currency} /> : null}

            <View className="flex-row gap-3">
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: '/transactions/new',
                    params: { kind: 'transfer', accountId: current.id },
                  })
                }
                className="h-12 flex-1 items-center justify-center rounded-full bg-ink active:opacity-80"
              >
                <Text className="text-base font-semibold text-surface">
                  {isCredit ? 'Pagar tarjeta' : 'Transferir'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: '/transactions/new',
                    params: { kind: 'expense', accountId: current.id },
                  })
                }
                className="h-12 flex-1 items-center justify-center rounded-full border border-ink active:opacity-70"
              >
                <Text className="text-base font-semibold text-ink">Agregar movimiento</Text>
              </Pressable>
            </View>

            <View className="gap-4 rounded-card border border-line bg-card p-4">
              {isCredit && statement && statementDay ? (
                <View accessibilityRole="radiogroup" className="flex-row gap-2">
                  <Chip
                    label="Por corte"
                    selected={view === 'period'}
                    onPress={() => setView('period')}
                  />
                  <Chip
                    label="Por mes"
                    selected={view === 'month'}
                    onPress={() => setView('month')}
                  />
                </View>
              ) : null}
              {byPeriod && shownCut && openCut && statementDay ? (
                <PeriodSwitcher
                  cut={shownCut}
                  openCut={openCut}
                  statementDay={statementDay}
                  paymentDueDay={current.payment_due_day}
                  onChange={setCut}
                />
              ) : (
                <MonthSwitcher month={month} onChange={setMonth} />
              )}
              <FlowBar
                label={isCredit ? 'Pagos' : 'Entradas'}
                value={`+${formatAmount(moneyIn, current.currency)}`}
                ratio={maxFlow ? moneyIn / maxFlow : 0}
                barClassName="bg-ink"
                valueClassName="text-income"
              />
              <FlowBar
                label={isCredit ? 'Cargos' : 'Salidas'}
                value={`-${formatAmount(moneyOut, current.currency)}`}
                ratio={maxFlow ? moneyOut / maxFlow : 0}
                barClassName="bg-accent"
                valueClassName="text-expense"
              />
              <Text className="text-xs text-ink-muted">
                {isCredit
                  ? 'Las compras a meses cuentan completas el día de la compra.'
                  : 'Incluye transferencias de y hacia otras cuentas.'}
              </Text>
            </View>

            {shownStatement && shownStatement.total > 0 ? (
              <ShownStatementCard statement={shownStatement} currency={current.currency} />
            ) : null}

            {sections.length ? (
              <Text className="-mb-3 mt-1 text-lg font-bold text-ink">Movimientos</Text>
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <Text className="mb-2 mt-5 px-1 text-sm font-semibold text-ink-muted">
            {section.title}
          </Text>
        )}
        renderItem={({ item, index, section }) => (
          <TransactionRow
            transaction={item}
            accountId={current.id}
            group={{ index, count: section.data.length }}
            onPress={() => router.push({ pathname: '/transactions/[id]', params: { id: item.id } })}
          />
        )}
        ListEmptyComponent={
          transactions.isPending ? (
            <ActivityIndicator className="mt-8" />
          ) : transactions.isError ? (
            <Text className="mt-8 text-center text-expense">{transactions.error.message}</Text>
          ) : (
            <Text className="mt-8 text-center text-ink-muted">
              {byPeriod
                ? 'Sin movimientos en este corte.'
                : `Sin movimientos en ${formatMonth(month).toLowerCase()}.`}
            </Text>
          )
        }
      />
    </Screen>
  );
}

function RoundButton({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      className="h-11 w-11 items-center justify-center rounded-full border border-line bg-card active:opacity-70"
      style={{ borderRadius: 22 }}
    >
      {children}
    </Pressable>
  );
}

/** "‹ 21 nov – 20 dic ›" for statements; can't go past the one in progress. */
function PeriodSwitcher({
  cut,
  openCut,
  statementDay,
  paymentDueDay,
  onChange,
}: {
  cut: string;
  openCut: string;
  statementDay: number;
  paymentDueDay: number | null;
  onChange: (cut: string | null) => void;
}) {
  const colors = useThemeColors();
  const { start, end } = statementPeriod(cut, statementDay);
  const isOpen = cut === openCut;
  const status = isOpen ? 'Corte en curso' : 'Corte cerrado';
  const due = paymentDueDay
    ? `, pagas antes del ${formatShortDate(dueDateForCut(cut, paymentDueDay))}`
    : '';

  const step = (direction: -1 | 1) => {
    const next = shiftStatementCut(cut, direction, statementDay);
    onChange(next === openCut ? null : next);
  };

  return (
    <View className="flex-row items-center justify-between gap-2">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Corte anterior"
        hitSlop={4}
        onPress={() => step(-1)}
        className="h-11 w-11 items-center justify-center rounded-full bg-sunken active:opacity-70"
        style={{ borderRadius: 22 }}
      >
        <Icon ios="chevron.left" android="chevron_left" color={colors.ink} size={20} />
      </Pressable>
      <View className="flex-1 items-center gap-0.5">
        <Text className="text-lg font-semibold text-ink">
          {formatShortDate(start)} – {formatShortDate(end)}
        </Text>
        <Text numberOfLines={1} className="text-xs text-ink-muted">
          {status}
          {due}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Corte siguiente"
        accessibilityState={{ disabled: isOpen }}
        hitSlop={4}
        disabled={isOpen}
        onPress={() => step(1)}
        className="h-11 w-11 items-center justify-center rounded-full bg-sunken active:opacity-70 disabled:opacity-30"
        style={{ borderRadius: 22 }}
      >
        <Icon ios="chevron.right" android="chevron_right" color={colors.ink} size={20} />
      </Pressable>
    </View>
  );
}

function FlowBar({
  label,
  value,
  ratio,
  barClassName,
  valueClassName,
}: {
  label: string;
  value: string;
  ratio: number;
  barClassName: string;
  valueClassName: string;
}) {
  return (
    <View className="gap-1.5">
      <View className="flex-row justify-between">
        <Text className="text-sm text-ink-muted">{label}</Text>
        <Text className={`text-sm font-semibold tabular-nums ${valueClassName}`}>{value}</Text>
      </View>
      <View className="h-2.5 overflow-hidden rounded-full bg-sunken">
        <View
          className={`h-full rounded-full ${barClassName}`}
          style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }}
        />
      </View>
    </View>
  );
}

/** Tones of the payment status banner, from most to least urgent. */
const STATUS_TONE = {
  overdue: { box: 'bg-expense-soft', text: 'text-expense', color: 'expense' },
  soon: { box: 'bg-warning/15', text: 'text-warning', color: 'warning' },
  paid: { box: 'bg-income/15', text: 'text-income', color: 'income' },
  calm: { box: 'bg-sunken', text: 'text-ink', color: 'ink-muted' },
} as const;

/** Credit card: how much to pay for the last statement and by when, colored by urgency. */
function PaymentStatus({
  statement: s,
  currency,
}: {
  statement: CreditCardStatement;
  currency: string;
}) {
  const formatAmount = useFormatMoney();
  const colors = useThemeColors();

  const nothingDue = s.statementAmount === 0;
  const overdue = !s.isPaid && !nothingDue && s.daysUntilDue < 0;
  const soon = !s.isPaid && !nothingDue && !overdue && s.daysUntilDue <= 5;
  const tone = STATUS_TONE[overdue ? 'overdue' : soon ? 'soon' : s.isPaid ? 'paid' : 'calm'];

  const title = nothingDue
    ? 'Sin pago pendiente'
    : s.isPaid
      ? 'Pago del corte cubierto'
      : overdue
        ? 'Pago vencido'
        : 'Pago para no generar intereses';

  const detail = nothingDue
    ? null
    : s.isPaid
      ? `Pagaste el corte del ${formatShortDate(s.lastCutDate)}`
      : overdue
        ? `Venció el ${formatShortDate(s.dueDate)}, hace ${-s.daysUntilDue} ${-s.daysUntilDue === 1 ? 'día' : 'días'}`
        : s.daysUntilDue === 0
          ? 'Vence hoy'
          : `Antes del ${formatShortDate(s.dueDate)}, faltan ${s.daysUntilDue} ${s.daysUntilDue === 1 ? 'día' : 'días'}`;

  const icon = overdue
    ? ({ ios: 'exclamationmark.circle.fill', android: 'error' } as const)
    : s.isPaid || nothingDue
      ? ({ ios: 'checkmark.circle.fill', android: 'check_circle' } as const)
      : ({ ios: 'clock', android: 'schedule' } as const);

  return (
    <View className={`gap-3 rounded-card p-4 ${tone.box}`}>
      <View className="flex-row items-start gap-3">
        <Icon ios={icon.ios} android={icon.android} color={colors[tone.color]} size={22} />
        <View className="flex-1 gap-0.5">
          <Text className={`text-base font-semibold ${tone.text}`}>{title}</Text>
          {detail ? <Text className="text-sm text-ink-muted">{detail}</Text> : null}
        </View>
        {!nothingDue && !s.isPaid ? (
          <Text className={`font-display text-xl font-bold tabular-nums ${tone.text}`}>
            {formatAmount(s.remainingToPay, currency)}
          </Text>
        ) : null}
      </View>
      <View className="gap-0.5 border-t border-line pt-3">
        <Text className="text-xs text-ink-muted">
          Último corte el {formatShortDate(s.lastCutDate)}
        </Text>
        {s.previousUnpaid > 0 ? (
          <Text className="text-xs font-medium tabular-nums text-expense">
            Incluye {formatAmount(s.previousUnpaid, currency)} sin pagar de cortes anteriores
          </Text>
        ) : null}
        {s.msiPending > 0 ? (
          <Text className="text-xs tabular-nums text-ink-muted">
            Meses sin intereses pendientes: {formatAmount(s.msiPending, currency)}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** Credit card: what the statement in progress adds up to so far (purchases + MSI installments). */
function CurrentPeriodCard({
  statement: s,
  currency,
}: {
  statement: CreditCardStatement;
  currency: string;
}) {
  const formatAmount = useFormatMoney();
  const p = s.currentPeriod;

  return (
    <View className="gap-3 rounded-card border border-line bg-card p-4">
      <View className="flex-row items-start gap-3">
        <View className="flex-1 gap-0.5">
          <Text className="text-base font-semibold text-ink">Corte en curso</Text>
          <Text className="text-sm text-ink-muted">
            Cierra el {formatShortDate(s.nextCutDate)}, pagas antes del {formatShortDate(p.dueDate)}
          </Text>
        </View>
        <Text className="font-display text-xl font-bold tabular-nums text-ink">
          {formatAmount(p.total, currency)}
        </Text>
      </View>
      <View className="gap-1.5 border-t border-line pt-3">
        <PeriodRow label="Compras del periodo" value={formatAmount(p.charges, currency)} />
        {p.msiInstallments > 0 ? (
          <PeriodRow
            label={`Mensualidades MSI (${p.msiPlans} ${p.msiPlans === 1 ? 'plan' : 'planes'})`}
            value={formatAmount(p.msiInstallments, currency)}
          />
        ) : null}
        {p.refunds > 0 ? (
          <PeriodRow label="Devoluciones" value={`-${formatAmount(p.refunds, currency)}`} />
        ) : null}
        {p.prepaid > 0 ? (
          <>
            <PeriodRow label="Ya abonaste" value={`-${formatAmount(p.prepaid, currency)}`} />
            <PeriodRow label="Te falta" value={formatAmount(p.remaining, currency)} />
          </>
        ) : null}
      </View>
    </View>
  );
}

function PeriodRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between gap-3">
      <Text className="flex-shrink text-sm text-ink-muted">{label}</Text>
      <Text className="text-sm font-semibold tabular-nums text-ink">{value}</Text>
    </View>
  );
}

/** The statement shown by period: how it was paid and what it was spent on. */
function ShownStatementCard({
  statement: s,
  currency,
}: {
  statement: LedgerStatement;
  currency: string;
}) {
  const formatAmount = useFormatMoney();
  const open = s.status !== 'closed';

  return (
    <View className="gap-4 rounded-card border border-line bg-card p-4">
      <View className="gap-1.5">
        <Text className="text-base font-semibold text-ink">
          {open ? 'Este corte hasta hoy' : 'Este corte'}
        </Text>
        <PeriodRow
          label="Cargos del corte (con mensualidades MSI)"
          value={formatAmount(s.total, currency)}
        />
        {s.tracked ? (
          <>
            {s.paid > 0 ? (
              <PeriodRow
                label={open ? 'Abonado por adelantado' : 'Pagado'}
                value={`-${formatAmount(s.paid, currency)}`}
              />
            ) : null}
            {s.remaining === 0 ? (
              <Text className="text-sm font-semibold text-income">
                {s.paidOn ? `Liquidado el ${formatShortDate(s.paidOn)}` : 'Liquidado'}
              </Text>
            ) : (
              <View className="flex-row justify-between gap-3">
                <Text
                  className={`flex-shrink text-sm font-semibold ${s.overdue ? 'text-expense' : 'text-ink'}`}
                >
                  {s.overdue ? 'Vencido, falta' : open ? 'Por pagar al corte' : 'Falta'}
                </Text>
                <Text
                  className={`text-sm font-semibold tabular-nums ${s.overdue ? 'text-expense' : 'text-ink'}`}
                >
                  {formatAmount(s.remaining, currency)}
                </Text>
              </View>
            )}
            {!open && s.carriedIn > 0 ? (
              <Text className="text-xs tabular-nums text-warning">
                Al cerrar arrastraba {formatAmount(s.carriedIn, currency)} sin pagar de cortes
                anteriores.
              </Text>
            ) : null}
          </>
        ) : (
          <Text className="text-xs text-ink-muted">
            Es de antes de que agregaras la tarjeta, así que no sabemos cómo se pagó.
          </Text>
        )}
      </View>

      {s.categories.length ? (
        <View className="gap-3 border-t border-line pt-3">
          <Text className="text-base font-semibold text-ink">Por categoría</Text>
          <CategoryBreakdown
            total={s.categories.reduce((sum, c) => sum + c.amount, 0)}
            categories={s.categories}
          />
        </View>
      ) : null}
    </View>
  );
}
