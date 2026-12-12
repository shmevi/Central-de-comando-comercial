import * as React from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ListMusic, Music2, Pause, Play, Settings2, Shuffle, SkipBack, SkipForward, Square } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtClock, useMusic } from './music';
import type { MusicSource } from './musicLink';

export function SourceBadge({ source, className }: { source: MusicSource; className?: string }) {
  const yt = source.kind === 'youtube';
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded-md px-1.5 py-px text-[9.5px] font-bold uppercase tracking-wider',
      yt ? 'bg-[#ff3b30]/15 text-[#ff6b61]' : 'bg-[#1db954]/15 text-[#3ddc78]', className)}>
      {yt ? 'YouTube' : 'Spotify'}
    </span>
  );
}

/** Botão discreto no topo (ao lado da busca). Tocando: barrinhas douradas animadas. Toque abre o player. */
export function MusicButton() {
  const m = useMusic();
  if (!m.visible || !m.active) return null;
  const { now, active } = m;
  const label = now.playing ? `Música tocando: ${now.title || active.name}. Abrir player` : `Música: ${active.name}. Abrir player`;
  return (
    <button type="button" onClick={() => m.setOpen(true)} aria-label={label} title={now.title || active.name}
      className={cn('grid h-9 w-9 place-items-center rounded-lg transition hover:bg-surface-2', m.loaded ? 'text-gold' : 'text-muted hover:text-fg')}>
      {now.playing ? <span className="eq" aria-hidden><i /><i /><i /></span> : <Music2 size={18} aria-hidden />}
    </button>
  );
}

/** Só o painel: fica montado enquanto há player carregado (a música continua ao trocar de tela). */
export function MiniPlayer() {
  return <PlayerSheet />;
}

/** Painel do player. Fica sempre montado enquanto há player carregado: fechar só esconde, a música continua. */
function PlayerSheet() {
  const m = useMusic();
  const { active, now, open } = m;
  const closeRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }));
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') m.setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => { cancelAnimationFrame(id); document.removeEventListener('keydown', onKey); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!active || (!m.loaded && !open)) return null;
  const yt = active.source.kind === 'youtube';
  const others = m.saved.playlists.filter((p) => p.id !== active.id);

  return (
    <div className={cn('fixed inset-0 z-[60]', !open && 'pointer-events-none')} aria-hidden={!open} {...(!open ? { inert: '' } : {})}>
      <div className={cn('absolute inset-0 bg-black/55 transition-opacity duration-300', open ? 'opacity-100' : 'opacity-0')} onClick={() => m.setOpen(false)} aria-hidden />
      <section role="dialog" aria-modal="true" aria-label="Player de música"
        className={cn('scrollbar-thin absolute inset-x-0 bottom-0 flex max-h-[92dvh] flex-col gap-4 overflow-y-auto overscroll-contain rounded-t-3xl border-t border-border bg-surface px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2.5 transition-transform duration-300 ease-[cubic-bezier(.2,.8,.2,1)]',
          'lg:inset-x-auto lg:bottom-4 lg:right-4 lg:w-[420px] lg:rounded-3xl lg:border',
          open ? 'translate-y-0' : 'translate-y-[110%] lg:translate-y-[calc(100%+2rem)]')}>
        <div className="mx-auto h-1.5 w-10 shrink-0 rounded-full bg-border lg:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-2">
          <button ref={closeRef} type="button" onClick={() => m.setOpen(false)} aria-label="Minimizar player" className="grid h-11 w-11 place-items-center rounded-full bg-surface-2 text-fg"><ChevronDown size={20} /></button>
          <div className="flex min-w-0 items-center gap-2 text-sm font-semibold"><SourceBadge source={active.source} /><span className="truncate">{active.name}</span></div>
          <Link to="/configuracoes?aba=musica" onClick={() => m.setOpen(false)} aria-label="Gerenciar playlists" className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"><Settings2 size={19} /></Link>
        </div>

        <div className={cn('shrink-0 overflow-hidden rounded-2xl border border-border bg-black', yt ? 'aspect-video' : 'h-[352px]')}>
          {m.src ? (
            <iframe ref={m.frameRef} key={m.src} src={m.src} onLoad={m.onFrameLoad} title={`Player: ${active.name}`} className="h-full w-full"
              allow="autoplay; encrypted-media; clipboard-write; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" loading="eager" />
          ) : (
            <button type="button" onClick={m.toggle} className="grid h-full w-full place-items-center text-sm text-muted">
              <span className="flex flex-col items-center gap-2"><span className="grid h-14 w-14 place-items-center rounded-full bg-gold-gradient on-gold"><Play size={22} fill="currentColor" /></span>Tocar {active.name}</span>
            </button>
          )}
        </div>

        {yt ? (
          <>
            <div className="min-w-0">
              <div className="truncate text-lg font-semibold">{now.title || active.name}</div>
              <div className="mt-0.5 truncate text-sm text-muted">{now.author || (m.loaded ? 'Carregando…' : 'Playlist do YouTube')}</div>
            </div>
            <div>
              <label className="sr-only" htmlFor="music-seek">Posição na música</label>
              <input id="music-seek" type="range" min={0} max={Math.max(1, Math.floor(now.duration))} step={1} value={Math.floor(now.time)} disabled={!now.controllable}
                onChange={(e) => m.seek(Number(e.target.value))} className="music-range w-full"
                style={{ '--pct': `${now.duration > 0 ? (now.time / now.duration) * 100 : 0}%` } as React.CSSProperties} />
              <div className="mt-1 flex justify-between text-xs tabular-nums text-muted"><span>{fmtClock(now.time)}</span><span>{fmtClock(now.duration)}</span></div>
            </div>
            <div className="flex items-center justify-center gap-3">
              <button type="button" onClick={() => m.setShuffle(!m.saved.shuffle)} aria-pressed={m.saved.shuffle} aria-label="Ordem aleatória"
                className={cn('grid h-11 w-11 place-items-center rounded-full', m.saved.shuffle ? 'text-gold' : 'text-muted')}><Shuffle size={19} /></button>
              <button type="button" onClick={m.prev} disabled={!now.controllable} aria-label="Anterior" className="grid h-12 w-12 place-items-center rounded-full text-fg disabled:opacity-40"><SkipBack size={24} /></button>
              <button type="button" onClick={m.toggle} aria-label={now.playing ? 'Pausar' : 'Tocar'} className="grid h-16 w-16 place-items-center rounded-full bg-gold-gradient on-gold shadow-[0_10px_28px_-10px_rgb(var(--gold-300)/.8)] active:scale-95">
                {now.playing ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" className="translate-x-0.5" />}
              </button>
              <button type="button" onClick={m.next} disabled={!now.controllable} aria-label="Próxima" className="grid h-12 w-12 place-items-center rounded-full text-fg disabled:opacity-40"><SkipForward size={24} /></button>
              <button type="button" onClick={m.stop} disabled={!m.loaded} aria-label="Parar e fechar o player" className="grid h-11 w-11 place-items-center rounded-full text-muted disabled:opacity-40"><Square size={17} /></button>
            </div>
          </>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted">Use os controles do Spotify acima. Sem login no Spotify, toca só 30 s de cada música.</p>
            <button type="button" onClick={m.stop} disabled={!m.loaded} className="net-btn"><Square size={13} />Parar</button>
          </div>
        )}

        {others.length > 0 && (
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[.14em] text-muted"><ListMusic size={13} aria-hidden />Trocar playlist</div>
            <ul className="flex flex-col gap-1.5">
              {others.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => m.choose(p.id)} className="flex w-full items-center gap-3 rounded-xl border border-border/70 bg-surface-2/60 px-3 py-2.5 text-left text-sm transition hover:border-gold-300/40">
                    <SourceBadge source={p.source} /><span className="min-w-0 flex-1 truncate">{p.name}</span><Play size={15} className="text-muted" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Link to="/configuracoes?aba=musica" onClick={() => m.setOpen(false)} className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-border text-sm font-semibold text-fg hover:bg-surface-2">
          <ListMusic size={16} className="text-gold" aria-hidden />Adicionar ou trocar playlist
        </Link>
      </section>
    </div>
  );
}
