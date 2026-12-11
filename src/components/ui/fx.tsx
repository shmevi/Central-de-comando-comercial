import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Efeitos visuais discretos. Todos respeitam "reduzir movimento" do sistema: sem animação, mostram o estado final.
 * - CountUp: o número sobe até o valor (e anima de novo quando o valor muda).
 * - Ring: anel de progresso (ex.: 2 de 3 registrados).
 * - Sparkline: linha mínima de tendência, sem eixos.
 * - Confetti: chuva curta de confete dourado (rotina do dia completa).
 * - useCardGlow: borda dos cartões acende perto do ponteiro (só em aparelhos com mouse).
 */

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Número que sobe até `value`. O texto final fica disponível para leitores de tela desde o início. */
export function CountUp({ value, format, duration = 900 }: { value: number; format: (n: number) => string; duration?: number }) {
  const [shown, setShown] = React.useState(() => (prefersReducedMotion() ? value : 0));
  const from = React.useRef(shown);
  React.useEffect(() => {
    if (prefersReducedMotion() || typeof requestAnimationFrame === 'undefined') { setShown(value); from.current = value; return; }
    const start = from.current; const t0 = performance.now(); let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / duration); const e = 1 - Math.pow(1 - k, 3);
      const v = start + (value - start) * e; setShown(v); from.current = v;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  const done = Math.abs(shown - value) < 1e-9;
  return (
    <>
      <span aria-hidden={!done || undefined} className={done ? undefined : 'tabular-nums'}>{format(done ? value : Number.isInteger(value) ? Math.round(shown) : shown)}</span>
      {!done && <span className="sr-only">{format(value)}</span>}
    </>
  );
}

/** Anel de progresso (0–1). */
export function Ring({ value, size = 40, stroke = 5, label, children }: { value: number; size?: number; stroke?: number; label: string; children?: React.ReactNode }) {
  const r = (size - stroke) / 2; const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  const [shown, setShown] = React.useState(prefersReducedMotion() ? v : 0);
  React.useEffect(() => { const id = requestAnimationFrame(() => setShown(v)); return () => cancelAnimationFrame(id); }, [v]);
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-surface-3" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round"
          className={v >= 1 ? 'stroke-success' : 'stroke-gold-300'} strokeDasharray={c} strokeDashoffset={c * (1 - shown)}
          style={{ transition: 'stroke-dashoffset .9s cubic-bezier(.2,.8,.2,1)' }} />
      </svg>
      {children && <span className="absolute inset-0 grid place-items-center text-[10px] font-semibold tabular-nums" aria-hidden>{children}</span>}
    </span>
  );
}

/** Linha de tendência mínima. `values` nulos são ignorados (ex.: dias futuros). */
export function Sparkline({ values, className, label }: { values: (number | null)[]; className?: string; label: string }) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  if (pts.length < 2) return null;
  // Só o trecho com dados (ex.: até hoje) ocupa a largura toda.
  const first = pts[0][0], n = Math.max(1, pts[pts.length - 1][0] - first);
  const W = 120, H = 30;
  const max = Math.max(...pts.map((p) => p[1]), 1);
  const xy = pts.map(([i, v]) => [((i - first) / n) * W, H - 2 - (v / max) * (H - 4)] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${xy[xy.length - 1][0].toFixed(1)},${H} L${xy[0][0].toFixed(1)},${H} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={cn('fx-draw', className)} role="img" aria-label={label}>
      <path d={area} className="fill-gold-300/10" />
      <path d={line} className="fill-none stroke-gold-300" strokeWidth={1.6} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const CONFETTI_COLORS = ['rgb(var(--gold-100))', 'rgb(var(--gold-300))', 'rgb(var(--gold-700))', 'rgb(var(--fg))'];

/** Confete dourado por ~2 s. Mude `burst` (ex.: um contador) para disparar. Fica por cima do pai (que deve ser relative). */
export function Confetti({ burst }: { burst: number }) {
  const [pieces, setPieces] = React.useState<{ id: number; left: number; dx: number; r: number; delay: number; color: string }[]>([]);
  React.useEffect(() => {
    if (!burst || prefersReducedMotion()) return;
    setPieces(Array.from({ length: 48 }, (_, i) => ({
      id: burst * 100 + i, left: Math.random() * 100, dx: Math.random() * 120 - 60, r: Math.random() * 720 - 360,
      delay: Math.random() * 0.35, color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    })));
    const t = setTimeout(() => setPieces([]), 2300);
    return () => clearTimeout(t);
  }, [burst]);
  if (!pieces.length) return null;
  return (
    <div className="fx-confetti" aria-hidden>
      {pieces.map((p) => (
        <i key={p.id} style={{ left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}s`, ['--dx' as string]: `${p.dx}px`, ['--r' as string]: `${p.r}deg` }} />
      ))}
    </div>
  );
}

/** Uma escuta só, no documento: guarda a posição do ponteiro no cartão sob ele (a borda acende ali via CSS). */
export function useCardGlow() {
  React.useEffect(() => {
    if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    let raf = 0; let last: PointerEvent | null = null;
    const apply = () => {
      raf = 0; if (!last) return;
      const el = (last.target as Element | null)?.closest?.('.card') as HTMLElement | null;
      if (!el) return;
      const b = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${last.clientX - b.left}px`);
      el.style.setProperty('--my', `${last.clientY - b.top}px`);
    };
    const onMove = (e: PointerEvent) => { last = e; if (!raf) raf = requestAnimationFrame(apply); };
    document.addEventListener('pointermove', onMove, { passive: true });
    return () => { document.removeEventListener('pointermove', onMove); if (raf) cancelAnimationFrame(raf); };
  }, []);
}
