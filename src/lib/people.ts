/**
 * Apresentação das pessoas da equipe — funções PURAS (sem banco, sem React).
 * - displayName / displayRole: só mudam a EXIBIÇÃO ("julia prado" → "Julia Prado"); o cadastro fica como foi digitado.
 * - readableColor: cor de texto legível (contraste ≥ 4,5:1) a partir da cor da BU, no tema escuro e no claro.
 * - personMonth / feedbackState: números do mês e situação do feedback de uma pessoa.
 */
import type { Feedback, PersonMetric } from '@/domain/types';
import { addMonths, conversion, totals, type MonthTotals } from '@/lib/metrics';

const LOWER = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du', 'del', 'van', 'von']);

/** "julia  prado da silva" → "Julia Prado da Silva". Palavras em CAIXA ALTA (siglas) ficam como estão. */
export function displayName(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).map((w, i) => {
    if (w.length > 1 && w === w.toUpperCase() && /\p{L}/u.test(w)) return w; // sigla
    const lw = w.toLocaleLowerCase('pt-BR');
    if (i > 0 && LOWER.has(lw)) return lw;
    return lw.replace(/^\p{L}/u, (c) => c.toLocaleUpperCase('pt-BR')).replace(/-(\p{L})/gu, (_, c: string) => `-${c.toLocaleUpperCase('pt-BR')}`);
  }).join(' ');
}

/** "vendedor unicive" → "Vendedor UNICIVE": primeira letra maiúscula e siglas conhecidas (ex.: nomes das BUs) em caixa alta. */
export function displayRole(role: string, acronyms: string[] = []): string {
  let r = role.trim().replace(/\s+/g, ' ');
  if (!r) return r;
  for (const a of acronyms) {
    if (a.length < 2 || a !== a.toUpperCase()) continue;
    r = r.replace(new RegExp(`(^|[^\\p{L}])(${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?=$|[^\\p{L}])`, 'giu'), (_, pre: string) => `${pre}${a}`);
  }
  return r.replace(/^\p{L}/u, (c) => c.toLocaleUpperCase('pt-BR'));
}

/** Iniciais para o avatar (até 2 letras). */
export const initials = (name: string) => displayName(name).split(' ').filter((w) => !LOWER.has(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

// ------------------------------------------------------------------ cor legível
function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}
const lin = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: [number, number, number]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export function contrast(a: [number, number, number], b: [number, number, number]) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const toHex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

const SURFACE_DARK: [number, number, number] = [20, 20, 22];   // --surface (escuro)
const SURFACE_LIGHT: [number, number, number] = [255, 255, 255]; // --surface (claro)

/**
 * Cor de texto legível derivada de `hex`: clareia (tema escuro) ou escurece (tema claro) só o necessário
 * para chegar a 4,5:1 sobre a superfície. Cor inválida → null.
 */
export function readableColor(hex: string, theme: 'dark' | 'light', min = 4.5): string | null {
  const c = parseHex(hex);
  if (!c) return null;
  const bg = theme === 'dark' ? SURFACE_DARK : SURFACE_LIGHT;
  const target = theme === 'dark' ? 255 : 0;
  for (let w = 0; w <= 1.0001; w += 0.05) {
    const m = c.map((v) => v + (target - v) * w) as [number, number, number];
    if (contrast(m, bg) >= min) return toHex(m);
  }
  return toHex([target, target, target]);
}

// ------------------------------------------------------------------ números do mês
export interface PersonMonth {
  /** Mês mostrado: o atual, ou o anterior se o atual ainda não tem lançamento. */
  month: string;
  cur: MonthTotals | null;
  prev: MonthTotals | null;
  conversion: number | null;
}

/** Números da pessoa no mês atual (ou no anterior, se o atual ainda está vazio) e o mês de comparação. */
export function personMonth(entries: Pick<PersonMetric, 'month' | 'leads' | 'enrollments' | 'revenue'>[], currentMonth: string): PersonMonth {
  let month = currentMonth;
  let cur = totals(entries, month);
  if (!cur) { const p = totals(entries, addMonths(month, -1)); if (p) { month = addMonths(month, -1); cur = p; } }
  return { month, cur, prev: totals(entries, addMonths(month, -1)), conversion: conversion(cur) };
}

// ------------------------------------------------------------------ feedback
export type FeedbackState = 'sem' | 'aberto' | 'em_acompanhamento' | 'concluido' | 'atrasado';
/** Sem conversa há mais que isso: aparece em laranja. */
export const FEEDBACK_STALE_DAYS = 45;

/** Última conversa: a data do feedback ou da revisão mais recente dele. */
const lastTouch = (f: Pick<Feedback, 'date'> & { reviews?: { at: string }[] }) =>
  [f.date, ...(f.reviews ?? []).map((r) => r.at.slice(0, 10))].sort().at(-1)!;

/** Situação do feedback mais recente da pessoa. Mais de 45 dias sem conversa → "atrasado". */
export function feedbackState(list: (Pick<Feedback, 'date' | 'status'> & { reviews?: { at: string }[] })[], today: string): { state: FeedbackState; days: number | null } {
  const last = [...list].sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!last) return { state: 'sem', days: null };
  const touch = list.map(lastTouch).sort().at(-1)!;
  const days = Math.max(0, Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${touch}T12:00:00Z`)) / 86400000));
  return { state: days > FEEDBACK_STALE_DAYS ? 'atrasado' : last.status, days };
}
