/** Formatos da tela de WhatsApp — funções puras (testadas em format.test.ts). */
import type { WaChat, WaMessage, WaMsgType } from '@/integrations/whatsapp/client';

const DAY = 86_400_000;
const startOfDay = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Hora na lista de conversas: "14:05" hoje, "Ontem", "seg." na semana, "08/12/2026" antes. */
export function chatTime(ms: number, now = Date.now()): string {
  if (!ms) return '';
  const diff = Math.round((startOfDay(now) - startOfDay(ms)) / DAY);
  if (diff <= 0) return hhmm(ms);
  if (diff === 1) return 'Ontem';
  if (diff < 7) return new Date(ms).toLocaleDateString('pt-BR', { weekday: 'short' });
  return new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Separador de dia na conversa: "Hoje", "Ontem", "segunda-feira, 8 de dezembro" (com ano se for outro ano). */
export function dayLabel(ms: number, now = Date.now()): string {
  const diff = Math.round((startOfDay(now) - startOfDay(ms)) / DAY);
  if (diff <= 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
}
export const msgTime = hhmm;
export const sameDay = (a: number, b: number) => startOfDay(a) === startOfDay(b);

/** "5581999990000" → "+55 81 99999-0000"; outros países ficam só com "+". */
export function fmtPhone(digits: string): string {
  const d = digits.replace(/\D/g, '');
  const br = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(d);
  if (br) return `+55 ${br[1]} ${br[2]}-${br[3]}`;
  return d ? `+${d}` : '';
}

/** Mesmo número? Compara os últimos 8 dígitos (ignora DDI, DDD e o 9 extra do celular). */
export function samePhone(a: string, b: string): boolean {
  const x = a.replace(/\D/g, ''), y = b.replace(/\D/g, '');
  return x.length >= 8 && y.length >= 8 && x.slice(-8) === y.slice(-8);
}

const TYPE_LABEL: Record<WaMsgType, string> = {
  text: '', image: 'Foto', video: 'Vídeo', audio: 'Áudio', document: 'Documento', sticker: 'Figurinha', location: 'Localização', contact: 'Contato', other: 'Mensagem',
};
export const typeLabel = (t: WaMsgType) => TYPE_LABEL[t];

/** Prévia da última mensagem na lista. */
export function previewOf(c: Pick<WaChat, 'lastText' | 'lastType'>): string {
  const text = pieces(c.lastText.replace(/\s+/g, ' ')).map((p) => p.v).join(''); // sem *, _ e ~ da formatação
  if (c.lastType === 'text') return text;
  const base = TYPE_LABEL[c.lastType] || 'Mensagem';
  return text ? `${base}: ${text}` : base;
}

export function initialsOf(name: string): string {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '#';
  if (/^\d/.test(w[0])) return '#';
  return (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}

/** Tom do avatar (0–5), estável por conversa. */
export function toneOf(jid: string): number {
  let h = 0;
  for (let i = 0; i < jid.length; i++) h = (h * 31 + jid.charCodeAt(i)) >>> 0;
  return h % 6;
}

/** Junta páginas sem repetir (a versão mais nova de cada mensagem vence) e mantém em ordem de horário. */
export function mergeMessages(old: WaMessage[], incoming: WaMessage[]): WaMessage[] {
  const map = new Map(old.map((m) => [m.id, m]));
  for (const m of incoming) map.set(m.id, { ...map.get(m.id), ...m });
  return [...map.values()].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
}

export type Piece = { t: 'text' | 'bold' | 'italic' | 'strike' | 'code' | 'link'; v: string };
/** Formatação do WhatsApp (*negrito*, _itálico_, ~riscado~, ```código```) e links. Sem HTML: só pedaços de texto. */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  const re = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])|```([\s\S]+?)```|\*([^*\n]+)\*|_([^_\n]+)_|~([^~\n]+)~/g;
  let last = 0;
  for (let m: RegExpExecArray | null; (m = re.exec(text)); ) {
    // Só vale como formatação quando está "solta" (não no meio de uma palavra, ex.: nome_de_arquivo).
    const before = text[m.index - 1], after = text[m.index + m[0].length];
    if (!m[1] && ((before && /[\p{L}\p{N}]/u.test(before)) || (after && /[\p{L}\p{N}]/u.test(after)))) continue;
    if (m.index > last) out.push({ t: 'text', v: text.slice(last, m.index) });
    if (m[1]) out.push({ t: 'link', v: m[1] });
    else if (m[2]) out.push({ t: 'code', v: m[2] });
    else if (m[3]) out.push({ t: 'bold', v: m[3] });
    else if (m[4]) out.push({ t: 'italic', v: m[4] });
    else if (m[5]) out.push({ t: 'strike', v: m[5] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  return out;
}

export function fmtDuration(s?: number): string {
  if (!s) return '';
  return `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
}
