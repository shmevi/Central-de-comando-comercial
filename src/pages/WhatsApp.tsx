import * as React from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { LogOut, MessageCircle, QrCode, RotateCcw, ServerCog, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/dialog';
import { Card, DemoBadge, Loading, PageHeader } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { useCollection } from '@/data/store';
import { cn } from '@/lib/utils';
import { WaError, type WaChat, type WaStatus } from '@/integrations/whatsapp/client';
import { ChatList } from '@/features/whatsapp/ChatList';
import { Conversation, type Activity } from '@/features/whatsapp/Conversation';
import { NewChatDialog } from '@/features/whatsapp/NewChat';
import { fmtPhone, samePhone } from '@/features/whatsapp/format';
import { getWhatsapp } from '@/features/whatsapp/parts';

/**
 * WhatsApp na Central: as conversas do número conectado por QR code (Evolution API, via Edge Function `whatsapp`).
 * No modo local mostra conversas fictícias. As mensagens não são gravadas no banco da Central.
 */
type View = { kind: 'loading' } | { kind: 'error'; error: WaError } | { kind: 'status'; status: WaStatus };

export default function WhatsApp() {
  const wa = getWhatsapp();
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const [view, setView] = React.useState<View>({ kind: 'loading' });

  const check = React.useCallback(async () => {
    try { setView({ kind: 'status', status: await wa.status() }); }
    catch (e) { setView({ kind: 'error', error: e instanceof WaError ? e : new WaError('internal', (e as Error).message) }); }
  }, [wa]);
  React.useEffect(() => { void check(); }, [check]);

  const status = view.kind === 'status' ? view.status : null;
  const open = status?.state === 'open';

  async function logout() {
    if (!(await confirm({ title: 'Desconectar o WhatsApp?', message: 'A Central para de mostrar as conversas. Para voltar, é só ler o QR code de novo. Nada é apagado do seu celular.', confirmLabel: 'Desconectar', danger: true }))) return;
    try { await wa.logout(); toast('WhatsApp desconectado.'); void check(); }
    catch (e) { toast((e as Error).message, 'erro'); }
  }

  return (
    <div>
      <PageHeader title="WhatsApp" subtitle={
        wa.demo ? <span className="inline-flex flex-wrap items-center gap-2"><DemoBadge />Conversas de exemplo. No site com Supabase, aqui aparece o seu WhatsApp.</span>
          : open ? <span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-success shadow-[0_0_0_3px_rgb(var(--success)/.18)]" aria-hidden />Conectado{status?.number ? ` · ${fmtPhone(status.number)}` : ''}{status?.name ? ` · ${status.name}` : ''}</span>
          : 'Suas conversas do WhatsApp dentro da Central.'}
        actions={open && !wa.demo ? <Button variant="ghost" size="sm" onClick={() => void logout()}><LogOut size={15} />Desconectar</Button> : undefined} />
      {view.kind === 'loading' && <Loading label="Conferindo a conexão…" />}
      {view.kind === 'error' && <Problem error={view.error} onRetry={() => { setView({ kind: 'loading' }); void check(); }} />}
      {status && !open && <Connect onConnected={() => void check()} />}
      {open && <Inbox onConnectionChange={() => void check()} />}
      {confirmNode}
    </div>
  );
}

// ---------------------------------------------------------------- caixa de entrada
function Inbox({ onConnectionChange }: { onConnectionChange: () => void }) {
  const wa = getWhatsapp();
  const people = useCollection('people');
  const [params, setParams] = useSearchParams();
  const selected = params.get('c');
  const [chats, setChats] = React.useState<WaChat[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [ticks, setTicks] = React.useState<Record<string, number>>({});
  const [extra, setExtra] = React.useState<WaChat | null>(null); // conversa nova, ainda sem mensagens
  const [newOpen, setNewOpen] = React.useState(false);

  const refresh = React.useCallback(async () => {
    try { setChats(await wa.chats()); setError(''); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [wa]);

  React.useEffect(() => { void refresh(); }, [refresh]);

  // Atualização: na hora pelos avisos (Realtime) e, por garantia, a cada 20 s com a aba visível.
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => void refresh(), 600); };
    const stop = wa.subscribe((s) => {
      if (s.kind === 'connection') { onConnectionChange(); return; }
      if (s.jid) setTicks((t) => ({ ...t, [s.jid]: (t[s.jid] ?? 0) + 1 }));
      soon();
    });
    const every = wa.demo ? null : setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void refresh();
      const c = new URLSearchParams(location.search).get('c');
      if (c) setTicks((t) => ({ ...t, [c]: (t[c] ?? 0) + 1 }));
    }, 20_000);
    const onVisible = () => { if (document.visibilityState === 'visible') soon(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { stop(); clearTimeout(timer); if (every) clearInterval(every); document.removeEventListener('visibilitychange', onVisible); };
  }, [wa, refresh, onConnectionChange]);

  const unreadTotal = chats.reduce((s, c) => s + (c.unread > 0 ? 1 : 0), 0);
  React.useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = unreadTotal ? `(${unreadTotal}) ${base}` : base;
    return () => { document.title = document.title.replace(/^\(\d+\) /, ''); };
  }, [unreadTotal]);

  const select = (jid: string | null) => {
    const next = new URLSearchParams(params);
    if (jid) next.set('c', jid); else next.delete('c');
    setParams(next, { replace: !!selected && !!jid });
  };
  const current = chats.find((c) => c.jid === selected) ?? (extra?.jid === selected ? extra : null)
    ?? (selected ? { jid: selected, name: fmtPhone(selected.split('@')[0]) || 'Conversa', phone: selected.split('@')[0], isGroup: selected.endsWith('@g.us'), unread: 0, lastAt: 0, lastText: '', lastFromMe: false, lastType: 'text' as const } : null);
  const person = current && !current.isGroup && current.phone ? people.items.find((p) => samePhone(p.phone, current.phone)) : null;

  const desktop = useMedia('(min-width: 1024px)');
  const onActivity = React.useCallback((a: Activity) => {
    if (!selected) return;
    setChats((list) => {
      const base = list.find((c) => c.jid === selected) ?? (extra?.jid === selected ? extra : null);
      if (!base) return list;
      return [{ ...base, ...a }, ...list.filter((c) => c.jid !== selected)];
    });
  }, [selected, extra]);
  const onRead = React.useCallback(() => {
    if (selected) setChats((list) => list.map((c) => (c.jid === selected && c.unread ? { ...c, unread: 0 } : c)));
  }, [selected]);

  const overlay = !desktop && !!current;
  React.useEffect(() => { // conversa em tela cheia no celular: a página de trás não rola
    if (!overlay) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [overlay]);
  const conversation = current ? (
    <Conversation key={current.jid} className="min-h-0 flex-1" chat={current} tick={ticks[current.jid] ?? 0} onBack={() => select(null)}
      onActivity={onActivity} onRead={onRead} person={person ? { id: person.id, name: person.name } : null} />
  ) : null;

  return (
    <Card className="grid grid-cols-1 overflow-hidden p-0 lg:h-[calc(100dvh-215px)] lg:min-h-[480px] lg:grid-cols-[minmax(300px,380px)_1fr]">
      <div className="flex min-h-0 flex-col border-border/60 lg:border-r">
        {error && <p role="alert" className="border-b border-danger/30 bg-danger/5 px-4 py-2 text-xs text-danger">{error}</p>}
        <ChatList className="min-h-0 flex-1" chats={chats} selected={selected} loading={loading} onSelect={select} onNew={() => setNewOpen(true)} />
      </div>
      {desktop && !conversation && (
        <div className="flex flex-col items-center justify-center gap-3 p-8 text-center">
          <span className="grid h-16 w-16 place-items-center rounded-2xl bg-gold-300/10 text-gold"><MessageCircle size={30} aria-hidden /></span>
          <p className="font-display text-xl tracking-wide">Escolha uma conversa</p>
          <p className="max-w-sm text-sm text-muted">Ou comece uma nova com o número de um lead ou de alguém da equipe.</p>
          <Button variant="secondary" onClick={() => setNewOpen(true)}>Nova conversa</Button>
        </div>
      )}
      {desktop && conversation}
      {/* No celular a conversa ocupa a tela toda (acima da barra de atalhos), como no app. */}
      {!desktop && conversation && createPortal(<div className="fixed inset-0 z-40 flex flex-col bg-bg pb-[env(safe-area-inset-bottom)]">{conversation}</div>, document.body)}
      <NewChatDialog open={newOpen} onOpenChange={setNewOpen} onOpen={(c) => {
        const known = chats.find((x) => x.jid === c.jid);
        if (!known) setExtra({ jid: c.jid, name: c.name, phone: c.phone, isGroup: false, unread: 0, lastAt: Date.now(), lastText: '', lastFromMe: false, lastType: 'text' });
        select(c.jid);
      }} />
    </Card>
  );
}

function useMedia(q: string) {
  const [on, setOn] = React.useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  React.useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setOn(m.matches);
    m.addEventListener('change', f); f();
    return () => m.removeEventListener('change', f);
  }, [q]);
  return on;
}

// ---------------------------------------------------------------- conectar (QR code)
function Connect({ onConnected }: { onConnected: () => void }) {
  const wa = getWhatsapp();
  const [qr, setQr] = React.useState('');
  const [pairing, setPairing] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [started, setStarted] = React.useState(false);

  const start = React.useCallback(async () => {
    setBusy(true); setError('');
    try {
      const r = await wa.connect();
      if (r.state === 'open') { onConnected(); return; }
      setQr(r.qr ?? ''); setPairing(r.pairingCode ?? ''); setStarted(true);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }, [wa, onConnected]);

  // Com o QR na tela: confere a cada 3 s se já conectou e troca o QR a cada 30 s (ele expira).
  React.useEffect(() => {
    if (!started) return;
    let n = 0;
    const t = setInterval(async () => {
      n++;
      try {
        const s = await wa.status();
        if (s.state === 'open') { clearInterval(t); onConnected(); return; }
      } catch { /* tenta de novo no próximo ciclo */ }
      if (n % 10 === 0) void start();
    }, 3000);
    return () => clearInterval(t);
  }, [started, wa, onConnected, start]);

  return (
    <Card className="mx-auto grid max-w-4xl gap-8 p-6 sm:p-8 md:grid-cols-[1fr_auto]">
      <div>
        <h2 className="font-display text-2xl tracking-wide">Conectar o seu WhatsApp</h2>
        <p className="mt-1 text-sm text-muted">Igual ao WhatsApp Web: o celular continua funcionando normalmente.</p>
        <ol className="mt-5 space-y-3 text-sm">
          {['Abra o WhatsApp no celular.', 'Toque em ⋮ (Android) ou Configurações (iPhone) e depois em Aparelhos conectados.', 'Toque em Conectar um aparelho e aponte a câmera para o código ao lado.'].map((s, i) => (
            <li key={i} className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-gold-300/15 text-xs font-bold text-gold">{i + 1}</span><span>{s}</span></li>
          ))}
        </ol>
        <p className="mt-5 rounded-xl border border-warning/30 bg-warning/5 px-3 py-2.5 text-xs text-muted">
          Esta conexão não é oficial do WhatsApp. Use para atender normalmente; evite mandar muitas mensagens iguais em sequência, para não arriscar bloqueio do número.
        </p>
        {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
      </div>
      <div className="flex flex-col items-center gap-3">
        <div className="grid h-64 w-64 place-items-center rounded-2xl border border-border/70 bg-white p-3">
          {qr ? <img src={qr} alt="QR code para conectar o WhatsApp" className="h-full w-full object-contain" />
            : <span className="flex flex-col items-center gap-2 text-center text-sm text-neutral-500"><QrCode size={40} aria-hidden />{busy ? 'Gerando código…' : started ? 'Aguardando o código…' : 'O código aparece aqui'}</span>}
        </div>
        {pairing && <p className="text-xs text-muted">Ou use o código <strong className="font-mono text-fg">{pairing}</strong></p>}
        <Button onClick={() => void start()} disabled={busy}>{started ? <><RotateCcw size={16} />Gerar outro código</> : <><Smartphone size={16} />Conectar WhatsApp</>}</Button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- falta configurar / erro
function Problem({ error, onRetry }: { error: WaError; onRetry: () => void }) {
  const setup = error.code === 'not_configured' || error.code === 'not_deployed' || error.code === 'no_access';
  return (
    <Card className="mx-auto max-w-2xl p-6 sm:p-8">
      <div className="flex items-start gap-4">
        <span className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-xl', setup ? 'bg-gold-300/10 text-gold' : 'bg-danger/10 text-danger')}><ServerCog size={22} aria-hidden /></span>
        <div className="min-w-0">
          <h2 className="font-display text-xl tracking-wide">{setup ? 'Falta ligar o servidor do WhatsApp' : 'Não foi possível falar com o WhatsApp'}</h2>
          <p className="mt-1.5 text-sm text-muted">{error.message}</p>
          {setup && <p className="mt-3 text-sm text-muted">Passo a passo no projeto: <strong className="text-fg">docs/WHATSAPP.md</strong>.</p>}
          <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}><RotateCcw size={14} />Tentar de novo</Button>
        </div>
      </div>
    </Card>
  );
}
