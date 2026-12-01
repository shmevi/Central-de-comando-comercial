/**
 * Ligações por vendedor — cálculos PUROS (sem banco, sem React).
 *
 * - Só o número de ligações de cada DIA é digitado; soma do mês, média, ritmo e "bateu a meta" são calculados aqui.
 * - Dia útil = segunda a sexta. Dia sem registro não vira zero: só não entra na soma.
 * - Meta do mês: a definida para o mês; se não houver, vale a última definida antes (e a tela avisa que é herdada).
 */
import type { CallGoal, PersonCall } from '@/domain/types';
import { addDays, isWeekend } from '@/lib/time';

/** 'yyyy-mm-01' → todas as datas do mês. */
export function monthDates(month: string): string[] {
  const out: string[] = [];
  for (let d = month; d.slice(0, 7) === month.slice(0, 7); d = addDays(d, 1)) out.push(d);
  return out;
}
export const workdays = (month: string) => monthDates(month).filter((d) => !isWeekend(d));

/** Meta que vale para o mês: a do próprio mês ou a última anterior (herdada). */
export function goalFor(goals: Pick<CallGoal, 'person_id' | 'institution_id' | 'month' | 'goal'>[], personId: string, institutionId: string, month: string) {
  const mine = goals.filter((g) => g.person_id === personId && g.institution_id === institutionId && g.month <= month).sort((a, b) => b.month.localeCompare(a.month));
  const g = mine[0];
  return g ? { goal: g.goal, inherited: g.month !== month, from: g.month } : null;
}

export type CallStatus = 'sem_meta' | 'batida' | 'no_ritmo' | 'abaixo' | 'nao_batida';

export interface CallSummary {
  total: number;
  /** Dias com registro no mês. */
  daysWithRecord: number;
  goal: number | null;
  pct: number | null;
  /** Dias úteis do mês e quantos já passaram (até ontem; hoje conta se já houver registro de hoje). */
  workdays: number;
  elapsed: number;
  /** Média por dia útil que já passou. */
  avgPerWorkday: number | null;
  /** Quanto deveria ter até agora para chegar na meta no ritmo certo. */
  expectedSoFar: number | null;
  remaining: number | null;
  /** Ligações por dia útil que faltam para bater a meta (dias úteis a partir de hoje, ou amanhã se hoje já foi registrado). */
  perDayNeeded: number | null;
  status: CallStatus;
  closed: boolean;
}

/** Resumo do mês de um vendedor (ou da equipe: passe a soma das metas e todos os registros). */
export function callSummary(calls: Pick<PersonCall, 'date' | 'calls'>[], goal: number | null, month: string, today: string): CallSummary {
  const ym = month.slice(0, 7);
  const list = calls.filter((c) => c.date.slice(0, 7) === ym);
  const total = list.reduce((s, c) => s + c.calls, 0);
  const days = new Set(list.map((c) => c.date));
  const wd = workdays(month);
  const closed = ym < today.slice(0, 7);
  const future = ym > today.slice(0, 7);
  const elapsed = closed ? wd.length : future ? 0 : wd.filter((d) => d < today || (d === today && days.has(today))).length;
  const left = closed || future ? (future ? wd.length : 0) : wd.length - elapsed;
  const g = goal && goal > 0 ? goal : null;
  const expectedSoFar = g != null && wd.length ? Math.round((g * elapsed) / wd.length) : null;
  const remaining = g != null ? Math.max(0, g - total) : null;
  let status: CallStatus = 'sem_meta';
  if (g != null) status = total >= g ? 'batida' : closed ? 'nao_batida' : total >= (expectedSoFar ?? 0) ? 'no_ritmo' : 'abaixo';
  return {
    total, daysWithRecord: days.size, goal: g, pct: g != null ? total / g : null,
    workdays: wd.length, elapsed, avgPerWorkday: elapsed ? total / elapsed : null,
    expectedSoFar, remaining, perDayNeeded: remaining != null && remaining > 0 && left > 0 ? Math.ceil(remaining / left) : null,
    status, closed,
  };
}

export const STATUS_LABEL: Record<CallStatus, string> = {
  sem_meta: 'Sem meta', batida: 'Meta batida', no_ritmo: 'No ritmo', abaixo: 'Abaixo do ritmo', nao_batida: 'Meta não batida',
};

/** Texto digitado → número de ligações; vazio → null; inválido → NaN. */
export function parseCalls(s: string): number | null {
  const t = s.trim().replace(/\./g, '');
  if (!t) return null;
  return /^\d{1,5}$/.test(t) ? Number(t) : NaN;
}
