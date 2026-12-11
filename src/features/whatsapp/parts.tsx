import * as React from 'react';
import { AlertCircle, Check, CheckCheck, Clock } from 'lucide-react';
import { colorVars } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import { DATA_MODE } from '@/data/index';
import { supabase } from '@/data/supabaseClient';
import { createDemoWhatsapp, createRemoteWhatsapp, type WaClient, type WaMedia, type WaMessage, type WaMsgStatus } from '@/integrations/whatsapp/client';
import { initialsOf, pieces, toneOf } from './format';

// ---------------------------------------------------------------- cliente (um por aba)
let client: WaClient | null = null;
export function getWhatsapp(): WaClient {
  if (client) return client;
  if (DATA_MODE !== 'supabase') return (client = createDemoWhatsapp());
  const sb = supabase();
  client = createRemoteWhatsapp(
    (name, opts) => sb.functions.invoke(name, opts),
    (on) => {
      let stopped = false;
      let channel: ReturnType<typeof sb.channel> | null = null;
      void sb.auth.getSession().then(({ data }) => {
        const uid = data.session?.user.id;
        if (!uid || stopped) return;
        channel = sb.channel(`wa-signals-${uid}`)
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'wa_signals', filter: `user_id=eq.${uid}` }, (p) => {
            const row = p.new as { chat_jid?: string; kind?: string };
            on({ jid: String(row.chat_jid ?? ''), kind: String(row.kind ?? '') });
          })
          .subscribe();
      });
      return () => { stopped = true; if (channel) void sb.removeChannel(channel); };
    },
  );
  return client;
}

// ---------------------------------------------------------------- arquivos (cache da aba, para não baixar de novo)
const mediaCache = new Map<string, Promise<WaMedia>>();
export function loadMedia(m: WaMessage): Promise<WaMedia> {
  const k = `${m.jid}/${m.id}`;
  let p = mediaCache.get(k);
  if (!p) {
    p = getWhatsapp().media(m);
    p.catch(() => mediaCache.delete(k));
    mediaCache.set(k, p);
    if (mediaCache.size > 80) mediaCache.delete(mediaCache.keys().next().value as string);
  }
  return p;
}

// ---------------------------------------------------------------- peças visuais
const TONES = ['#c9a45c', '#5fa8d3', '#7cc49a', '#d98c6a', '#a78bd8', '#d77fa1'];

export function WaAvatar({ name, jid, size = 44, group }: { name: string; jid: string; size?: number; group?: boolean }) {
  return (
    <span aria-hidden className={cn('avatar-color grid shrink-0 place-items-center font-semibold', group ? 'rounded-xl' : 'rounded-full')}
      style={{ ...colorVars(TONES[toneOf(jid)]), width: size, height: size, fontSize: size * 0.36 }}>
      {initialsOf(name)}
    </span>
  );
}

const STATUS_LABEL: Record<Exclude<WaMsgStatus, null>, string> = { pending: 'Enviando', sent: 'Enviada', delivered: 'Entregue', read: 'Lida', error: 'Não enviada' };
export function Ticks({ status, className }: { status: WaMsgStatus; className?: string }) {
  if (!status) return null;
  const label = STATUS_LABEL[status];
  const cls = cn('inline-block shrink-0', className);
  if (status === 'pending') return <Clock size={13} className={cn(cls, 'opacity-70')} aria-label={label} role="img" />;
  if (status === 'sent') return <Check size={15} className={cn(cls, 'opacity-70')} aria-label={label} role="img" />;
  if (status === 'error') return <AlertCircle size={14} className={cn(cls, 'text-danger')} aria-label={label} role="img" />;
  return <CheckCheck size={15} className={cn(cls, status === 'read' ? 'text-sky-400' : 'opacity-70')} aria-label={label} role="img" />;
}

/** Texto com a formatação do WhatsApp; nada vira HTML (links só http/https). */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {pieces(text).map((p, i) => {
        switch (p.t) {
          case 'bold': return <strong key={i} className="font-semibold">{p.v}</strong>;
          case 'italic': return <em key={i}>{p.v}</em>;
          case 'strike': return <s key={i}>{p.v}</s>;
          case 'code': return <code key={i} className="rounded bg-black/20 px-1 font-mono text-[0.9em]">{p.v}</code>;
          case 'link': return <a key={i} href={p.v} target="_blank" rel="noopener noreferrer" className="break-all text-sky-400 underline underline-offset-2">{p.v}</a>;
          default: return <React.Fragment key={i}>{p.v}</React.Fragment>;
        }
      })}
    </>
  );
}

/** Lê um arquivo do computador como base64 (sem o prefixo data:). */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    r.readAsDataURL(file);
  });
}
