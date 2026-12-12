import * as React from 'react';
import { Check, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { Card } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { useMusic } from './music';
import { parseMusicLink, sourceLabel } from './musicLink';
import { SourceBadge } from './MiniPlayer';

/** Configurações › Música: colar link (YouTube ou Spotify), playlists salvas e preferências do mini player. */
export function MusicSettings() {
  const m = useMusic();
  const toast = useToast();
  const [url, setUrl] = React.useState('');
  const [name, setName] = React.useState('');
  const [editing, setEditing] = React.useState<string | null>(null);
  const detected = url.trim() ? parseMusicLink(url) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const pl = m.add(url, name);
    if (!pl) { toast('Esse link não é de uma playlist do YouTube ou do Spotify.', 'erro'); return; }
    setUrl(''); setName('');
    toast(`${pl.name} salva.`);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
      <Card className="p-5">
        <h2 className="font-display text-base font-semibold tracking-wide">Adicionar playlist</h2>
        <p className="mt-1 text-xs text-muted">Cole o link de uma playlist, álbum ou vídeo. A Central reconhece se é do YouTube ou do Spotify.</p>
        <form className="mt-4 space-y-3" onSubmit={submit}>
          <div>
            <label htmlFor="music-url" className="label">Link</label>
            <input id="music-url" className={cn('field', url.trim() && (detected ? 'border-gold-300/70' : 'border-danger'))} value={url} onChange={(e) => setUrl(e.target.value)}
              inputMode="url" autoComplete="off" placeholder="https://youtube.com/playlist?list=… ou https://open.spotify.com/playlist/…" aria-describedby="music-url-hint" />
            <p id="music-url-hint" aria-live="polite" className={cn('mt-1.5 flex items-center gap-1.5 text-xs', detected ? 'text-success' : url.trim() ? 'text-danger' : 'text-muted')}>
              {detected ? <><Check size={13} aria-hidden />Reconhecido: {sourceLabel(detected)}</> : url.trim() ? 'Link não reconhecido' : 'Funciona com YouTube, YouTube Music e Spotify.'}
            </p>
          </div>
          <div>
            <label htmlFor="music-name" className="label">Nome (opcional)</label>
            <input id="music-name" className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder={detected ? sourceLabel(detected) : 'Ex.: Foco, Energia'} maxLength={60} />
          </div>
          <Button type="submit" disabled={!detected}><Plus size={16} />Salvar playlist</Button>
        </form>
      </Card>

      <Card className="p-5">
        <h2 className="font-display text-base font-semibold tracking-wide">Minhas playlists</h2>
        <p className="mt-1 text-xs text-muted">Ficam salvas só neste aparelho.</p>
        {m.saved.playlists.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-border p-4 text-sm text-muted">Nenhuma playlist ainda. Cole um link ao lado.</p>
        ) : (
          <ul className="mt-4 flex flex-col gap-2">
            {m.saved.playlists.map((p) => {
              const isActive = p.id === m.active?.id;
              return (
                <li key={p.id} className={cn('flex items-center gap-2 rounded-xl border bg-surface-2/50 py-1.5 pl-3 pr-1', isActive ? 'border-gold-300/60' : 'border-border/70')}>
                  <SourceBadge source={p.source} />
                  <div className="min-w-0 flex-1">
                    {editing === p.id ? (
                      <form onSubmit={(e) => { e.preventDefault(); setEditing(null); }}>
                        <label className="sr-only" htmlFor={`pl-${p.id}`}>Nome da playlist</label>
                        <input id={`pl-${p.id}`} autoFocus className="field h-9 py-1" defaultValue={p.name} maxLength={60}
                          onBlur={(e) => { m.rename(p.id, e.target.value); setEditing(null); }} />
                      </form>
                    ) : (
                      <>
                        <div className="truncate text-sm font-medium">{p.name}</div>
                        <div className="text-xs text-muted">{isActive ? (m.now.playing ? 'Tocando agora' : 'Selecionada') : sourceLabel(p.source)}</div>
                      </>
                    )}
                  </div>
                  <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Tocar ${p.name}`} onClick={() => { if (isActive) { if (!m.now.playing) m.toggle(); else m.setOpen(true); } else { m.choose(p.id); m.setOpen(true); } }}><Play size={16} /></Button>
                  <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Renomear ${p.name}`} onClick={() => setEditing(p.id)}><Pencil size={15} /></Button>
                  <Button variant="ghost" size="icon" className="h-10 w-10 hover:text-danger" aria-label={`Remover ${p.name}`} onClick={() => m.remove(p.id)}><Trash2 size={15} /></Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="p-5">
        <h2 className="font-display text-base font-semibold tracking-wide">Player</h2>
        <div className="mt-4 space-y-3">
          <Checkbox label="Mostrar o botão de música no topo" checked={m.saved.show} onChange={m.setShow} />
          <Checkbox label="Tocar em ordem aleatória (YouTube)" checked={m.saved.shuffle} onChange={m.setShuffle} />
        </div>
        <div className="mt-4 space-y-1.5 rounded-xl bg-surface-2/60 p-3 text-xs text-muted">
          <p><strong className="text-fg">Spotify:</strong> entre na sua conta do Spotify neste navegador para ouvir as músicas inteiras. Sem login, toca só 30 s de cada.</p>
          <p><strong className="text-fg">iPhone:</strong> a música para quando a tela bloqueia ou o app vai para segundo plano.</p>
        </div>
      </Card>
    </div>
  );
}
