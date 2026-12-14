import * as React from 'react';
import { CalendarClock, MessageSquareText, NotebookPen, SendHorizontal, Sparkles, Star, Trash2, Trophy, Undo2 } from 'lucide-react';
import { Sheet } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useCollection } from '@/data/store';
import { useNow } from '@/app/hooks';
import { addDays, fmtDate, startOfWeek } from '@/lib/time';
import { cn } from '@/lib/utils';
import type { ReportEntryKind } from '@/domain/types';
import { commandOf, interpret } from './interpret';

const KIND: Record<ReportEntryKind, { label: string; icon: React.ReactNode; cls: string }> = {
  conquista: { label: 'Conquista', icon: <Trophy size={12} />, cls: 'text-gold bg-gold-300/10 border-gold-300/40' },
  destaque: { label: 'Destaque', icon: <Star size={12} />, cls: 'text-success bg-success/10 border-success/30' },
  pendencia: { label: 'Pendência', icon: <CalendarClock size={12} />, cls: 'text-orange bg-orange/10 border-orange/30' },
  prioridade: { label: 'Prioridade', icon: <Sparkles size={12} />, cls: 'text-fg bg-surface-3 border-border' },
  anotacao: { label: 'Anotação', icon: <NotebookPen size={12} />, cls: 'text-muted bg-surface-2 border-border' },
};
const ORDER: ReportEntryKind[] = ['conquista', 'destaque', 'pendencia', 'prioridade', 'anotacao'];

type Msg = { id: string; from: 'eu' | 'central'; text?: string; entries?: string[]; at: number };
const STORE = 'ccc:diario-chat';
const OPEN_EVENT = 'ccc:diario-chat-open';
/** Abre o chat de qualquer lugar do app. */
export const openDiarioChat = () => window.dispatchEvent(new Event(OPEN_EVENT));

const uid = () => Math.random().toString(36).slice(2, 10);
const HELLO: Msg = { id: 'hello', from: 'central', at: 0, text: 'Me conte o que aconteceu, do jeito que você fala. Eu separo em conquista, pendência, prioridade… e já coloco no relatório.\n\nEx.: “fechamos 12 matrículas. ficou pendente ligar pros leads de sexta”.\nComandos: resumo · resumo da semana · desfazer' };

function nextMonday(d: string) { return addDays(startOfWeek(d), 7); }

/** Botão do cabeçalho + painel do chat do Diário de bordo. */
export function DiarioChat() {
  const col = useCollection('report_entries');
  const now = useNow();
  const toast = useToast();
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState('');
  const [msgs, setMsgs] = React.useState<Msg[]>(() => {
    try { const m = JSON.parse(localStorage.getItem(STORE) ?? '[]') as Msg[]; return Array.isArray(m) && m.length ? m : [HELLO]; } catch { return [HELLO]; }
  });
  const endRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const byId = React.useMemo(() => Object.fromEntries(col.items.map((e) => [e.id, e])), [col.items]);

  React.useEffect(() => { localStorage.setItem(STORE, JSON.stringify(msgs.slice(-60))); }, [msgs]);
  React.useEffect(() => { const h = () => setOpen(true); window.addEventListener(OPEN_EVENT, h); return () => window.removeEventListener(OPEN_EVENT, h); }, []);
  React.useEffect(() => { if (open) setTimeout(() => endRef.current?.scrollIntoView({ block: 'end' }), 50); }, [open, msgs.length]);

  const say = (m: Omit<Msg, 'id' | 'at'>) => setMsgs((xs) => [...xs, { ...m, id: uid(), at: Date.now() }]);

  function summary(scope: 'hoje' | 'semana') {
    const start = scope === 'hoje' ? now.date : startOfWeek(now.date);
    const list = col.items.filter((e) => (e.kind === 'prioridade' ? e.date > start && e.date <= nextMonday(now.date) : e.date >= start && e.date <= now.date));
    if (!list.length) return scope === 'hoje' ? 'Nada registrado hoje ainda.' : 'Nada registrado nesta semana ainda.';
    const lines = [`${scope === 'hoje' ? 'Hoje' : `Semana (desde ${fmtDate(start).slice(0, 5)})`}:`];
    for (const k of ORDER) {
      const xs = list.filter((e) => e.kind === k);
      if (xs.length) lines.push('', `${KIND[k].label}${xs.length > 1 ? 's' : ''} (${xs.length})`, ...xs.map((e) => `• ${e.text}`));
    }
    return lines.join('\n');
  }

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const raw = text.trim(); if (!raw) return;
    setText(''); say({ from: 'eu', text: raw });
    const c = commandOf(raw);
    if (c?.cmd === 'ajuda') { say({ from: 'central', text: HELLO.text }); return; }
    if (c?.cmd === 'resumo') { say({ from: 'central', text: summary(c.scope) }); return; }
    if (c?.cmd === 'desfazer') {
      const last = [...msgs].reverse().find((m) => m.entries?.some((id) => byId[id]));
      const ids = last?.entries?.filter((id) => byId[id]) ?? [];
      if (!ids.length) { say({ from: 'central', text: 'Não há nada recente para desfazer.' }); return; }
      try { for (const id of ids) await col.remove(id); say({ from: 'central', text: `Pronto, apaguei ${ids.length === 1 ? 'o último registro' : `os ${ids.length} últimos registros`}.` }); }
      catch (er) { say({ from: 'central', text: `Não consegui apagar: ${(er as Error).message}` }); }
      return;
    }
    const parsed = interpret(raw, now.date);
    if (!parsed.length) { say({ from: 'central', text: 'Não entendi. Escreva uma frase sobre o que aconteceu, ou “ajuda”.' }); return; }
    const ids: string[] = [];
    try {
      for (const p of parsed) {
        const created = await col.create({ date: p.kind === 'prioridade' ? nextMonday(now.date) : p.date, kind: p.kind, text: p.text, institution_id: null });
        ids.push(created.id);
      }
      say({ from: 'central', entries: ids });
    } catch (er) {
      say({ from: 'central', text: `Não consegui gravar: ${(er as Error).message}` });
    }
  }

  async function retype(id: string, kind: ReportEntryKind) {
    const e = byId[id]; if (!e || e.kind === kind) return;
    try { await col.update(id, { kind, date: kind === 'prioridade' ? nextMonday(now.date) : e.kind === 'prioridade' ? now.date : e.date }); }
    catch (er) { toast((er as Error).message, 'erro'); }
  }

  return (
    <>
      <Button variant="ghost" size="icon" aria-label="Conversar com o Diário de bordo" title="Diário de bordo" onClick={() => setOpen(true)}><MessageSquareText size={18} /></Button>
      <Sheet open={open} onOpenChange={setOpen} title="Diário de bordo" description="Conte o dia; eu coloco no relatório."
        footer={
          <form onSubmit={send} className="flex w-full items-end gap-2">
            <label htmlFor="diario-chat" className="sr-only">Mensagem para o Diário de bordo</label>
            <textarea id="diario-chat" ref={inputRef} rows={1} className="field max-h-32 min-h-[44px] flex-1 resize-none py-2.5" value={text} placeholder="O que aconteceu?"
              onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`; }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />
            <Button type="submit" size="icon" className="h-11 w-11 shrink-0" aria-label="Enviar" disabled={!text.trim()}><SendHorizontal size={18} /></Button>
          </form>
        }>
        <div className="space-y-3" aria-live="polite">
          {msgs.map((m) => m.from === 'eu' ? (
            <div key={m.id} className="ml-10 rounded-2xl rounded-br-md bg-gold-300/15 px-3.5 py-2 text-sm whitespace-pre-wrap break-words">{m.text}</div>
          ) : m.entries ? (
            <div key={m.id} className="mr-6 space-y-1.5 rounded-2xl rounded-bl-md bg-surface-2 p-3 text-sm">
              <p className="text-xs text-muted">Anotei no relatório:</p>
              {m.entries.map((id) => {
                const e = byId[id];
                if (!e) return <p key={id} className="text-xs italic text-muted">Registro apagado.</p>;
                return (
                  <div key={id} className="flex items-start gap-2">
                    <label className={cn('relative inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold', KIND[e.kind].cls)} title="Trocar tipo">
                      {KIND[e.kind].icon}{KIND[e.kind].label}
                      <select aria-label={`Tipo de: ${e.text}`} className="absolute inset-0 cursor-pointer opacity-0" value={e.kind} onChange={(ev) => retype(id, ev.target.value as ReportEntryKind)}>
                        {ORDER.map((k) => <option key={k} value={k}>{KIND[k].label}</option>)}
                      </select>
                    </label>
                    <span className="min-w-0 flex-1 break-words">{e.text}{e.date !== now.date && <span className="text-xs text-muted"> · {fmtDate(e.date).slice(0, 5)}</span>}</span>
                    <button type="button" className="text-muted hover:text-danger" aria-label={`Apagar: ${e.text}`} onClick={() => col.remove(id).catch((er) => toast(er.message, 'erro'))}><Trash2 size={14} /></button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div key={m.id} className="mr-6 rounded-2xl rounded-bl-md bg-surface-2 px-3.5 py-2 text-sm whitespace-pre-wrap break-words">{m.text}</div>
          ))}
          {msgs.length > 1 && (
            <div className="flex justify-center pt-1">
              <button type="button" className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-fg" onClick={() => setMsgs([HELLO])}><Undo2 size={11} />Limpar conversa (os registros ficam)</button>
            </div>
          )}
          <div ref={endRef} />
        </div>
      </Sheet>
    </>
  );
}
