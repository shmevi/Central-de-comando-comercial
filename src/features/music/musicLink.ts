/**
 * Reconhece links de música colados pela pessoa (YouTube ou Spotify) e monta o endereço do player
 * incorporado. Puro: sem rede, sem DOM (testado em musicLink.test.ts).
 */
export type MusicSource =
  | { kind: 'youtube'; list?: string; video?: string }
  | { kind: 'spotify'; type: SpotifyType; id: string };

export type SpotifyType = 'playlist' | 'album' | 'track' | 'artist' | 'show' | 'episode';
const SPOTIFY_TYPES: SpotifyType[] = ['playlist', 'album', 'track', 'artist', 'show', 'episode'];

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const YT_LIST = /^[A-Za-z0-9_-]{2,64}$/;
const SP_ID = /^[A-Za-z0-9]{22}$/;

export function parseMusicLink(raw: string): MusicSource | null {
  const text = raw.trim();
  if (!text) return null;

  const sp = /^spotify:([a-z]+):([A-Za-z0-9]{22})$/.exec(text);
  if (sp && SPOTIFY_TYPES.includes(sp[1] as SpotifyType)) return { kind: 'spotify', type: sp[1] as SpotifyType, id: sp[2] };

  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');

  if (host === 'open.spotify.com' || host === 'spotify.com') {
    const parts = url.pathname.split('/').filter(Boolean).filter((p) => !/^intl-/.test(p) && p !== 'embed');
    const type = parts[0] as SpotifyType;
    const id = parts[1];
    if (SPOTIFY_TYPES.includes(type) && id && SP_ID.test(id)) return { kind: 'spotify', type, id };
    return null;
  }

  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'youtu.be') {
    const list = url.searchParams.get('list') ?? undefined;
    let video: string | undefined;
    if (host === 'youtu.be') video = url.pathname.slice(1).split('/')[0];
    else if (url.pathname === '/watch') video = url.searchParams.get('v') ?? undefined;
    else {
      const m = /^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(url.pathname);
      if (m && m[1] !== 'videoseries') video = m[1];
    }
    const okList = list && YT_LIST.test(list) ? list : undefined;
    const okVideo = video && YT_ID.test(video) ? video : undefined;
    if (!okList && !okVideo) return null;
    return { kind: 'youtube', ...(okList ? { list: okList } : {}), ...(okVideo ? { video: okVideo } : {}) };
  }
  return null;
}

/** Chave estável de um link reconhecido (evita salvar a mesma playlist duas vezes). */
export function sourceKey(s: MusicSource): string {
  return s.kind === 'spotify' ? `spotify:${s.type}:${s.id}` : `youtube:${s.list ?? ''}:${s.list ? '' : s.video ?? ''}`;
}

const SPOTIFY_LABEL: Record<SpotifyType, string> = { playlist: 'Playlist', album: 'Álbum', track: 'Música', artist: 'Artista', show: 'Podcast', episode: 'Episódio' };
export function sourceLabel(s: MusicSource): string {
  if (s.kind === 'spotify') return `${SPOTIFY_LABEL[s.type]} do Spotify`;
  return s.list ? 'Playlist do YouTube' : 'Vídeo do YouTube';
}

/** Endereço do player incorporado. `origin` = origem do app (a API de mensagens do YouTube exige). */
export function embedUrl(s: MusicSource, origin: string): string {
  if (s.kind === 'spotify') return `https://open.spotify.com/embed/${s.type}/${s.id}?utm_source=generator&theme=0`;
  const q = new URLSearchParams({ enablejsapi: '1', playsinline: '1', rel: '0', origin });
  if (s.list) q.set('list', s.list);
  const path = s.video ? s.video : 'videoseries';
  return `https://www.youtube.com/embed/${path}?${q.toString()}`;
}
