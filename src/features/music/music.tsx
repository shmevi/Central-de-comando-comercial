import * as React from 'react';
import { embedUrl, parseMusicLink, sourceKey, sourceLabel, type MusicSource } from './musicLink';
import { uid } from '@/lib/utils';

/**
 * Música da Central: playlists do YouTube ou do Spotify tocadas num player incorporado que fica montado no AppShell,
 * então continua tocando ao trocar de tela. As playlists ficam só neste navegador (localStorage, alguns bytes):
 * nada vai para o Supabase.
 *
 * O player só é carregado depois do primeiro toque em "tocar" (economiza dados no 4G). Os botões da Central falam com
 * o player por postMessage: YouTube pela API de iframe (enablejsapi=1); Spotify pelas mensagens do embed, quando ele
 * as envia. Sem resposta do Spotify, os controles são os do próprio player, dentro do painel aberto.
 */
export interface Playlist { id: string; name: string; url: string; source: MusicSource }
interface Saved { playlists: Playlist[]; activeId: string | null; show: boolean; shuffle: boolean }
export interface NowPlaying { playing: boolean; title: string; author: string; time: number; duration: number; controllable: boolean }

const KEY = 'ccc:music';
const EMPTY: Saved = { playlists: [], activeId: null, show: true, shuffle: false };
function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!v || !Array.isArray(v.playlists)) return EMPTY;
    const playlists = (v.playlists as Playlist[]).filter((p) => p && typeof p.url === 'string' && parseMusicLink(p.url))
      .map((p) => ({ ...p, source: parseMusicLink(p.url)! }));
    return { playlists, activeId: playlists.some((p) => p.id === v.activeId) ? v.activeId : playlists[0]?.id ?? null, show: v.show !== false, shuffle: !!v.shuffle };
  } catch { return EMPTY; }
}

const IDLE: NowPlaying = { playing: false, title: '', author: '', time: 0, duration: 0, controllable: false };
const YT_ORIGIN = 'https://www.youtube.com';
const SP_ORIGIN = 'https://open.spotify.com';

interface Ctx {
  saved: Saved;
  active: Playlist | null;
  now: NowPlaying;
  loaded: boolean;
  open: boolean;
  visible: boolean;
  add: (url: string, name?: string) => Playlist | null;
  remove: (id: string) => void;
  rename: (id: string, name: string) => void;
  choose: (id: string) => void;
  setShow: (v: boolean) => void;
  setShuffle: (v: boolean) => void;
  setOpen: (v: boolean) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (sec: number) => void;
  stop: () => void;
  frameRef: React.RefObject<HTMLIFrameElement>;
  src: string | null;
  onFrameLoad: () => void;
}
const MusicCtx = React.createContext<Ctx | null>(null);
export function useMusic() {
  const c = React.useContext(MusicCtx);
  if (!c) throw new Error('useMusic fora do MusicProvider');
  return c;
}

export function MusicProvider({ children }: { children: React.ReactNode }) {
  const [saved, setSaved] = React.useState<Saved>(load);
  const [loaded, setLoaded] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [now, setNow] = React.useState<NowPlaying>(IDLE);
  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const autoplay = React.useRef(false);

  React.useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* cheio ou bloqueado */ } }, [saved]);

  const active = saved.playlists.find((p) => p.id === saved.activeId) ?? null;
  const src = loaded && active ? embedUrl(active.source, location.origin) + (autoplay.current ? '&autoplay=1' : '') : null;

  // ---- conversa com o player
  const post = React.useCallback((msg: unknown) => {
    const w = frameRef.current?.contentWindow;
    if (!w || !active) return;
    if (active.source.kind === 'youtube') w.postMessage(JSON.stringify(msg), YT_ORIGIN);
    else w.postMessage(msg, SP_ORIGIN);
  }, [active]);
  const yt = React.useCallback((func: string, args: unknown[] = []) => post({ event: 'command', func, args, id: 1, channel: 'widget' }), [post]);

  const onFrameLoad = React.useCallback(() => {
    if (active?.source.kind !== 'youtube') return;
    // O YouTube só começa a mandar o estado depois de um "listening"; repete até responder.
    let n = 0;
    const tick = () => { post({ event: 'listening', id: 1, channel: 'widget' }); if (++n < 10) t = window.setTimeout(tick, 400); };
    let t = window.setTimeout(tick, 100);
    window.setTimeout(() => window.clearTimeout(t), 5000);
  }, [active, post]);

  React.useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      if (e.origin === YT_ORIGIN || e.origin === 'https://www.youtube-nocookie.com') {
        let d: { event?: string; info?: Record<string, unknown> | number } | null = null;
        try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
        if (!d?.event) return;
        if (d.event === 'onReady' && saved.shuffle) yt('setShuffle', [true]);
        if ((d.event === 'infoDelivery' || d.event === 'initialDelivery') && d.info && typeof d.info === 'object') {
          const i = d.info as { playerState?: number; currentTime?: number; duration?: number; videoData?: { title?: string; author?: string } };
          setNow((p) => ({
            ...p, controllable: true,
            playing: i.playerState !== undefined ? i.playerState === 1 || i.playerState === 3 : p.playing,
            time: i.currentTime ?? p.time, duration: i.duration ?? p.duration,
            title: i.videoData?.title || p.title, author: i.videoData?.author || p.author,
          }));
        }
        if (d.event === 'onStateChange' && typeof d.info === 'number') setNow((p) => ({ ...p, controllable: true, playing: d!.info === 1 || d!.info === 3 }));
      } else if (e.origin === SP_ORIGIN) {
        const d = e.data as { type?: string; payload?: { isPaused?: boolean; position?: number; duration?: number } };
        if (d?.type === 'playback_update' && d.payload) {
          const pl = d.payload;
          setNow((p) => ({ ...p, controllable: true, playing: pl.isPaused === false, time: (pl.position ?? 0) / 1000, duration: (pl.duration ?? 0) / 1000 }));
        }
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [saved.shuffle, yt]);

  // Troca de playlist: zera o que estava tocando.
  React.useEffect(() => { setNow(IDLE); }, [active?.id]);

  const value: Ctx = {
    saved, active, now, loaded, open, src, frameRef, onFrameLoad,
    visible: saved.show && !!active,
    add: (url, name) => {
      const source = parseMusicLink(url);
      if (!source) return null;
      const existing = saved.playlists.find((p) => sourceKey(p.source) === sourceKey(source));
      if (existing) { setSaved((s) => ({ ...s, activeId: existing.id })); return existing; }
      const n = saved.playlists.filter((p) => p.source.kind === source.kind).length + 1;
      const pl: Playlist = { id: uid(), name: name?.trim() || `${sourceLabel(source)}${n > 1 ? ` ${n}` : ''}`, url: url.trim(), source };
      setSaved((s) => ({ ...s, playlists: [...s.playlists, pl], activeId: s.activeId ?? pl.id }));
      return pl;
    },
    remove: (id) => {
      if (saved.activeId === id) { setLoaded(false); setOpen(false); autoplay.current = false; }
      setSaved((s) => {
        const playlists = s.playlists.filter((p) => p.id !== id);
        return { ...s, playlists, activeId: s.activeId === id ? playlists[0]?.id ?? null : s.activeId };
      });
    },
    rename: (id, name) => setSaved((s) => ({ ...s, playlists: s.playlists.map((p) => (p.id === id && name.trim() ? { ...p, name: name.trim() } : p)) })),
    choose: (id) => { if (id !== saved.activeId) { autoplay.current = true; setSaved((s) => ({ ...s, activeId: id })); setLoaded(true); } },
    setShow: (show) => setSaved((s) => ({ ...s, show })),
    setShuffle: (shuffle) => { setSaved((s) => ({ ...s, shuffle })); yt('setShuffle', [shuffle]); },
    setOpen,
    toggle: () => {
      if (!loaded) { autoplay.current = true; setLoaded(true); setOpen(true); return; } // 1º toque: carrega e mostra o player
      if (!now.controllable) { setOpen(true); return; } // sem resposta do player: use os controles dele
      if (active?.source.kind === 'youtube') yt(now.playing ? 'pauseVideo' : 'playVideo');
      else post({ command: 'toggle' });
      setNow((p) => ({ ...p, playing: !p.playing }));
    },
    next: () => yt('nextVideo'),
    prev: () => yt('previousVideo'),
    seek: (sec) => { if (active?.source.kind === 'youtube') yt('seekTo', [sec, true]); else post({ command: 'seek', timestamp: sec }); setNow((p) => ({ ...p, time: sec })); },
    stop: () => { setLoaded(false); setOpen(false); setNow(IDLE); autoplay.current = false; },
  };
  return <MusicCtx.Provider value={value}>{children}</MusicCtx.Provider>;
}

export const fmtClock = (s: number) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};
