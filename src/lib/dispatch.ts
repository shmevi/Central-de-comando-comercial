/**
 * Disparos por BU: custo, orçamento do mês e resumo. Funções puras (testadas em dispatch.test.ts).
 * Regra de custo: só a API oficial custa (leads × custo por lead); a Evolution API não custa nada.
 * O gasto é sempre calculado a partir dos registros — nunca gravado.
 */
import type { Dispatch, DispatchBudget, DispatchChannel, DispatchPlan } from '@/domain/types';
import { addDays, shiftMonth, weekdayOf } from '@/lib/time';

export const CHANNEL_LABEL: Record<DispatchChannel, string> = { api: 'API (com custo)', evolution: 'Evolution (sem custo)' };
export const CHANNEL_SHORT: Record<DispatchChannel, string> = { api: 'API', evolution: 'Evolution' };
export const WORKDAYS = [1, 2, 3, 4, 5] as const;

/** Mês (yyyy-mm-01) de uma data yyyy-mm-dd. */
export const monthOf = (date: string) => `${date.slice(0, 7)}-01`;

/** Gasto de um disparo. Evolution é sempre zero, mesmo que um valor tenha sido gravado por engano. */
export const costOf = (d: Pick<Dispatch, 'channel' | 'leads' | 'unit_cost'>) =>
  d.channel === 'api' ? round2(d.leads * (Number(d.unit_cost) || 0)) : 0;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Orçamento definido para a BU no mês (só o do próprio mês: orçamento não passa de um mês para o outro). */
export function budgetFor<B extends Pick<DispatchBudget, 'institution_id' | 'month' | 'budget' | 'api_cost_per_lead'>>(budgets: B[], institutionId: string, month: string): B | null {
  return budgets.find((b) => b.institution_id === institutionId && b.month === month) ?? null;
}

/**
 * Custo por lead da API para a BU no mês: o do mês; se não houver, o último definido antes (vale até ser trocado).
 * null = nunca definido.
 */
export function costPerLeadFor(budgets: Pick<DispatchBudget, 'institution_id' | 'month' | 'api_cost_per_lead'>[], institutionId: string, month: string): number | null {
  const past = budgets
    .filter((b) => b.institution_id === institutionId && b.month <= month && b.api_cost_per_lead != null)
    .sort((a, b) => b.month.localeCompare(a.month));
  return past.length ? Number(past[0].api_cost_per_lead) : null;
}

export interface MonthSummary {
  leadsApi: number; leadsEvolution: number; dispatches: number;
  spent: number;
  /** null = orçamento do mês não definido */
  budget: number | null;
  remaining: number | null;
  /** 0–1+ (pode passar de 1 quando estoura); null sem orçamento */
  used: number | null;
  costPerLead: number | null;
  /** Quantos leads ainda cabem no orçamento pela API (null sem orçamento ou sem custo). */
  leadsLeft: number | null;
  status: 'sem_orcamento' | 'ok' | 'atencao' | 'estourado';
}

/** Resumo do mês de uma BU (ou de várias, somando, quando `institutionIds` tem mais de uma). */
export function monthSummary(dispatches: Pick<Dispatch, 'institution_id' | 'date' | 'channel' | 'leads' | 'unit_cost'>[],
  budgets: Pick<DispatchBudget, 'institution_id' | 'month' | 'budget' | 'api_cost_per_lead'>[], institutionIds: string[], month: string): MonthSummary {
  const ids = new Set(institutionIds);
  const ds = dispatches.filter((d) => ids.has(d.institution_id) && monthOf(d.date) === month);
  const spent = round2(ds.reduce((s, d) => s + costOf(d), 0));
  const defined = institutionIds.map((i) => budgetFor(budgets, i, month)?.budget).filter((v): v is number => v != null).map(Number);
  const budget = defined.length ? round2(defined.reduce((s, v) => s + v, 0)) : null;
  const costPerLead = institutionIds.length === 1 ? costPerLeadFor(budgets, institutionIds[0], month) : null;
  const remaining = budget == null ? null : round2(budget - spent);
  const used = budget == null ? null : budget === 0 ? (spent > 0 ? Infinity : 0) : spent / budget;
  return {
    leadsApi: ds.filter((d) => d.channel === 'api').reduce((s, d) => s + d.leads, 0),
    leadsEvolution: ds.filter((d) => d.channel === 'evolution').reduce((s, d) => s + d.leads, 0),
    dispatches: ds.length,
    spent, budget, remaining, used, costPerLead,
    leadsLeft: remaining == null || !costPerLead ? null : Math.max(0, Math.floor(remaining / costPerLead + 1e-9)),
    status: used == null ? 'sem_orcamento' : used > 1 ? 'estourado' : used >= 0.8 ? 'atencao' : 'ok',
  };
}

/** Itens da rotina previstos para a data (dias úteis; fim de semana não tem rotina), em ordem de horário. */
export function plansFor(plans: DispatchPlan[], date: string): DispatchPlan[] {
  const wd = weekdayOf(date);
  return plans.filter((p) => p.active && p.weekday === wd)
    .sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.title.localeCompare(b.title, 'pt-BR'));
}

/** Leads digitados: inteiro ≥ 0. Vazio → null; inválido → NaN. Aceita "1.200". */
export function parseLeads(s: string): number | null {
  const t = s.replace(/\s/g, '').replace(/\./g, '');
  if (!t) return null;
  if (!/^\d+$/.test(t)) return NaN;
  const n = Number(t);
  return n <= 10_000_000 ? n : NaN;
}

/** Valor em R$ com até 4 casas ("0,035", "R$ 1.500,00", "0.35"). Vazio → null; inválido → NaN. */
export function parseMoney(s: string, decimals = 4): number | null {
  const t = s.replace(/R\$\s?/i, '').replace(/\s/g, '').trim();
  if (!t) return null;
  const normalized = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t;
  if (!new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`).test(normalized)) return NaN;
  return Number(normalized);
}

const BRL4 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 4 });
/** Custo por lead (até 4 casas: R$ 0,035). */
export const fmtUnit = (v: number | null | undefined) => (v == null ? '—' : BRL4.format(v).replace(/ /g, ' '));

/* ------------------------------------------------------------------ séries para os gráficos */

type D = Pick<Dispatch, 'institution_id' | 'date' | 'channel' | 'leads' | 'unit_cost'>;
type B = Pick<DispatchBudget, 'institution_id' | 'month' | 'budget' | 'api_cost_per_lead'>;

export interface DayPoint {
  date: string; day: number; workday: boolean;
  api: number; evolution: number; spent: number;
  /** Gasto acumulado até o dia; null nos dias que ainda não chegaram (o gráfico para em hoje). */
  cumulative: number | null;
}

/** Todos os dias do mês (1 → último), com leads por canal, gasto do dia e gasto acumulado até `today`. */
export function dailySeries(dispatches: D[], institutionIds: string[], month: string, today: string): DayPoint[] {
  const ids = new Set(institutionIds);
  const out: DayPoint[] = [];
  let cum = 0;
  for (let date = month; date.slice(0, 7) === month.slice(0, 7); date = addDays(date, 1)) {
    const ds = dispatches.filter((d) => d.date === date && ids.has(d.institution_id));
    const spent = round2(ds.reduce((s, d) => s + costOf(d), 0));
    cum = round2(cum + spent);
    const wd = weekdayOf(date);
    out.push({
      date, day: Number(date.slice(8, 10)), workday: wd >= 1 && wd <= 5,
      api: ds.filter((d) => d.channel === 'api').reduce((s, d) => s + d.leads, 0),
      evolution: ds.filter((d) => d.channel === 'evolution').reduce((s, d) => s + d.leads, 0),
      spent, cumulative: date <= today ? cum : null,
    });
  }
  return out;
}

/**
 * Projeção do gasto no fim do mês: média por dia útil já passado (até hoje) × dias úteis do mês.
 * null quando o mês ainda não começou ou nenhum dia útil passou. Mês que já acabou: o próprio gasto.
 */
export function projectMonth(series: DayPoint[], today: string): number | null {
  if (!series.length || today < series[0].date) return null;
  const spent = series.reduce((s, p) => s + p.spent, 0);
  if (today >= series[series.length - 1].date) return round2(spent);
  const passed = series.filter((p) => p.workday && p.date <= today).length;
  const total = series.filter((p) => p.workday).length;
  return passed ? round2((spent / passed) * total) : null;
}

export interface MonthPoint { month: string; spent: number; budget: number | null; leadsApi: number; leadsEvolution: number }

/** Os últimos `n` meses terminando em `month` (mais antigo primeiro). */
export function monthlySeries(dispatches: D[], budgets: B[], institutionIds: string[], month: string, n = 6): MonthPoint[] {
  return Array.from({ length: n }, (_, i) => {
    const m = shiftMonth(month, i - (n - 1));
    const s = monthSummary(dispatches, budgets, institutionIds, m);
    return { month: m, spent: s.spent, budget: s.budget, leadsApi: s.leadsApi, leadsEvolution: s.leadsEvolution };
  });
}
