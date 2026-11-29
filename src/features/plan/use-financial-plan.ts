import { useMemo } from 'react';

import { useAccounts } from '@/features/accounts/api';
import { useCreditCardStatements } from '@/features/accounts/statements';
import { usePaymentCoverage } from '@/features/accounts/use-payment-coverage';
import { useBudgets } from '@/features/budgets/api';
import { useGoals } from '@/features/goals/api';
import { computeGoalProgress } from '@/features/goals/progress';
import { useIncomeProfile } from '@/features/income/api';
import { today } from '@/lib/date';

import {
  computeFinancialPlan,
  pickEmergencyFund,
  type PlanCard,
  type PlanGoal,
  type PlanInput,
} from './plan';

/**
 * Your plan month by month: income, MSI, budgets and the phases they pay for.
 * Savings outside the accounts you pay with (e.g. an investment account) start
 * the suggested emergency fund.
 */
export function useFinancialPlan() {
  const accounts = useAccounts();
  const statements = useCreditCardStatements();
  const { coverage, isPending: coveragePending } = usePaymentCoverage();
  const income = useIncomeProfile();
  const budgets = useBudgets();
  const goals = useGoals();
  const now = today();

  const plan = useMemo(() => {
    const accountList = accounts.data ?? [];
    const statementDays = new Map(accountList.map((a) => [a.id, a.statement_day]));

    const cards: PlanCard[] = accountList
      .filter((a) => a.type === 'credit_card')
      .map((a) => ({
        accountId: a.id,
        name: a.name,
        debt: Math.max(0, -a.balance),
        msiPending: statements.statements[a.id]?.msiPending ?? 0,
      }));

    const expenses: PlanInput['expenses'] = (statements.cardTransactions ?? [])
      .filter((t) => t.kind === 'expense' && t.installment_months)
      .map((t) => ({
        kind: t.kind,
        amount: t.amount,
        category: t.category ?? null,
        occurred_on: t.occurred_on,
        installment_months: t.installment_months,
        account_id: t.account_id,
        account: { statement_day: statementDays.get(t.account_id) ?? null },
      }));

    const activeGoals: PlanGoal[] = (goals.data ?? []).flatMap((g) => {
      if (g.completed_at) return [];
      const progress = computeGoalProgress(g, g.contributions, now);
      if (progress.reached) return [];
      return [
        {
          id: g.id,
          name: g.name,
          target: g.target_amount,
          saved: progress.saved,
          targetDate: g.target_date,
        },
      ];
    });

    const savings = coverage.funds.reduce(
      (sum, f) => (f.type === 'investment' && !f.included ? sum + Math.max(0, f.balance) : sum),
      0,
    );
    const budgetList = (budgets.data ?? []).map((b) => ({
      category: b.category,
      amount: b.amount,
    }));
    const picked = pickEmergencyFund(activeGoals, budgetList, savings);

    return computeFinancialPlan({
      today: now,
      income: income.data ?? null,
      budgets: budgetList,
      expenses,
      cards,
      available: coverage.available,
      emergency: picked.emergency,
      goals: picked.goals,
    });
  }, [
    accounts.data,
    statements.statements,
    statements.cardTransactions,
    goals.data,
    budgets.data,
    income.data,
    coverage.funds,
    coverage.available,
    now,
  ]);

  return {
    plan,
    hasIncome: income.data != null,
    /** False while the income profile loads, so the prompt to add one isn't shown. */
    incomeKnown: income.isSuccess,
    hasBudgets: (budgets.data ?? []).length > 0,
    isPending:
      accounts.isPending ||
      statements.isPending ||
      coveragePending ||
      income.isPending ||
      budgets.isPending ||
      goals.isPending,
    isRefetching: accounts.isRefetching || budgets.isRefetching || goals.isRefetching,
    error: accounts.error ?? statements.error ?? budgets.error ?? goals.error ?? null,
    refetch: () => {
      accounts.refetch();
      statements.refetch();
      income.refetch();
      budgets.refetch();
      goals.refetch();
    },
  };
}
