/**
 * Chat do Diário de bordo: entende frases soltas e decide o tipo de cada uma, sem IA e sem custo.
 * Regras simples e previsíveis; o usuário sempre pode trocar o tipo depois de gravado.
 */
import type { ReportEntryKind } from '@/domain/types';
import { addDays } from '@/lib/time';

export interface Parsed { kind: ReportEntryKind; text: string; date: string }
export type Command = { cmd: 'desfazer' } | { cmd: 'resumo'; scope: 'hoje' | 'semana' } | { cmd: 'ajuda' };

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const RULES: [ReportEntryKind, RegExp][] = [
  ['prioridade', /\b(proxima semana|semana que vem|prioridade|foco da semana|focar (em|no|na)|para a semana)\b/],
  ['pendencia', /\b(pendente|pendencia|falt(a|ou|am)|retornar|dar retorno|ligar (para|pro|pra)|cobrar|preciso|precisa(mos)?|tenho que|temos que|aguardando|esperando|amanha|nao (deu|consegui|conseguimos|fechou)|ficou (para|pra)|lembrar de|verificar|conferir|enviar|mandar)\b/],
  ['conquista', /\b(fech(amos|ei|ou|aram)|matricul(a|as|amos|ei|ou|aram)|bat(emos|i|eu|eram) (a )?meta|meta batida|vend(emos|i|eu|eram)|contrat(o|os|amos|ei|ou)|conquist|ganh(amos|ei|ou)|assin(amos|ei|ou|aram)|recorde|superamos|consegui(mos)?|aprovad)/],
  ['destaque', /\b(destaque|parabens|mandou bem|mandaram bem|se destac|excelente|elogi|arrasou|top demais|nota 10)\b/],
];
const LABEL_RE = /^(conquistas?|destaques?|pendencias?|prioridades?|anotac(ao|oes)|notas?)\s*[:—–-]\s*/;
const LABEL_KIND: Record<string, ReportEntryKind> = { conquista: 'conquista', destaque: 'destaque', pendencia: 'pendencia', prioridade: 'prioridade', anotacao: 'anotacao', nota: 'anotacao' };

/** Tipo pela frase. Prefixo explícito ("pendência: ...") manda; senão, regras por palavra-chave. */
export function kindOf(sentence: string): { kind: ReportEntryKind; text: string } {
  const n = norm(sentence.trim());
  const m = LABEL_RE.exec(n);
  if (m) {
    const key = m[1].replace(/s$/, '').replace(/oe$/, 'ao');
    const k = LABEL_KIND[key.startsWith('anotac') ? 'anotacao' : key] ?? 'anotacao';
    return { kind: k, text: sentence.trim().slice(m[0].length) };
  }
  for (const [k, re] of RULES) if (re.test(n)) return { kind: k, text: sentence.trim() };
  return { kind: 'anotacao', text: sentence.trim() };
}

const DAYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
/** "ontem", "anteontem", "na sexta" → data passada; senão `today`. */
export function dateOf(sentence: string, today: string): string {
  const n = norm(sentence);
  if (/\banteontem\b/.test(n)) return addDays(today, -2);
  if (/\bontem\b/.test(n)) return addDays(today, -1);
  // Dia da semana só conta no começo da frase ("na sexta vendemos 2"); "leads de sexta" não muda a data.
  const m = /^(?:(?:hoje|ok|e)\s*,?\s*)?(?:(?:na|no|nesta|neste)\s+)?(?:(?:ultima|ultimo|passada|passado)\s+)?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(-feira)?\b/.exec(n.trim());
  if (m && !/\b(proxima|que vem)\b/.test(n)) {
    const target = DAYS.indexOf(m[1]);
    const wd = new Date(`${today}T12:00:00Z`).getUTCDay();
    const back = (wd - target + 7) % 7;
    return addDays(today, -back);
  }
  return today;
}

/** Tira muletas do começo ("anota aí que", "hoje", "registra:") e põe a primeira letra maiúscula. */
export function tidy(s: string): string {
  let t = s.trim().replace(/^(ok[,.]?\s+)?(anota(r)?|registra(r)?|coloca|bota|salva)(\s+a[ií])?\s*(que\b|:)?\s*/i, '')
    .replace(/^(hoje|ontem|anteontem)\s*[,:-]?\s+(?=\S)/i, (w) => (/hoje/i.test(w) ? '' : w))
    .replace(/[\s.;]+$/, '');
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return t.slice(0, 4000);
}

/** Quebra a mensagem em frases (linhas, ponto, ponto e vírgula) e interpreta cada uma. */
export function interpret(message: string, today: string): Parsed[] {
  const parts = message.split(/\r?\n|(?<=[.!?])\s+|;\s*/).map((s) => s.replace(/^\s*(?:[-•–*]|\d+[.)])\s*/, '').trim()).filter((s) => s.length > 2);
  return parts.map((p) => {
    const { kind, text } = kindOf(p);
    const t = tidy(text);
    return { kind, text: t, date: dateOf(p, today) };
  }).filter((x) => x.text.length > 1);
}

export function commandOf(message: string): Command | null {
  const n = norm(message.trim()).replace(/[!?.]+$/, '');
  if (/^(desfaz(er)?|desfazer o ultimo|apaga(r)? o ultimo|apaga(r)? isso|cancela(r)?|errei)$/.test(n)) return { cmd: 'desfazer' };
  if (/^(resumo|resumo (de )?hoje|como foi (o dia|hoje)|o que (eu )?(registrei|anotei)( hoje)?)$/.test(n)) return { cmd: 'resumo', scope: 'hoje' };
  if (/^(resumo (da )?semana|como foi a semana|semana)$/.test(n)) return { cmd: 'resumo', scope: 'semana' };
  if (/^(ajuda|help|\?|como (funciona|usa))$/.test(n)) return { cmd: 'ajuda' };
  return null;
}
