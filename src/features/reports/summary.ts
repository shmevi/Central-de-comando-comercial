/**
 * Relatórios › Resumo: o relatório que se monta sozinho. Funções PURAS (sem banco, sem React).
 *
 * - Período: dia, semana (seg–dom), mês ou os últimos 3/6/12 meses até o mês escolhido.
 *   Sempre comparado com o período anterior do mesmo tamanho.
 * - Vendas são lançadas por mês: em "dia" e "semana" o resumo mostra o mês da data (e compara com o mês anterior).
 * - Meta de ligações e orçamento de disparos são mensais: só aparecem nos períodos de mês em diante.
 * - Nada vazio vira zero: sem dado → null ("—" na tela).
 */
import type { CallGoal, Dispatch, DispatchBudget, EntityMap, Feedback, Interview, Meeting, PersonCall, PersonMetric, ReportEntry, Training } from '@/domain/types';
import { addMonths, fmtBRL, fmtPct, monthKey } from '@/lib/metrics';
import { lastMonths, teamPeriod, type TeamPeriod } from '@/lib/numbers';
import { goalFor } from '@/lib/calls';
import { budgetFor, costOf } from '@/lib/dispatch';
import { addDays, MONTHS, startOfWeek, toMin } from '@/lib/time';

export type PeriodKind = 'dia' | 'semana' | 'mes' | '3m' | '6m' | '12m';
export const PERIODS: { value: PeriodKind; label: string }[] = [
  { value: 'dia', label: 'Dia' }, { value: 'semana', label: 'Semana' }, { value: 'mes', label: 'Mês' },
  { value: '3m', label: '3M' }, { value: '6m', label: '6M' }, { value: '12m', label: '12M' },
];
const SPAN: Record<'mes' | '3m' | '6m' | '12m', number> = { mes: 1, '3m': 3, '6m': 6, '12m': 12 };

export interface Range {
  kind: PeriodKind;
  start: string; end: string;
  /** Meses das vendas (lançadas por mês). */
  months: string[];
  /** true = período mensal (mês, 3, 6, 12): metas e orçamentos mensais valem. */
  monthly: boolean;
  label: string;
}

const mName = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
const mShort = (m: string) => `${mName(m).slice(0, 3)}/${m.slice(2, 4)}`;
const dShort = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const monthEnd = (m: string) => addDays(addMonths(m, 1), -1);

/** Período atual e o anterior do mesmo tamanho. `date` = qualquer dia dentro do período. */
export function periodRanges(kind: PeriodKind, date: string): { cur: Range; prev: Range } {
  if (kind === 'dia') {
    const mk = (d: string): Range => ({ kind, start: d, end: d, months: [monthKey(d)], monthly: false, label: `${dShort(d)}/${d.slice(0, 4)}` });
    return { cur: mk(date), prev: mk(addDays(date, -1)) };
  }
  if (kind === 'semana') {
    const mk = (s: string): Range => ({ kind, start: s, end: addDays(s, 6), months: [monthKey(addDays(s, 6))], monthly: false, label: `${dShort(s)} a ${dShort(addDays(s, 6))}` });
    const s = startOfWeek(date);
    return { cur: mk(s), prev: mk(addDays(s, -7)) };
  }
  const n = SPAN[kind];
  const mk = (endMonth: string): Range => {
    const months = lastMonths(endMonth, n);
    const label = n === 1 ? `${mName(endMonth)} de ${endMonth.slice(0, 4)}` : `${mShort(months[0])} a ${mShort(endMonth)}`;
    return { kind, start: months[0], end: monthEnd(endMonth), months, monthly: true, label };
  };
  const end = monthKey(date);
  return { cur: mk(end), prev: mk(addMonths(end, -n)) };
}

/** Anda um período para trás (-1) ou para frente (+1) a partir de `date`. */
export function shiftPeriod(kind: PeriodKind, date: string, dir: 1 | -1): string {
  if (kind === 'dia') return addDays(date, dir);
  if (kind === 'semana') return addDays(date, 7 * dir);
  return addMonths(monthKey(date), SPAN[kind] * dir);
}

export interface Summary {
  sales: TeamPeriod | null;
  calls: { done: number | null; goal: number | null };
  dispatch: { leads: number | null; spent: number | null; budget: number | null };
  meetings: { count: number; actionsOpen: number; actionsLate: number };
  trainings: { count: number; present: number };
  feedbacks: number;
  interviews: number;
  routine: { doneMin: number; plannedMin: number } | null;
  entries: { conquista: ReportEntry[]; destaque: ReportEntry[]; pendencia: ReportEntry[]; anotacao: ReportEntry[]; prioridade: ReportEntry[] };
}

export interface SummaryData {
  person_metrics: PersonMetric[]; person_calls: PersonCall[]; call_goals: CallGoal[];
  dispatches: Dispatch[]; dispatch_budgets: DispatchBudget[];
  meetings: Meeting[]; trainings: Training[]; feedbacks: Feedback[]; interviews: Interview[];
  routine_blocks: EntityMap['routine_blocks'][]; report_entries: ReportEntry[];
}
type Match = (id: string | null) => boolean;

/** Segunda-feira seguinte ao período (onde ficam as "prioridades da próxima semana"). */
export const nextMondayAfter = (r: Range, today: string) => addDays(startOfWeek(r.end < today ? r.end : today), 7);

export function buildSummary(data: SummaryData, r: Range, today: string, match: Match): Summary {
  const inR = (d: string | null | undefined) => !!d && d >= r.start && d <= r.end && d <= today;
  const own = (id: string | null) => !id || match(id);

  const sales = teamPeriod(data.person_metrics.filter((e) => match(e.institution_id)), r.months);

  const calls = data.person_calls.filter((c) => match(c.institution_id) && inR(c.date));
  let goal: number | null = null;
  if (r.monthly) {
    const pairs = new Set([...data.call_goals, ...data.person_calls].filter((x) => match(x.institution_id)).map((x) => `${x.person_id}|${x.institution_id}`));
    for (const m of r.months) for (const p of pairs) {
      const [pid, iid] = p.split('|'); const g = goalFor(data.call_goals, pid, iid, m);
      if (g) goal = (goal ?? 0) + g.goal;
    }
  }

  const disp = data.dispatches.filter((d) => match(d.institution_id) && inR(d.date));
  let budget: number | null = null;
  if (r.monthly) {
    const insts = new Set(data.dispatch_budgets.filter((b) => match(b.institution_id)).map((b) => b.institution_id));
    for (const m of r.months) for (const i of insts) { const b = budgetFor(data.dispatch_budgets, i, m); if (b?.budget != null) budget = (budget ?? 0) + b.budget; }
  }

  const meetings = data.meetings.filter((m) => own(m.institution_id) && inR(m.date));
  const actions = meetings.flatMap((m) => m.actions);
  const trainings = data.trainings.filter((t) => own(t.institution_id) && inR(t.date));

  const blocks = data.routine_blocks.filter((b) => inR(b.date) && !b.is_break);
  const mins = (bs: typeof blocks) => bs.reduce((s, b) => s + toMin(b.end) - toMin(b.start), 0);

  const nextMon = nextMondayAfter(r, today);
  const ents = data.report_entries.filter((e) => own(e.institution_id)).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const kindIn = (k: ReportEntry['kind']) => ents.filter((e) => e.kind === k && e.date >= r.start && e.date <= r.end);

  return {
    sales,
    calls: { done: calls.length ? calls.reduce((s, c) => s + c.calls, 0) : null, goal },
    dispatch: {
      leads: disp.length ? disp.reduce((s, d) => s + d.leads, 0) : null,
      spent: disp.length ? disp.reduce((s, d) => s + costOf(d), 0) : null,
      budget,
    },
    meetings: { count: meetings.length, actionsOpen: actions.filter((a) => !a.done).length, actionsLate: actions.filter((a) => !a.done && !!a.deadline && a.deadline < today).length },
    trainings: { count: trainings.length, present: trainings.reduce((s, t) => s + t.attendees.filter((a) => a.present).length, 0) },
    feedbacks: data.feedbacks.filter((f) => own(f.institution_id) && inR(f.date)).length,
    interviews: data.interviews.filter((i) => own(i.institution_id) && inR(i.date) && i.attendance !== 'faltou' && i.attendance !== 'recusada').length,
    routine: blocks.length ? { doneMin: mins(blocks.filter((b) => b.status === 'concluido')), plannedMin: mins(blocks) } : null,
    entries: {
      conquista: kindIn('conquista'), destaque: kindIn('destaque'), pendencia: kindIn('pendencia'), anotacao: kindIn('anotacao'),
      prioridade: ents.filter((e) => e.kind === 'prioridade' && e.date > r.start && e.date <= nextMon),
    },
  };
}

// ------------------------------------------------------------------ leitura automática
export type Tone = 'bom' | 'atencao' | 'info';
export interface Reading { tone: Tone; text: string }

const pct1 = (v: number) => Math.abs(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const pp1 = (v: number) => Math.abs(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const int = (v: number) => Math.round(v).toLocaleString('pt-BR');

/** Frases geradas só a partir dos números (nada de opinião). No máximo 5, as mais importantes primeiro. */
export function readings(cur: Summary, prev: Summary, r: Range): Reading[] {
  const out: Reading[] = [];
  const vs = r.monthly && r.months.length > 1 ? `dos ${r.months.length} meses anteriores` : 'do mês anterior';
  const a = cur.sales, b = prev.sales;
  if (a?.sum.revenue != null && b?.sum.revenue != null && b.sum.revenue > 0) {
    const d = a.sum.revenue / b.sum.revenue - 1;
    if (Math.abs(d) >= 0.005) out.push({ tone: d > 0 ? 'bom' : 'atencao', text: `Faturamento ${pct1(d)}% ${d > 0 ? 'acima' : 'abaixo'} ${vs} (${fmtBRL(a.sum.revenue)}).` });
  }
  if (a?.conversion != null && b?.conversion != null) {
    const d = a.conversion - b.conversion;
    if (Math.abs(d) >= 0.002) out.push({ tone: d > 0 ? 'bom' : 'atencao', text: `Conversão ${d > 0 ? 'subiu' : 'caiu'} ${pp1(d)} p.p. (agora ${fmtPct(a.conversion)}).` });
  }
  if (cur.calls.goal && cur.calls.done != null) {
    const p = cur.calls.done / cur.calls.goal;
    out.push({ tone: p >= 1 ? 'bom' : 'info', text: p >= 1 ? `Meta de ligações batida: ${int(cur.calls.done)} de ${int(cur.calls.goal)}.` : `Ligações em ${Math.round(p * 100)}% da meta (${int(cur.calls.done)} de ${int(cur.calls.goal)}).` });
  }
  if (cur.meetings.actionsLate) out.push({ tone: 'atencao', text: `${cur.meetings.actionsLate} ${cur.meetings.actionsLate === 1 ? 'ação de reunião atrasada' : 'ações de reunião atrasadas'}.` });
  if (cur.dispatch.budget && cur.dispatch.spent != null) {
    const p = cur.dispatch.spent / cur.dispatch.budget;
    if (p > 1) out.push({ tone: 'atencao', text: `Disparos passaram do orçamento: ${fmtBRL(cur.dispatch.spent)} de ${fmtBRL(cur.dispatch.budget)}.` });
    else if (p >= 0.8) out.push({ tone: 'info', text: `Disparos já usaram ${Math.round(p * 100)}% do orçamento.` });
  }
  if (cur.entries.conquista.length) out.push({ tone: 'bom', text: `${cur.entries.conquista.length} ${cur.entries.conquista.length === 1 ? 'conquista registrada' : 'conquistas registradas'} no período.` });
  return out.slice(0, 5);
}

// ------------------------------------------------------------------ texto para WhatsApp e linhas de exportação
const dur = (m: number) => `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;

export function whatsappText(s: Summary, read: Reading[], r: Range, scope: string): string {
  const L: string[] = [];
  L.push(`*Relatório comercial · ${r.label}*`);
  if (scope) L.push(`_${scope}_`);
  L.push('');
  if (s.sales) {
    L.push(`*Vendas${r.monthly ? '' : ` (${mName(r.months[0])})`}*`);
    if (s.sales.sum.revenue != null) L.push(`• Faturamento: ${fmtBRL(s.sales.sum.revenue)}`);
    L.push(`• Vendas: ${int(s.sales.sum.sales)} de ${int(s.sales.sum.leads)} leads (${fmtPct(s.sales.conversion)})`);
    if (s.sales.ticket != null) L.push(`• Ticket médio: ${fmtBRL(s.sales.ticket)}`);
    L.push('');
  }
  const ops: string[] = [];
  if (s.calls.done != null) ops.push(`• Ligações: ${int(s.calls.done)}${s.calls.goal ? ` de ${int(s.calls.goal)} (meta)` : ''}`);
  if (s.dispatch.leads != null) ops.push(`• Disparos: ${int(s.dispatch.leads)} leads${s.dispatch.spent ? ` · ${fmtBRL(s.dispatch.spent)}` : ''}`);
  if (s.meetings.count) ops.push(`• Reuniões: ${s.meetings.count}${s.meetings.actionsOpen ? ` · ${s.meetings.actionsOpen} ações abertas` : ''}`);
  if (s.trainings.count) ops.push(`• Treinamentos: ${s.trainings.count}`);
  if (s.feedbacks) ops.push(`• Feedbacks: ${s.feedbacks}`);
  if (s.interviews) ops.push(`• Entrevistas: ${s.interviews}`);
  if (ops.length) { L.push('*Operação*', ...ops, ''); }
  if (read.length) { L.push('*Leitura*', ...read.map((x) => `• ${x.text}`), ''); }
  const list = (t: string, es: ReportEntry[]) => { if (es.length) L.push(`*${t}*`, ...es.map((e) => `• ${e.text}`), ''); };
  list('Conquistas', s.entries.conquista); list('Destaques', s.entries.destaque); list('Pendências', s.entries.pendencia); list('Prioridades da próxima semana', s.entries.prioridade);
  return L.join('\n').trim();
}

export type Row = { section: string; item: string; detail?: string; value?: number | string | null };
export const SUMMARY_SECTIONS = ['Vendas', 'Operação', 'Leitura do período', 'Conquistas', 'Destaques', 'Pendências', 'Prioridades da próxima semana', 'Anotações'];

export function summaryRows(s: Summary, read: Reading[]): Row[] {
  const rows: Row[] = [];
  const v = (section: string, item: string, value: Row['value'], detail?: string) => rows.push({ section, item, value, detail });
  v('Vendas', 'Faturamento', s.sales?.sum.revenue != null ? fmtBRL(s.sales.sum.revenue) : null);
  v('Vendas', 'Vendas', s.sales ? s.sales.sum.sales : null);
  v('Vendas', 'Leads', s.sales ? s.sales.sum.leads : null);
  v('Vendas', 'Conversão', s.sales?.conversion != null ? fmtPct(s.sales.conversion) : null);
  v('Vendas', 'Ticket médio', s.sales?.ticket != null ? fmtBRL(s.sales.ticket) : null);
  v('Operação', 'Ligações', s.calls.done, s.calls.goal ? `meta ${int(s.calls.goal)}` : undefined);
  v('Operação', 'Leads disparados', s.dispatch.leads, s.dispatch.spent != null ? `gasto ${fmtBRL(s.dispatch.spent)}${s.dispatch.budget ? ` de ${fmtBRL(s.dispatch.budget)}` : ''}` : undefined);
  v('Operação', 'Reuniões', s.meetings.count, `${s.meetings.actionsOpen} ações abertas, ${s.meetings.actionsLate} atrasadas`);
  v('Operação', 'Treinamentos', s.trainings.count);
  v('Operação', 'Feedbacks', s.feedbacks);
  v('Operação', 'Entrevistas', s.interviews);
  v('Operação', 'Rotina concluída', s.routine ? dur(s.routine.doneMin) : null, s.routine ? `de ${dur(s.routine.plannedMin)} planejadas` : undefined);
  read.forEach((x) => rows.push({ section: 'Leitura do período', item: x.text }));
  s.entries.conquista.forEach((e) => rows.push({ section: 'Conquistas', item: e.text, detail: e.date }));
  s.entries.destaque.forEach((e) => rows.push({ section: 'Destaques', item: e.text, detail: e.date }));
  s.entries.pendencia.forEach((e) => rows.push({ section: 'Pendências', item: e.text, detail: e.date }));
  s.entries.prioridade.forEach((e) => rows.push({ section: 'Prioridades da próxima semana', item: e.text }));
  s.entries.anotacao.forEach((e) => rows.push({ section: 'Anotações', item: e.text, detail: e.date }));
  return rows;
}
