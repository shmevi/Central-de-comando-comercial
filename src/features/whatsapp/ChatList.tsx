import * as React from 'react';
import { MessageSquarePlus, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/misc';
import { SearchInput } from '@/components/ui/search';
import { cn } from '@/lib/utils';
import type { WaChat } from '@/integrations/whatsapp/client';
import { chatTime, fmtPhone, previewOf } from './format';
import { WaAvatar } from './parts';

type Filter = 'todas' | 'nao_lidas' | 'grupos';

export function ChatList({ chats, selected, onSelect, onNew, loading, className }: {
  chats: WaChat[]; selected: string | null; onSelect: (jid: string) => void; onNew: () => void; loading: boolean; className?: string;
}) {
  const [q, setQ] = React.useState('');
  const [filter, setFilter] = React.useState<Filter>('todas');
  const unread = chats.filter((c) => c.unread > 0).length;
  const groups = chats.filter((c) => c.isGroup).length;
  const needle = q.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  const list = chats.filter((c) => (filter === 'nao_lidas' ? c.unread > 0 : filter === 'grupos' ? c.isGroup : true))
    .filter((c) => !needle || c.name.toLowerCase().includes(needle) || (digits.length >= 3 && c.phone.includes(digits)) || c.lastText.toLowerCase().includes(needle));
  const now = Date.now();

  return (
    <section aria-label="Conversas" className={cn('flex min-h-0 flex-col', className)}>
      <div className="space-y-2.5 border-b border-border/60 p-3">
        <div className="flex items-center gap-2">
          <SearchInput id="wa-busca" value={q} onChange={setQ} placeholder="Buscar conversa ou número" label="Buscar conversa" className="min-w-0 flex-1" />
          <Button size="icon" variant="secondary" onClick={onNew} aria-label="Nova conversa" title="Nova conversa"><MessageSquarePlus size={18} /></Button>
        </div>
        <Segmented label="Filtrar conversas" value={filter} onChange={setFilter}
          options={[{ value: 'todas', label: 'Todas' }, { value: 'nao_lidas', label: 'Não lidas', count: unread }, { value: 'grupos', label: 'Grupos', count: groups }]} />
      </div>
      <ul className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-1.5">
        {loading && !chats.length && Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex items-center gap-3 px-2.5 py-2.5" aria-hidden>
            <span className="h-11 w-11 animate-pulse rounded-full bg-surface-2" />
            <span className="flex-1 space-y-2"><span className="block h-3 w-2/5 animate-pulse rounded bg-surface-2" /><span className="block h-3 w-4/5 animate-pulse rounded bg-surface-2" /></span>
          </li>
        ))}
        {!loading && !list.length && (
          <li className="px-4 py-10 text-center text-sm text-muted">
            {chats.length ? 'Nenhuma conversa com esse filtro.' : 'Nenhuma conversa ainda.'}
          </li>
        )}
        {list.map((c) => {
          const on = c.jid === selected;
          return (
            <li key={c.jid}>
              <button type="button" onClick={() => onSelect(c.jid)} aria-current={on ? 'true' : undefined}
                aria-label={`${c.name}${c.unread ? `, ${c.unread} não lida${c.unread > 1 ? 's' : ''}` : ''}`}
                className={cn('group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition',
                  on ? 'bg-surface-3 shadow-[inset_3px_0_0_rgb(var(--gold-300))]' : 'hover:bg-surface-2')}>
                <WaAvatar name={c.name} jid={c.jid} group={c.isGroup} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate font-semibold">
                      {c.isGroup && <Users size={13} className="shrink-0 text-muted" aria-hidden />}
                      <span className="truncate">{c.name}</span>
                    </span>
                    <span className={cn('shrink-0 text-[11px] tabular-nums', c.unread ? 'font-semibold text-gold' : 'text-muted')}>{chatTime(c.lastAt, now)}</span>
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5">
                    <span className={cn('min-w-0 flex-1 truncate text-sm', c.unread ? 'text-fg' : 'text-muted')}>
                      {c.lastFromMe && previewOf(c) && <span className="text-muted">Você: </span>}{previewOf(c) || (c.phone ? fmtPhone(c.phone) : '')}
                    </span>
                    {c.unread > 0 && (
                      <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-gold-gradient px-1.5 text-[11px] font-bold tabular-nums on-gold" aria-hidden>
                        {c.unread > 99 ? '99+' : c.unread}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
