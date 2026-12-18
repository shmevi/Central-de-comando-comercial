/**
 * Aba Feedbacks: filtros e agrupamentos. Funções PURAS.
 */
import type { Feedback } from '@/domain/types';
import { addDays, fmtDate, MONTHS, WEEKDAYS } from '@/lib/time';
import { feedbackItems } from './feedbackText';

export type FbStatus = Feedback['status'];
export type StatusFilter = 'todos' | FbStatus;
export type PeriodFilter = 'tudo' | '30' | '90' | 'ano';
export const STATUS_LABEL: Record<FbStatus, string> = { aberto: 'Aberto', em_acompanhamento: 'Em acompanhamento', concluido: 'Concluído' };

export function inPeriod(f: Pick<Feedback, 'date'>, p: PeriodFilter, today: string): boolean {
  if (p === 'tudo') return true;
  if (p === 'ano') return f.date.slice(0, 4) === today.slice(0, 4);
  return f.date >= addDays(today, -Number(p) + 1) && f.date <= today;
}

/** Contagem por status (para os botões de filtro). */
export function statusCounts(list: Pick<Feedback, 'status'>[]): Record<StatusFilter, number> {
  const c = { todos: list.length, aberto: 0, em_acompanhamento: 0, concluido: 0 };
  for (const f of list) c[f.status]++;
  return c;
}

/** Agrupa por pessoa: o grupo com o feedback mais recente vem primeiro; dentro, do mais novo ao mais antigo. */
export function byPerson<T extends Pick<Feedback, 'person_id' | 'date' | 'created_at'>>(list: T[]): { person_id: string; items: T[] }[] {
  const m = new Map<string, T[]>();
  for (const f of [...list].sort(newest)) (m.get(f.person_id) ?? m.set(f.person_id, []).get(f.person_id)!).push(f);
  return [...m.entries()].map(([person_id, items]) => ({ person_id, items }));
}

/** Agrupa por dia (mais recente primeiro), com rótulo "Hoje", "Ontem" ou "seg, 14/12". */
export function byDay<T extends Pick<Feedback, 'date' | 'created_at'>>(list: T[], today: string): { date: string; label: string; items: T[] }[] {
  const m = new Map<string, T[]>();
  for (const f of [...list].sort(newest)) (m.get(f.date) ?? m.set(f.date, []).get(f.date)!).push(f);
  return [...m.entries()].map(([date, items]) => ({ date, label: dayLabel(date, today), items }));
}

export function dayLabel(date: string, today: string): string {
  if (date === today) return 'Hoje';
  if (date === addDays(today, -1)) return 'Ontem';
  const wd = WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()].slice(0, 3).toLowerCase();
  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  return sameYear ? `${wd}, ${fmtDate(date).slice(0, 5)}` : `${MONTHS[Number(date.slice(5, 7)) - 1]} de ${date.slice(0, 4)} · ${fmtDate(date)}`;
}

/** Resumo curto para o cartão fechado: "3 positivos · 7 a desenvolver · sem plano de ação". */
export function feedbackSummary(f: Pick<Feedback, 'positives' | 'to_develop' | 'action_plan'>): string {
  const n = (s: string) => feedbackItems(s).length;
  const p = n(f.positives), d = n(f.to_develop), a = n(f.action_plan);
  const parts: string[] = [];
  if (p) parts.push(`${p} ${p === 1 ? 'positivo' : 'positivos'}`);
  if (d) parts.push(`${d} a desenvolver`);
  parts.push(a ? `${a} ${a === 1 ? 'ação no plano' : 'ações no plano'}` : 'sem plano de ação');
  return parts.join(' · ');
}

const newest = (a: Pick<Feedback, 'date' | 'created_at'>, b: Pick<Feedback, 'date' | 'created_at'>) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at);
