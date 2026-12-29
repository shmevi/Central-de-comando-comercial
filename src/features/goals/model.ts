/**
 * Metas pessoais (aba Metas). Funções PURAS: progresso, ritmo, acampamentos e livros.
 * Cada meta é guardada inteira, cifrada, num registro de goal_items (ver vault/crypto.ts).
 */
import { addDays } from '@/lib/time';

export type GoalType = 'valor' | 'etapas' | 'habito' | 'livros';
export type Area = 'Carreira' | 'Finanças' | 'Saúde' | 'Desenvolvimento' | 'Família' | 'Outra';
export const AREAS: Area[] = ['Carreira', 'Finanças', 'Saúde', 'Desenvolvimento', 'Família', 'Outra'];

export interface Camp { pct: number; name: string }
export interface Step { id: string; title: string; deadline: string | null; done_at: string | null }
export interface Book { id: string; title: string; author: string; pages: number | null; status: 'quero' | 'lendo' | 'lido'; started: string | null; finished: string | null; rating: number | null; review: string; quote: string }
export interface LogEntry { id: string; date: string; kind: 'avanco' | 'etapa' | 'habito' | 'livro' | 'inicio' | 'nota'; value?: number; text: string; confidence?: number | null; next?: string }
export interface Goal {
  title: string; area: Area; type: GoalType; why: string;
  created: string; deadline: string | null;
  /** valor: de start até target (pode ser decrescente, ex.: peso). unidade livre: "R$", "kg", "vendas". */
  start: number; target: number; current: number; unit: string;
  /** hábito: vezes por semana; dias feitos (yyyy-mm-dd). */
  per_week: number; days: string[];
  steps: Step[]; books: Book[]; camps: Camp[]; log: LogEntry[];
  done_at: string | null;
}

export const uid = () => (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400_000);
export const weekStart = (d: string) => { const wd = new Date(`${d}T12:00:00Z`).getUTCDay(); return addDays(d, -((wd + 6) % 7)); };

export function emptyGoal(today: string, type: GoalType = 'valor'): Goal {
  return { title: '', area: 'Finanças', type, why: '', created: today, deadline: null, start: 0, target: type === 'livros' ? 12 : 0, current: 0, unit: type === 'valor' ? 'R$' : '', per_week: 3, days: [], steps: [], books: [], camps: defaultCamps(), log: [], done_at: null };
}
export const defaultCamps = (): Camp[] => [{ pct: 0.25, name: '' }, { pct: 0.5, name: '' }, { pct: 0.75, name: '' }];

/** Total de vezes do hábito até o prazo (semanas inteiras × vezes por semana). */
export function habitTotal(g: Pick<Goal, 'created' | 'deadline' | 'per_week'>): number {
  if (!g.deadline) return g.per_week * 12;
  return Math.max(1, Math.ceil((days(g.created, g.deadline) + 1) / 7) * g.per_week);
}

/** Progresso de 0 a 1, conforme o tipo. */
export function progress(g: Goal): number {
  switch (g.type) {
    case 'valor': return g.target === g.start ? (g.current === g.target ? 1 : 0) : clamp((g.current - g.start) / (g.target - g.start));
    case 'etapas': return g.steps.length ? g.steps.filter((s) => s.done_at).length / g.steps.length : 0;
    case 'habito': return clamp(g.days.length / habitTotal(g));
    case 'livros': return g.target > 0 ? clamp(g.books.filter((b) => b.status === 'lido').length / g.target) : 0;
  }
}

/** Valor que corresponde a uma altura (para mostrar "R$ 15.000" no acampamento de 50%). */
export const valueAt = (g: Goal, pct: number) => g.start + (g.target - g.start) * pct;

export type PaceStatus = 'topo' | 'no_ritmo' | 'adiantado' | 'atencao' | 'sem_prazo' | 'inicio';
/** Ritmo: compara o progresso com o esperado para hoje (linear do início ao prazo) e projeta a chegada. */
export function pace(g: Goal, today: string): { status: PaceStatus; expected: number | null; forecast: string | null } {
  const p = progress(g);
  if (p >= 1) return { status: 'topo', expected: 1, forecast: g.done_at };
  if (!g.deadline) return { status: 'sem_prazo', expected: null, forecast: null };
  // Nas primeiras 2 semanas qualquer avanço parece "adiantado" e a previsão fica sem sentido.
  if (days(g.created, today) < 14) return { status: 'inicio', expected: null, forecast: null };
  const total = Math.max(1, days(g.created, g.deadline)), gone = clamp(days(g.created, today) / total);
  const elapsed = Math.max(1, days(g.created, today));
  const forecast = p > 0 ? addDays(g.created, Math.round(elapsed / p)) : null;
  const status: PaceStatus = p >= gone + 0.05 ? 'adiantado' : p >= gone - 0.05 ? 'no_ritmo' : 'atencao';
  return { status, expected: gone, forecast };
}
export const PACE_LABEL: Record<PaceStatus, string> = { topo: 'Topo alcançado', no_ritmo: 'No ritmo', adiantado: 'Adiantado', atencao: 'Abaixo do ritmo', sem_prazo: 'Sem prazo', inicio: 'Começando' };

/** Acampamentos já alcançados que ainda não estão no diário (para registrar "acampamento alcançado"). */
function campsReached(before: number, after: number, camps: Camp[]): Camp[] { return camps.filter((c) => before < c.pct && after >= c.pct); }

/** Aplica uma mudança e registra no diário: acampamentos e topo entram sozinhos. */
export function withLog(prev: Goal, next: Goal, entry: Omit<LogEntry, 'id'>): Goal {
  const before = progress(prev), after = progress(next);
  const log = [...next.log, { ...entry, id: uid() }];
  for (const c of campsReached(before, after, next.camps)) log.push({ id: uid(), date: entry.date, kind: 'nota', text: `Acampamento ${Math.round(c.pct * 100)}%${c.name ? ` · ${c.name}` : ''}` });
  const reached = after >= 1 && before < 1;
  if (reached) log.push({ id: uid(), date: entry.date, kind: 'nota', text: 'Topo alcançado' });
  return { ...next, log, done_at: reached ? entry.date : after >= 1 ? next.done_at : null };
}

export function addProgress(g: Goal, o: { date: string; mode: 'somar' | 'total'; value: number; text: string; confidence: number | null; next: string }): Goal {
  const current = o.mode === 'somar' ? g.current + o.value : o.value;
  const delta = current - g.current;
  return withLog(g, { ...g, current }, { date: o.date, kind: 'avanco', value: delta, text: o.text, confidence: o.confidence, next: o.next });
}

export function toggleStep(g: Goal, id: string, date: string): Goal {
  const s = g.steps.find((x) => x.id === id); if (!s) return g;
  const steps = g.steps.map((x) => (x.id === id ? { ...x, done_at: x.done_at ? null : date } : x));
  return withLog(g, { ...g, steps }, { date, kind: 'etapa', text: s.done_at ? `Etapa reaberta: ${s.title}` : `Etapa concluída: ${s.title}` });
}

export function toggleHabitDay(g: Goal, day: string): Goal {
  const has = g.days.includes(day);
  const next = { ...g, days: has ? g.days.filter((d) => d !== day) : [...g.days, day].sort() };
  return has ? { ...next, log: next.log, done_at: progress(next) >= 1 ? next.done_at : null } : withLog(g, next, { date: day, kind: 'habito', text: 'Feito' });
}

/** Vezes na semana de `day` e semanas seguidas batendo a meta (contando a última semana completa). */
export function habitWeek(g: Goal, day: string): { thisWeek: number; streak: number } {
  const ws = weekStart(day);
  const count = (start: string) => g.days.filter((d) => d >= start && d <= addDays(start, 6)).length;
  let streak = 0;
  for (let s = count(ws) >= g.per_week ? ws : addDays(ws, -7); streak < 520; s = addDays(s, -7)) { if (count(s) >= g.per_week) streak++; else break; }
  return { thisWeek: count(ws), streak };
}

export function saveBook(g: Goal, b: Book, date: string): Goal {
  const old = g.books.find((x) => x.id === b.id);
  const books = old ? g.books.map((x) => (x.id === b.id ? b : x)) : [...g.books, b];
  const justRead = b.status === 'lido' && old?.status !== 'lido';
  const next = { ...g, books };
  return justRead ? withLog(g, next, { date: b.finished ?? date, kind: 'livro', text: `Lido: ${b.title}${b.rating ? ` · nota ${b.rating}` : ''}` }) : { ...next, done_at: progress(next) >= 1 ? g.done_at : null };
}

export function bookStats(g: Goal): { read: number; reading: number; avg: number | null; pages: number } {
  const read = g.books.filter((b) => b.status === 'lido');
  const rated = read.filter((b) => b.rating);
  return { read: read.length, reading: g.books.filter((b) => b.status === 'lendo').length, avg: rated.length ? rated.reduce((s, b) => s + (b.rating ?? 0), 0) / rated.length : null, pages: read.reduce((s, b) => s + (b.pages ?? 0), 0) };
}

/** Texto da altura atual: "R$ 9.200 de R$ 30.000", "3 de 5 etapas", "55 de 96 vezes", "5 de 12 livros". */
export function heightLabel(g: Goal): string {
  const n = (v: number) => (g.unit === 'R$' ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }) : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}${g.unit ? ` ${g.unit}` : ''}`);
  switch (g.type) {
    case 'valor': return `${n(g.current)} de ${n(g.target)}`;
    case 'etapas': return `${g.steps.filter((s) => s.done_at).length} de ${g.steps.length} etapas`;
    case 'habito': return `${g.days.length} de ${habitTotal(g)} vezes`;
    case 'livros': return `${bookStats(g).read} de ${g.target} livros`;
  }
}
