import type { Camp } from './model';

/**
 * Montanha da meta: a altura do marcador é o progresso (0 = base, 1 = topo).
 * Efeitos discretos: a trilha percorrida se desenha ao abrir, o marcador sobe junto e,
 * no topo, a bandeira dourada se ergue com um brilho suave. Respeita "reduzir movimento".
 */
export function Mountain({ pct, camps = [], label, big = false, className, id }: {
  pct: number; camps?: Camp[]; label?: string; big?: boolean; className?: string; id: string;
}) {
  const w = big ? 1000 : 400, h = big ? 380 : 210;
  const P: [number, number] = [w * 0.5, h * 0.15], base = h * 0.94;
  const zig = [-0.5, 0.45, -0.45, 0.38, -0.3, 0.2, 0];
  const pts = zig.map((z, i): [number, number] => {
    const t = i / (zig.length - 1), y = base - t * (base - P[1]);
    return [P[0] + z * ((y - P[1]) / (base - P[1])) * w * 0.42, y];
  });
  const n = pts.length - 1;
  const at = (p: number): [number, number] => {
    const q = Math.max(0, Math.min(1, p)) * n, i = Math.min(n - 1, Math.floor(q)), f = q - i;
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
  };
  const d = (s: [number, number][]) => s.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const p = Math.max(0, Math.min(1, pct)), top = p >= 1;
  const done: [number, number][] = [pts[0]];
  { const q = p * n; for (let i = 1; i <= n; i++) { if (i <= q) done.push(pts[i]); else { done.push(at(p)); break; } } }
  const [cx, cy] = at(p);
  const doneLen = done.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - done[i][0], q[1] - done[i][1]), 0);
  const sc = big ? 1.5 : 1;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={className} role="img" aria-label={`Montanha da meta: ${Math.round(p * 100)}% da subida${top ? ', topo alcançado' : ''}`} style={{ display: 'block', width: '100%' }}>
      <defs>
        <linearGradient id={`sky-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={top ? '#1f1a10' : '#17171a'} /><stop offset="1" stopColor="#0e0e10" /></linearGradient>
        <linearGradient id={`lit-${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4a4336" /><stop offset=".5" stopColor="#26252a" /><stop offset="1" stopColor="#1a1a1d" /></linearGradient>
        <linearGradient id={`shade-${id}`} x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#18181b" /><stop offset="1" stopColor="#0f0f11" /></linearGradient>
        <filter id={`soft-${id}`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation={big ? 3 : 2} result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>
      <rect width={w} height={h} fill={`url(#sky-${id})`} />
      {top && <circle cx={P[0]} cy={P[1] - 18 * sc} r={46 * sc} fill="rgb(var(--gold-300))" opacity=".1" className="goal-glow" />}
      {/* cordilheira ao fundo */}
      <path d={`M0 ${h} L${w * 0.17} ${h * 0.52} L${w * 0.34} ${h}Z`} fill="#161619" />
      <path d={`M${w * 0.66} ${h} L${w * 0.85} ${h * 0.46} L${w * 1.04} ${h}Z`} fill="#161619" />
      {/* montanha: face iluminada e face na sombra dão o volume */}
      <path d={`M${w * 0.03} ${h} L${P[0]} ${P[1]} L${P[0] + w * 0.04} ${h}Z`} fill={`url(#lit-${id})`} />
      <path d={`M${P[0] + w * 0.04} ${h} L${P[0]} ${P[1]} L${w * 0.97} ${h}Z`} fill={`url(#shade-${id})`} />
      <path d={`M${P[0]} ${P[1]} L${P[0] - w * 0.045} ${P[1] + h * 0.1} L${P[0] - w * 0.012} ${P[1] + h * 0.08} L${P[0] + w * 0.005} ${P[1] + h * 0.11} L${P[0] + w * 0.04} ${P[1] + h * 0.085}Z`} fill="#d8d2c4" opacity=".28" />
      {/* trilha: o que falta tracejado; o percorrido em dourado, desenhado ao abrir */}
      <path d={d(pts)} fill="none" stroke="#45423b" strokeWidth={1.4 * sc} strokeDasharray="2 5" />
      {p > 0 && <path d={d(done)} fill="none" stroke="rgb(var(--gold-300))" strokeWidth={2.2 * sc} strokeLinecap="round" strokeLinejoin="round" className="goal-trail" style={{ ['--len' as string]: doneLen.toFixed(0) }} />}
      {camps.map((c) => { const [x, y] = at(c.pct); const ok = p >= c.pct; return (
        <g key={c.pct}><circle cx={x} cy={y} r={3.6 * sc} fill={ok ? 'rgb(var(--gold-300))' : '#141416'} stroke={ok ? 'rgb(var(--gold-300))' : '#55524c'} strokeWidth={1.2} />
          {big && Math.abs(c.pct - p) > 0.06 && <text x={x + 11} y={y + 4} fontSize="12" fill={ok ? '#cfc6b2' : '#6b675f'}>{c.name || `${Math.round(c.pct * 100)}%`}</text>}</g>
      ); })}
      {/* bandeira: cinza até o topo; dourada e erguida ao chegar */}
      <g transform={`translate(${P[0]} ${P[1]})`}>
        <path d={`M0 0 V${-24 * sc}`} stroke={top ? 'rgb(var(--gold-300))' : '#5f5b53'} strokeWidth={1.6 * sc} />
        <path d={`M0 ${-24 * sc} l${14 * sc} ${4.5 * sc} l${-14 * sc} ${4.5 * sc}z`} fill={top ? 'rgb(var(--gold-300))' : '#5f5b53'} className={top ? 'goal-flag' : undefined} />
      </g>
      {!top && (
        <g className="goal-marker" style={{ ['--x' as string]: `${cx}px`, ['--y' as string]: `${cy}px` }}>
          <circle r={7 * sc} fill="#0B0B0D" stroke="rgb(var(--gold-300))" strokeWidth={2} filter={`url(#soft-${id})`} />
          <circle r={2.6 * sc} fill="rgb(var(--gold-300))" />
          {label && <text x={13 * sc} y={4 * sc} fontSize={big ? 15 : 11} fill="#F3EFE6">{label}</text>}
        </g>
      )}
    </svg>
  );
}
