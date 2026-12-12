import * as React from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowLeft, Download, FileText, Image as ImageIcon, MapPin, Mic, Paperclip, Play, RefreshCw, RotateCcw, SendHorizontal, Trash2, UserRound, X, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import type { WaChat, WaMessage, WaMsgType } from '@/integrations/whatsapp/client';
import { dayLabel, fmtDuration, fmtPhone, mergeMessages, msgTime, sameDay, typeLabel } from './format';
import { fileToBase64, getWhatsapp, loadMedia, RichText, Ticks, WaAvatar } from './parts';

const MAX_FILE = 8 * 1024 * 1024;
type Head = Pick<WaChat, 'jid' | 'name' | 'phone' | 'isGroup' | 'unread'>;
export type Activity = Pick<WaChat, 'lastAt' | 'lastText' | 'lastFromMe' | 'lastType'>;

export function Conversation({ chat, tick, onBack, onActivity, onRead, person, className }: {
  chat: Head; tick: number; onBack: () => void; onActivity: (a: Activity) => void; onRead: () => void;
  person?: { id: string; name: string } | null; className?: string;
}) {
  const wa = getWhatsapp();
  const toast = useToast();
  const { jid } = chat;
  const [msgs, setMsgs] = React.useState<WaMessage[]>([]);
  const [page, setPage] = React.useState(1);
  const [pages, setPages] = React.useState(1);
  const [status, setStatus] = React.useState<'loading' | 'ok' | 'error'>('loading');
  const [error, setError] = React.useState('');
  const [olderBusy, setOlderBusy] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [lightbox, setLightbox] = React.useState<{ url: string; name: string } | null>(null);
  const [newBelow, setNewBelow] = React.useState(false);
  const local = React.useRef(new Map<string, string>()); // prévia local de arquivo enviado (id → objectURL)
  const logRef = React.useRef<HTMLDivElement>(null);
  const stick = React.useRef(true); // usuário está no fim da conversa?
  const keepFrom = React.useRef<number | null>(null); // altura antes de carregar as anteriores
  const readUpTo = React.useRef('');

  const nearBottom = () => { const el = logRef.current; return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 140; };
  const toBottom = (smooth = false) => { const el = logRef.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }); setNewBelow(false); };

  const load = React.useCallback(async (silent = false) => {
    if (!silent) setStatus('loading');
    try {
      const r = await wa.messages(jid, 1);
      stick.current = nearBottom();
      setMsgs((old) => mergeMessages(old.filter((m) => !m.id.startsWith('sent-') && (!m.id.startsWith('tmp-') || m.status === 'error' || m.status === 'pending')), r.messages));
      setPages(r.pages);
      setStatus('ok');
    } catch (e) {
      if (!silent) { setStatus('error'); setError((e as Error).message); }
    }
  }, [wa, jid]);

  React.useEffect(() => { void load(); }, [load]);
  React.useEffect(() => { if (tick) void load(true); }, [tick, load]);
  React.useEffect(() => () => { local.current.forEach((u) => URL.revokeObjectURL(u)); }, []);

  // Rolagem: no fim ao abrir e quando chega mensagem (se a pessoa já estava no fim); mantém a posição ao carregar as anteriores.
  const lastId = msgs[msgs.length - 1]?.id ?? '';
  React.useLayoutEffect(() => {
    const el = logRef.current;
    if (!el) return;
    if (keepFrom.current != null) { el.scrollTop += el.scrollHeight - keepFrom.current; keepFrom.current = null; return; }
    if (stick.current) toBottom(); else if (lastId) setNewBelow(true);
  }, [lastId, msgs.length]);
  React.useLayoutEffect(() => { if (status === 'ok') toBottom(); }, [status]);

  // Marca como lidas as recebidas (só quando a aba está visível).
  React.useEffect(() => {
    const incoming = msgs.filter((m) => !m.fromMe && !m.id.startsWith('tmp-'));
    const last = incoming[incoming.length - 1];
    if (!last || last.id === readUpTo.current || document.visibilityState !== 'visible') return;
    readUpTo.current = last.id;
    if (chat.unread > 0 || status === 'ok') { void wa.read(jid, incoming.slice(-20).map((m) => m.id)).catch(() => {}); onRead(); }
  }, [msgs, wa, jid, chat.unread, status, onRead]);

  async function older() {
    setOlderBusy(true);
    try {
      const r = await wa.messages(jid, page + 1);
      keepFrom.current = logRef.current?.scrollHeight ?? null;
      setMsgs((old) => mergeMessages(old, r.messages));
      setPage(page + 1); setPages(r.pages);
    } catch (e) { toast((e as Error).message, 'erro'); }
    finally { setOlderBusy(false); }
  }

  async function refresh() { setRefreshing(true); await load(true); setRefreshing(false); }

  const activity = (m: WaMessage) => onActivity({ lastAt: m.at, lastText: m.text, lastFromMe: true, lastType: m.type });

  async function sendText(text: string, retryOf?: string) {
    const tmp: WaMessage = { id: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, jid, fromMe: true, at: Date.now(), type: 'text', text, status: 'pending', hasMedia: false };
    stick.current = true;
    setMsgs((m) => [...m.filter((x) => x.id !== retryOf), tmp]);
    activity(tmp);
    try {
      const real = await wa.send(jid, text);
      setMsgs((m) => mergeMessages(m.filter((x) => x.id !== tmp.id), [real ? { ...real, at: real.at || tmp.at, text: real.text || text } : { ...tmp, id: tmp.id.replace('tmp-', 'sent-'), status: 'sent' }]));
    } catch (e) {
      setMsgs((m) => m.map((x) => (x.id === tmp.id ? { ...x, status: 'error' } : x)));
      toast((e as Error).message, 'erro');
    }
  }

  async function sendFile(file: File, caption: string) {
    if (file.size > MAX_FILE) { toast('Arquivo grande demais (máx. 8 MB).', 'erro'); return false; }
    const type: WaMsgType = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'document';
    const url = URL.createObjectURL(file);
    const tmp: WaMessage = { id: `tmp-${Date.now()}`, jid, fromMe: true, at: Date.now(), type, text: caption, fileName: file.name, mimetype: file.type, status: 'pending', hasMedia: true };
    local.current.set(tmp.id, url);
    stick.current = true;
    setMsgs((m) => [...m, tmp]);
    activity(tmp);
    try {
      const base64 = await fileToBase64(file);
      const real = await wa.sendMedia(jid, { base64, mimetype: file.type || 'application/octet-stream', fileName: file.name, caption });
      const done = real ? { ...real, at: real.at || tmp.at, fileName: real.fileName || file.name } : { ...tmp, id: tmp.id.replace('tmp-', 'sent-'), status: 'sent' as const };
      local.current.set(done.id, url);
      setMsgs((m) => mergeMessages(m.filter((x) => x.id !== tmp.id), [done]));
      return true;
    } catch (e) {
      setMsgs((m) => m.map((x) => (x.id === tmp.id ? { ...x, status: 'error' } : x)));
      toast((e as Error).message, 'erro');
      return true;
    }
  }

  const subtitle = chat.isGroup ? 'Grupo' : chat.phone ? fmtPhone(chat.phone) : '';
  const now = Date.now();

  return (
    <section aria-label={`Conversa com ${chat.name}`} className={cn('relative flex min-h-0 flex-col', className)}>
      <header className="flex items-center gap-3 border-b border-border/60 px-3 py-2.5 sm:px-4">
        <Button variant="ghost" size="icon" className="-ml-1 lg:hidden" onClick={onBack} aria-label="Voltar para as conversas"><ArrowLeft size={18} /></Button>
        <WaAvatar name={chat.name} jid={jid} size={40} group={chat.isGroup} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold leading-tight">{chat.name}</h2>
          {subtitle && subtitle !== chat.name && <p className="truncate text-xs text-muted">{subtitle}</p>}
        </div>
        {person && (
          <Link to={`/equipes/${person.id}`} className="hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted hover:bg-surface-2 hover:text-fg sm:inline-flex">
            <UserRound size={14} aria-hidden />Ver na equipe
          </Link>
        )}
        <Button variant="ghost" size="icon" onClick={() => void refresh()} aria-label="Atualizar conversa" title="Atualizar"><RefreshCw size={16} className={cn(refreshing && 'animate-spin')} /></Button>
      </header>

      <div ref={logRef} role="log" aria-label={`Mensagens com ${chat.name}`} aria-live="polite"
        onScroll={() => { stick.current = nearBottom(); if (stick.current) setNewBelow(false); }}
        className="wa-wall scrollbar-thin min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6">
        {status === 'loading' && <p className="py-10 text-center text-sm text-muted">Carregando mensagens…</p>}
        {status === 'error' && (
          <div className="py-10 text-center text-sm">
            <p className="text-danger">{error}</p>
            <Button variant="secondary" size="sm" className="mt-3" onClick={() => void load()}><RotateCcw size={14} />Tentar de novo</Button>
          </div>
        )}
        {status === 'ok' && page < pages && (
          <div className="mb-3 text-center">
            <Button variant="secondary" size="sm" onClick={() => void older()} disabled={olderBusy}>{olderBusy ? 'Carregando…' : 'Carregar mensagens anteriores'}</Button>
          </div>
        )}
        {status === 'ok' && !msgs.length && <p className="py-10 text-center text-sm text-muted">Nenhuma mensagem ainda. Escreva a primeira abaixo.</p>}
        {status === 'ok' && msgs.map((m, i) => {
          const prev = msgs[i - 1];
          const newDay = !prev || !sameDay(prev.at, m.at);
          const grouped = !newDay && prev && prev.fromMe === m.fromMe && prev.author === m.author && m.at - prev.at < 5 * 60_000;
          return (
            <React.Fragment key={m.id}>
              {newDay && <div className="sticky top-0 z-[1] my-3 flex justify-center"><span className="rounded-full border border-border/60 bg-surface/90 px-3 py-1 text-[11px] font-semibold text-muted backdrop-blur first-letter:uppercase">{dayLabel(m.at, now)}</span></div>}
              <Bubble m={m} grouped={!!grouped} group={chat.isGroup} localUrl={local.current.get(m.id)} onOpenImage={setLightbox}
                onRetry={m.status === 'error' && m.type === 'text' ? () => void sendText(m.text, m.id) : undefined}
                onDiscard={m.status === 'error' ? () => setMsgs((all) => all.filter((x) => x.id !== m.id)) : undefined} />
            </React.Fragment>
          );
        })}
      </div>
      {newBelow && (
        <button type="button" onClick={() => toBottom(true)} className="absolute bottom-24 right-5 inline-flex items-center gap-1.5 rounded-full border border-gold-300/40 bg-surface px-3 py-1.5 text-xs font-semibold text-gold shadow-elev-2">
          <ArrowDown size={14} aria-hidden />Novas mensagens
        </button>
      )}

      <Composer key={jid} onSendText={sendText} onSendFile={sendFile} disabled={status !== 'ok'} />

      {lightbox && (
        <div role="dialog" aria-modal="true" aria-label="Imagem" className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-4" onClick={() => setLightbox(null)}
          onKeyDown={(e) => e.key === 'Escape' && setLightbox(null)}>
          <img src={lightbox.url} alt={lightbox.name} className="max-h-[85dvh] max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
          <div className="absolute right-4 top-4 flex gap-2">
            <a href={lightbox.url} download={lightbox.name} onClick={(e) => e.stopPropagation()} className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20" aria-label="Baixar imagem"><Download size={18} /></a>
            <button type="button" autoFocus className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20" aria-label="Fechar imagem" onClick={() => setLightbox(null)}><X size={18} /></button>
          </div>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- balão
function Bubble({ m, grouped, group, localUrl, onOpenImage, onRetry, onDiscard }: {
  m: WaMessage; grouped: boolean; group: boolean; localUrl?: string;
  onOpenImage: (x: { url: string; name: string }) => void; onRetry?: () => void; onDiscard?: () => void;
}) {
  const mine = m.fromMe;
  const visual = m.type === 'image' || m.type === 'sticker' || m.type === 'video';
  return (
    <div className={cn('flex', mine ? 'justify-end' : 'justify-start', grouped ? 'mt-0.5' : 'mt-2.5')}>
      <div className={cn('relative max-w-[min(82%,560px)] rounded-2xl border px-3 py-1.5 text-[14.5px] leading-snug shadow-sm',
        mine ? 'border-gold-300/25 bg-[rgb(var(--gold-300)/.14)]' : 'border-border/60 bg-surface-2',
        !grouped && (mine ? 'rounded-br-md' : 'rounded-bl-md'),
        visual && 'p-1.5', m.status === 'error' && 'border-danger/50')}>
        {group && !mine && m.author && !grouped && <p className="mb-0.5 text-xs font-semibold text-gold">{m.author}</p>}
        {m.hasMedia && <MediaBlock m={m} localUrl={localUrl} onOpenImage={onOpenImage} />}
        {m.type === 'location' && <p className="flex items-center gap-1.5"><MapPin size={14} className="text-gold" aria-hidden />{m.text}</p>}
        {m.type === 'contact' && <p className="flex items-center gap-1.5"><UserRound size={14} className="text-gold" aria-hidden />{m.text}</p>}
        {m.type === 'other' && <p className="italic text-muted">Mensagem não suportada aqui. Veja no celular.</p>}
        {m.text && m.type !== 'location' && m.type !== 'contact' && (
          <p className={cn('whitespace-pre-wrap break-words', visual && 'px-1.5 pt-1')}><RichText text={m.text} /></p>
        )}
        <span className={cn('float-right ml-3 mt-1 flex translate-y-0.5 items-center gap-1 text-[10.5px] tabular-nums text-muted', visual && !m.text && 'px-1.5')}>
          {msgTime(m.at)}{mine && <Ticks status={m.status} />}
        </span>
        {(onRetry || onDiscard) && (
          <span className="clear-both flex justify-end gap-1 pt-1">
            {onRetry && <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-danger hover:bg-danger/10"><RotateCcw size={12} aria-hidden />Tentar de novo</button>}
            {onDiscard && <button type="button" onClick={onDiscard} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted hover:bg-surface-3" aria-label="Descartar mensagem não enviada"><Trash2 size={12} aria-hidden />Descartar</button>}
          </span>
        )}
      </div>
    </div>
  );
}

function MediaBlock({ m, localUrl, onOpenImage }: { m: WaMessage; localUrl?: string; onOpenImage: (x: { url: string; name: string }) => void }) {
  const [url, setUrl] = React.useState<string | null>(localUrl ?? null);
  const [state, setState] = React.useState<'idle' | 'loading' | 'error'>('idle');
  const [err, setErr] = React.useState('');
  const box = React.useRef<HTMLDivElement>(null);
  const pending = m.id.startsWith('tmp-') || m.id.startsWith('sent-');
  const auto = m.type === 'image' || m.type === 'sticker';

  const fetchIt = React.useCallback(async () => {
    if (url || pending) return url;
    setState('loading');
    try { const r = await loadMedia(m); setUrl(r.url); setState('idle'); return r.url; }
    catch (e) { setState('error'); setErr((e as Error).message); return null; }
  }, [m, url, pending]);

  // Imagens carregam sozinhas quando aparecem na tela.
  React.useEffect(() => {
    if (!auto || url || pending || !box.current) return;
    if (typeof IntersectionObserver === 'undefined') { void fetchIt(); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); void fetchIt(); } }, { rootMargin: '200px' });
    io.observe(box.current);
    return () => io.disconnect();
  }, [auto, url, pending, fetchIt]);

  const name = m.fileName || (m.type === 'image' ? 'imagem' : 'arquivo');
  if (m.type === 'image' || m.type === 'sticker') {
    return (
      <div ref={box} className={cn('overflow-hidden rounded-xl', m.type === 'sticker' ? 'w-36' : 'w-[min(300px,62vw)]')}>
        {url ? (
          <button type="button" className="block w-full" onClick={() => onOpenImage({ url, name })} aria-label={`Abrir ${typeLabel(m.type).toLowerCase()}`}>
            <img src={url} alt={m.text || typeLabel(m.type)} className={cn('block w-full', m.type === 'sticker' ? 'h-36 object-contain' : 'max-h-80 object-cover')} />
          </button>
        ) : (
          <button type="button" onClick={() => void fetchIt()} className="grid aspect-[4/3] w-full place-items-center bg-surface-3/60 text-xs text-muted">
            <span className="flex flex-col items-center gap-1.5"><ImageIcon size={22} aria-hidden />{state === 'loading' ? 'Carregando…' : state === 'error' ? err || 'Não foi possível abrir' : pending ? 'Enviando…' : 'Ver imagem'}</span>
          </button>
        )}
      </div>
    );
  }
  if (m.type === 'audio') {
    return url ? <audio controls autoPlay={!localUrl} src={url} className="my-1 h-10 w-[min(280px,62vw)]" aria-label="Áudio" /> : (
      <button type="button" onClick={() => void fetchIt()} disabled={state === 'loading' || pending} className="my-0.5 flex w-[min(260px,62vw)] items-center gap-2.5 rounded-xl px-1 py-1 text-left">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gold-gradient on-gold"><Play size={16} aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-sm font-medium"><Mic size={13} aria-hidden />{state === 'loading' ? 'Carregando…' : 'Ouvir áudio'}</span>
          <span className="block text-xs text-muted">{state === 'error' ? err : fmtDuration(m.seconds)}</span>
        </span>
      </button>
    );
  }
  if (m.type === 'video') {
    return url ? <video controls src={url} className="max-h-80 w-[min(320px,62vw)] rounded-xl" /> : (
      <button type="button" onClick={() => void fetchIt()} disabled={pending} className="grid aspect-video w-[min(300px,62vw)] place-items-center rounded-xl bg-surface-3/60 text-xs text-muted">
        <span className="flex flex-col items-center gap-1.5"><Play size={22} aria-hidden />{state === 'loading' ? 'Carregando…' : state === 'error' ? err : `Ver vídeo ${fmtDuration(m.seconds)}`}</span>
      </button>
    );
  }
  // documento
  async function download() {
    const u = await fetchIt();
    if (!u) return;
    const a = document.createElement('a');
    a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }
  return (
    <button type="button" onClick={() => void download()} disabled={pending} className="my-1 flex w-[min(300px,62vw)] items-center gap-3 rounded-xl border border-border/50 bg-black/10 px-3 py-2.5 text-left hover:border-gold-300/40">
      <FileText size={26} className="shrink-0 text-gold" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className="block text-xs text-muted">{state === 'loading' ? 'Baixando…' : state === 'error' ? err : pending ? 'Enviando…' : 'Toque para baixar'}</span>
      </span>
      <Download size={16} className="shrink-0 text-muted" aria-hidden />
    </button>
  );
}

// ---------------------------------------------------------------- escrever
const QUICK_KEY = 'ccc:wa:respostas';
const readQuick = (): string[] => { try { const v = JSON.parse(localStorage.getItem(QUICK_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };

function Composer({ onSendText, onSendFile, disabled }: { onSendText: (t: string) => void | Promise<void>; onSendFile: (f: File, caption: string) => Promise<boolean>; disabled: boolean }) {
  const [text, setText] = React.useState('');
  const [file, setFile] = React.useState<File | null>(null);
  const [quickOpen, setQuickOpen] = React.useState(false);
  const [quick, setQuick] = React.useState<string[]>(readQuick);
  const [sending, setSending] = React.useState(false);
  const area = React.useRef<HTMLTextAreaElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const quickRef = React.useRef<HTMLDivElement>(null);
  const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

  React.useEffect(() => { // altura automática (até ~6 linhas)
    const el = area.current; if (!el) return;
    el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);
  React.useEffect(() => {
    if (!quickOpen) return;
    const close = (e: MouseEvent) => { if (!quickRef.current?.contains(e.target as Node)) setQuickOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [quickOpen]);

  const saveQuick = (list: string[]) => { setQuick(list); localStorage.setItem(QUICK_KEY, JSON.stringify(list)); };

  async function submit() {
    if (disabled || sending) return;
    const t = text.trim();
    if (file) {
      setSending(true);
      const ok = await onSendFile(file, t);
      setSending(false);
      // Só limpa a legenda enviada: o que foi digitado enquanto o arquivo subia continua no campo.
      if (ok) { setFile(null); setText((cur) => (cur.trim() === t ? '' : cur)); }
    } else if (t) {
      setText('');
      void onSendText(t);
    }
    area.current?.focus();
  }

  return (
    <div className="border-t border-border/60 bg-surface/60 p-2.5 sm:p-3">
      {file && (
        <div className="mb-2 flex items-center gap-2.5 rounded-xl border border-gold-300/30 bg-gold-300/5 px-3 py-2 text-sm">
          {file.type.startsWith('image/') ? <ImageIcon size={18} className="text-gold" aria-hidden /> : <FileText size={18} className="text-gold" aria-hidden />}
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          <span className="text-xs text-muted">{(file.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB · o texto vira legenda</span>
          <button type="button" onClick={() => setFile(null)} className="rounded p-1 text-muted hover:text-fg" aria-label="Remover arquivo"><X size={15} /></button>
        </div>
      )}
      <div className="flex items-end gap-1.5">
        <input ref={fileRef} type="file" className="sr-only" tabIndex={-1} aria-hidden
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; if (f.size > MAX_FILE) { alert('Arquivo grande demais (máx. 8 MB).'); return; } setFile(f); area.current?.focus(); }} />
        <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0" onClick={() => fileRef.current?.click()} aria-label="Anexar arquivo" title="Anexar foto, vídeo ou documento" disabled={disabled}><Paperclip size={19} /></Button>
        <div ref={quickRef} className="relative">
          <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0" onClick={() => setQuickOpen((o) => !o)} aria-label="Respostas rápidas" aria-expanded={quickOpen} title="Respostas rápidas" disabled={disabled}><Zap size={18} /></Button>
          {quickOpen && (
            <div className="card absolute bottom-12 left-0 z-20 w-[min(340px,80vw)] p-2 shadow-elev-2">
              <p className="px-2 pb-1.5 pt-1 text-xs font-semibold uppercase tracking-wider text-muted">Respostas rápidas</p>
              {!quick.length && <p className="px-2 pb-2 text-sm text-muted">Nenhuma ainda. Escreva um texto e salve aqui para usar de novo.</p>}
              <ul className="scrollbar-thin max-h-56 overflow-y-auto">
                {quick.map((q, i) => (
                  <li key={i} className="group flex items-start gap-1">
                    <button type="button" className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2" onClick={() => { setText((t) => (t ? `${t} ${q}` : q)); setQuickOpen(false); area.current?.focus(); }}>
                      <span className="line-clamp-2">{q}</span>
                    </button>
                    <button type="button" className="rounded p-1.5 text-muted opacity-60 hover:text-danger group-hover:opacity-100" aria-label="Apagar resposta rápida" onClick={() => saveQuick(quick.filter((_, k) => k !== i))}><Trash2 size={13} /></button>
                  </li>
                ))}
              </ul>
              <Button variant="secondary" size="sm" className="mt-1.5 w-full" disabled={!text.trim() || quick.includes(text.trim())}
                onClick={() => { saveQuick([...quick, text.trim()].slice(-30)); setQuickOpen(false); }}>Salvar o texto atual</Button>
            </div>
          )}
        </div>
        <label htmlFor="wa-texto" className="sr-only">Mensagem</label>
        <textarea id="wa-texto" ref={area} rows={1} value={text} onChange={(e) => setText(e.target.value)} disabled={disabled}
          placeholder={file ? 'Legenda (opcional)' : 'Mensagem'}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }}
          onPaste={(e) => { const f = Array.from(e.clipboardData.files)[0]; if (f) { e.preventDefault(); if (f.size <= MAX_FILE) setFile(f); } }}
          className="field scrollbar-thin max-h-40 min-h-10 flex-1 resize-none py-2.5 leading-snug" />
        <Button size="icon" className="h-10 w-10 shrink-0 rounded-full" onClick={() => void submit()} disabled={disabled || sending || (!text.trim() && !file)} aria-label="Enviar"><SendHorizontal size={18} /></Button>
      </div>
    </div>
  );
}
