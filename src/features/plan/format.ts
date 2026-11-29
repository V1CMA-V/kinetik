import { formatTargetMonth } from '@/features/goals/format';
import { monthRange } from '@/lib/date';

import type { PlanPhase } from './plan';

/** Short label of an allocation's phase in the month list. */
export function phaseShortName(phase: Pick<PlanPhase, 'kind' | 'name'>) {
  if (phase.kind === 'debt') return 'Deuda';
  if (phase.kind === 'emergency') return 'Fondo';
  return phase.name;
}

/** "Libre de deuda con intereses en feb 2027", "Llegas en oct 2027"… */
export function phaseOutcome(phase: PlanPhase) {
  if (phase.doneAlready) {
    return phase.kind === 'debt' ? 'Sin deuda con intereses' : 'Ya lo tienes';
  }
  if (!phase.doneMonth) return 'Más de 3 años al ritmo actual';
  const month = formatTargetMonth(phase.doneMonth);
  if (phase.kind === 'debt') return `Libre de deuda con intereses en ${month}`;
  if (phase.kind === 'emergency') return `Fondo listo en ${month}`;
  return `Llegas en ${month}`;
}

/** Whether a goal is reached by its own target date (`null` without one or not reached). */
export function onTimeForTarget(phase: PlanPhase): boolean | null {
  if (!phase.targetDate || phase.doneAlready || !phase.doneMonth) return null;
  return phase.doneMonth <= monthRange(phase.targetDate).start;
}
