import * as React from 'react';
import { flushSync } from 'react-dom';

/** Só no celular/tablet: no desktop o menu é a barra lateral fixa. */
const MOBILE = '(max-width: 1023.98px)';
/** Faixa da borda esquerda (px) onde o gesto de abrir começa. */
const EDGE = 24;
/** Velocidade (px/ms) que decide abrir/fechar mesmo sem passar da metade. */
const FLING = 0.35;
/** Duração da animação (igual ao CSS .shell-push / .drawer). */
const MS = 320;

const drawerWidth = () => Math.min(window.innerWidth * 0.78, 320);
const clamp = (v: number) => Math.min(1, Math.max(0, v));

type Drag = { mode: 'pending' | 'drag' | 'none'; x0: number; y0: number; p0: number; x: number; t: number; vx: number };

/**
 * Menu lateral que empurra a tela (estilo app nativo).
 * - `--p` (0→1) no elemento raiz guia tudo pelo CSS: conteúdo vai para a direita, menu entra por baixo.
 * - Enquanto o menu está aberto/arrastando, a camada do conteúdo vira `fixed` e guarda a posição de rolagem
 *   (`--sy`); ao fechar, volta ao fluxo normal e a rolagem é restaurada no mesmo quadro.
 * - Abre pelo botão ou arrastando da borda esquerda; fecha tocando no conteúdo, arrastando para a esquerda ou Esc.
 */
export function usePushDrawer(rootRef: React.RefObject<HTMLElement>, pushRef: React.RefObject<HTMLElement>) {
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const p = React.useRef(0);
  const activeRef = React.useRef(false);
  const savedY = React.useRef(0);
  const closeTimer = React.useRef(0);
  const returnFocus = React.useRef<HTMLElement | null>(null);

  const setP = React.useCallback((v: number) => { p.current = v; rootRef.current?.style.setProperty('--p', v.toFixed(4)); }, [rootRef]);

  const activate = React.useCallback(() => {
    window.clearTimeout(closeTimer.current);
    if (activeRef.current) return;
    savedY.current = window.scrollY;
    rootRef.current?.style.setProperty('--sy', String(savedY.current));
    activeRef.current = true;
    flushSync(() => setActive(true));
  }, [rootRef]);

  const settleClosed = React.useCallback(() => {
    window.clearTimeout(closeTimer.current);
    if (p.current > 0 || !activeRef.current) return;
    activeRef.current = false;
    setActive(false);
  }, []);

  const show = React.useCallback(() => {
    if (!window.matchMedia(MOBILE).matches) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    activate();
    setOpen(true);
    requestAnimationFrame(() => setP(1)); // um quadro em p=0 para a transição partir do lugar
  }, [activate, setP]);

  const hide = React.useCallback(() => {
    setOpen(false);
    setP(0);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(settleClosed, MS + 80); // reserva, se o transitionend não vier
  }, [setP, settleClosed]);

  // Fim da animação de fechar: conteúdo volta ao fluxo normal.
  React.useEffect(() => {
    const el = pushRef.current; if (!el) return;
    const end = (e: TransitionEvent) => { if (e.target === el && e.propertyName === 'transform' && p.current === 0) settleClosed(); };
    el.addEventListener('transitionend', end);
    return () => el.removeEventListener('transitionend', end);
  }, [pushRef, settleClosed]);

  // Restaura a rolagem antes de pintar (sem salto visível).
  const wasActive = React.useRef(false);
  React.useLayoutEffect(() => {
    if (wasActive.current && !active) window.scrollTo({ top: savedY.current, behavior: 'instant' as ScrollBehavior });
    wasActive.current = active;
  }, [active]);

  // Esc fecha; foco volta para quem abriu.
  React.useEffect(() => {
    if (open) return;
    const el = returnFocus.current; returnFocus.current = null;
    if (el && document.contains(el) && el !== document.body) el.focus({ preventScroll: true });
  }, [open]);
  React.useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [open, hide]);

  // Saiu do celular (girou o tablet, janela maior): fecha sem animação.
  React.useEffect(() => {
    const mq = window.matchMedia(MOBILE);
    const change = () => { if (!mq.matches && activeRef.current) { setOpen(false); setP(0); settleClosed(); } };
    mq.addEventListener('change', change);
    return () => mq.removeEventListener('change', change);
  }, [setP, settleClosed]);

  // Gesto: arrastar da borda esquerda abre; com o menu aberto, arrastar para a esquerda fecha.
  const openRef = React.useRef(open); openRef.current = open;
  React.useEffect(() => {
    let d: Drag | null = null;
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !window.matchMedia(MOBILE).matches) { d = null; return; }
      const t = e.touches[0];
      const inShell = pushRef.current?.contains(e.target as Node) || rootRef.current?.querySelector('.drawer')?.contains(e.target as Node);
      if (openRef.current ? !inShell : !(t.clientX <= EDGE && pushRef.current?.contains(e.target as Node))) { d = null; return; }
      d = { mode: 'pending', x0: t.clientX, y0: t.clientY, p0: p.current, x: t.clientX, t: e.timeStamp, vx: 0 };
    };
    const move = (e: TouchEvent) => {
      if (!d || d.mode === 'none') return;
      const t = e.touches[0]; const dx = t.clientX - d.x0; const dy = t.clientY - d.y0;
      if (d.mode === 'pending') {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        const horizontal = Math.abs(dx) > Math.abs(dy) * 1.2 && (openRef.current ? dx < 0 : dx > 0);
        if (!horizontal) { d.mode = 'none'; return; }
        d.mode = 'drag';
        if (!openRef.current) returnFocus.current = document.activeElement as HTMLElement | null;
        activate();
        setDragging(true);
      }
      e.preventDefault(); // é um arrasto do menu: não rola a página
      const dt = Math.max(1, e.timeStamp - d.t);
      d.vx = 0.8 * ((t.clientX - d.x) / dt) + 0.2 * d.vx; d.x = t.clientX; d.t = e.timeStamp;
      setP(clamp(d.p0 + dx / drawerWidth()));
    };
    const end = () => {
      if (!d || d.mode !== 'drag') { d = null; return; }
      const v = d.vx; d = null;
      setDragging(false);
      const toOpen = v > FLING ? true : v < -FLING ? false : p.current > 0.5;
      if (toOpen) { setOpen(true); setP(1); } else hide();
    };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
    return () => {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', end);
    };
  }, [activate, hide, pushRef, rootRef, setP]);

  React.useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  return { open, active, dragging, show, hide };
}
