import { describe, expect, it } from 'vitest';
import { embedUrl, parseMusicLink, sourceKey, sourceLabel } from './musicLink';

const SP = '37i9dQZF1DXcBWIGoYBM5M';

describe('parseMusicLink', () => {
  it('reconhece playlist do YouTube em vários formatos', () => {
    expect(parseMusicLink('https://www.youtube.com/playlist?list=PLabc123_-x')).toEqual({ kind: 'youtube', list: 'PLabc123_-x' });
    expect(parseMusicLink('youtube.com/playlist?list=PLabc123')).toEqual({ kind: 'youtube', list: 'PLabc123' });
    expect(parseMusicLink('https://music.youtube.com/playlist?list=RDCLAK5uy_k')).toEqual({ kind: 'youtube', list: 'RDCLAK5uy_k' });
    expect(parseMusicLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLx1')).toEqual({ kind: 'youtube', list: 'PLx1', video: 'dQw4w9WgXcQ' });
  });
  it('reconhece vídeo solto do YouTube', () => {
    expect(parseMusicLink('https://youtu.be/dQw4w9WgXcQ?si=abc')).toEqual({ kind: 'youtube', video: 'dQw4w9WgXcQ' });
    expect(parseMusicLink('https://m.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({ kind: 'youtube', video: 'dQw4w9WgXcQ' });
    expect(parseMusicLink('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toEqual({ kind: 'youtube', video: 'dQw4w9WgXcQ' });
  });
  it('reconhece Spotify (link, link internacional e URI)', () => {
    expect(parseMusicLink(`https://open.spotify.com/playlist/${SP}?si=xyz`)).toEqual({ kind: 'spotify', type: 'playlist', id: SP });
    expect(parseMusicLink(`https://open.spotify.com/intl-pt/album/${SP}`)).toEqual({ kind: 'spotify', type: 'album', id: SP });
    expect(parseMusicLink(`spotify:track:${SP}`)).toEqual({ kind: 'spotify', type: 'track', id: SP });
  });
  it('recusa o que não é link de música', () => {
    for (const s of ['', 'oi', 'https://example.com/playlist?list=PL1', 'https://www.youtube.com/', `https://open.spotify.com/user/${SP}`, 'javascript:alert(1)'])
      expect(parseMusicLink(s)).toBeNull();
  });
});

describe('embedUrl e rótulos', () => {
  it('monta o player do YouTube com a API de mensagens', () => {
    const u = new URL(embedUrl({ kind: 'youtube', list: 'PL1' }, 'https://app.test'));
    expect(u.origin + u.pathname).toBe('https://www.youtube.com/embed/videoseries');
    expect(u.searchParams.get('list')).toBe('PL1');
    expect(u.searchParams.get('enablejsapi')).toBe('1');
    expect(u.searchParams.get('origin')).toBe('https://app.test');
  });
  it('monta o player do Spotify', () => {
    expect(embedUrl({ kind: 'spotify', type: 'playlist', id: SP }, 'x')).toMatch(`https://open.spotify.com/embed/playlist/${SP}?`);
  });
  it('dá chave e rótulo', () => {
    expect(sourceKey({ kind: 'youtube', list: 'PL1', video: 'dQw4w9WgXcQ' })).toBe('youtube:PL1:');
    expect(sourceLabel({ kind: 'spotify', type: 'album', id: SP })).toBe('Álbum do Spotify');
    expect(sourceLabel({ kind: 'youtube', video: 'dQw4w9WgXcQ' })).toBe('Vídeo do YouTube');
  });
});
