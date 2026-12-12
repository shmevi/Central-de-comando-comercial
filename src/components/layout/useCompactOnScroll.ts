import * as React from 'react';

/** Até aqui (px do topo) a barra fica sempre cheia. */
const TOP = 56;
/** Quanto é preciso rolar, sem mudar de sentido, para trocar de estado (evita piscar). */
const DOWN = 28;
const UP = 14;

type St = { el: EventTarget | null; last: number; acc: number; compact: boolean; raf: number; pending: EventTarget | null };

/** Posição e limite de rolagem do container (a página ou um painel com rolagem própria). */
function metrics(t: EventTarget): { y: number; max: number } {
  if (t === document) return { y: window.scrollY, max: document.documentElement.scrollHeight - window.innerHeight };
  const el = t as HTMLElement;
  return { y: el.scrollTop, max: el.scrollHeight - el.clientHeight };
}

/** Só conta a rolagem da página ou de um container grande do conteúdo (não listas pequenas, menus, diálogos). */
function isMainScroller(t: EventTarget | null): t is EventTarget {
  if (t === document) return true;
  if (!(t instanceof HTMLElement)) return false;
  return t.clientHeight >= window.innerHeight * 0.5 && !!t.closest('#conteudo') && !t.closest('[role="dialog"]');
}

/**
 * Barra inferior compacta enquanto a pessoa rola para baixo; volta a ficar cheia ao rolar para cima ou perto do topo.
 * Escuta a rolagem de qualquer container (captura), então funciona com a página e com telas que rolam por dentro.
 * Telas que não rolam nunca disparam o estado compacto. `paused`: fica cheia e ignora a rolagem (ex.: menu aberto).
 */
export function useCompactOnScroll(paused: boolean, resetKey: string) {
  const [compact, setCompact] = React.useState(false);
  const st = React.useRef<St>({ el: null, last: 0, acc: 0, compact: false, raf: 0, pending: null });
  const set = React.useCallback((v: boolean) => { st.current.compact = v; setCompact(v); }, []);

  // Troca de tela ou menu abriu/fechou: barra cheia e nova referência de posição.
  React.useEffect(() => { const s = st.current; s.el = null; s.acc = 0; set(false); }, [resetKey, paused, set]);

  React.useEffect(() => {
    if (paused) return;
    const s = st.current;
    const tick = () => {
      s.raf = 0;
      const t = s.pending; if (!t) return;
      const { y, max } = metrics(t);
      if (s.el !== t) { s.el = t; s.last = y; s.acc = 0; return; }
      const dy = y - s.last; s.last = y;
      if (y <= TOP) { s.acc = 0; if (s.compact) set(false); return; }
      if (y >= max - 2 && dy < 0) return; // "quique" no fim da página (iOS) não conta como subir
      if (dy === 0) return;
      if ((dy > 0) !== (s.acc > 0)) s.acc = 0; // mudou de sentido: recomeça a contar
      s.acc += dy;
      if (!s.compact && s.acc > DOWN) set(true);
      else if (s.compact && s.acc < -UP) set(false);
    };
    const onScroll = (e: Event) => {
      const t = e.target === document.documentElement || e.target === document.body ? document : e.target;
      if (!isMainScroller(t)) return;
      s.pending = t;
      if (!s.raf) s.raf = requestAnimationFrame(tick);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => { document.removeEventListener('scroll', onScroll, { capture: true }); if (s.raf) cancelAnimationFrame(s.raf); s.raf = 0; };
  }, [paused, set]);

  return { compact, expand: React.useCallback(() => set(false), [set]) };
}
