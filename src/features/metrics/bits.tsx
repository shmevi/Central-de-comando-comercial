import { ArrowDown, ArrowUp } from 'lucide-react';
import { colorVars } from '@/components/ui/misc';
import { fmtBRL, fmtInt } from '@/lib/metrics';
import { initials } from '@/lib/people';
import { MONTHS } from '@/lib/time';
import { cn } from '@/lib/utils';

/** Peças pequenas compartilhadas pelas visões "Por pessoa" e "Time" da aba Números. */

export const monthName = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];
export const monthLong = (m: string) => `${monthName(m).replace(/^./, (c) => c.toUpperCase())} de ${m.slice(0, 4)}`;
export const monthShort = (m: string) => monthName(m).slice(0, 3);
export const monthFull = (m: string) => `${monthShort(m)}/${m.slice(0, 4)}`;
/** R$ curto para cartões e eixos: "R$ 22,6 mil". */
export const brlShort = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : Math.abs(v) >= 10000 ? `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : fmtBRL(v));
export const brlK = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : Math.abs(v) >= 1000 ? `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : fmtBRL(v));
export const int0 = (v: number | null | undefined) => (v == null ? '—' : fmtInt(Math.round(v)));
export const pp = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} p.p.`;

export function PersonAvatar({ name, color, size = 40, className }: { name: string; color?: string | null; size?: number; className?: string }) {
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center rounded-full font-bold', color ? 'avatar-color' : 'bg-surface-3 text-gold', className)}
      style={{ width: size, height: size, fontSize: size * 0.34, ...(color ? colorVars(color) : {}) }}>
      {initials(name)}
    </span>
  );
}

/**
 * Diferença entre `cur` e `ref` com seta e cor (subir é bom em todos os números desta aba).
 * `fmt` formata o tamanho da diferença; diferença que some na formatação vira "igual".
 */
export function Diff({ cur, base, fmt, what }: { cur: number | null | undefined; base: number | null | undefined; fmt: (v: number) => string; what: string }) {
  if (cur == null || base == null || !Number.isFinite(cur) || !Number.isFinite(base)) return <span className="text-muted">—</span>;
  const d = cur - base;
  if (fmt(Math.abs(d)) === fmt(0)) return <span className="text-muted">igual</span>;
  const up = d > 0;
  return (
    <span className={cn('inline-flex items-center gap-0.5 whitespace-nowrap font-semibold tabular-nums', up ? 'text-success' : 'text-danger')}>
      {up ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden />}{fmt(Math.abs(d))}
      <span className="sr-only"> {up ? 'acima' : 'abaixo'} {what}</span>
    </span>
  );
}
