import * as React from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ExternalLink } from 'lucide-react';
import { useCollection } from '@/data/store';
import { useScope } from '@/app/scope';
import { Card } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { connectGoogle } from '@/integrations/google/client';
import { addDays, fmtDate, todayISO } from '@/lib/time';
import { signatureOf, useGoogleCalendar } from './useGoogleCalendar';

const DAYS = 30;
const FIRST = 6;
type Row = { id: string; date: string; start: string; end: string; title: string; allDay: boolean; link?: string };

/** Compromissos de hoje aos próximos 30 dias: os do Google Agenda e os eventos da Agenda da Central. Também mantém a sincronização nesta tela. */
export function Compromissos({ query }: { query: string }) {
  const meetings = useCollection('meetings');
  const agenda = useCollection('agenda_events');
  const { matches } = useScope();
  const toast = useToast();
  const [all, setAll] = React.useState(false);
  const from = todayISO(), to = addDays(from, DAYS);
  const google = useGoogleCalendar(meetings.loaded && agenda.loaded ? signatureOf(meetings.items, agenda.items) : null, from, to);

  // Evento de vários dias chega como um item por dia (id@data): aqui basta o primeiro.
  const seen = new Set<string>();
  const fromGoogle: Row[] = google.events.filter((g) => {
    const id = g.id.slice(0, g.id.lastIndexOf('@'));
    return !seen.has(id) && !!seen.add(id);
  });
  const own: Row[] = agenda.items.filter((e) => e.date >= from && e.date <= to && matches(e.institution_id))
    .map((e) => ({ id: e.id, date: e.date, start: e.start, end: e.end, title: e.title, allDay: false }));
  const rows = [...own, ...fromGoogle].filter((r) => r.title.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const canConnect = google.phase === 'disconnected' || google.phase === 'reconnect';
  const connect = () => { connectGoogle().catch((e) => toast((e as Error).message, 'erro')); };

  return (
    <Card className="mb-5 p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-base font-semibold tracking-wide"><CalendarDays size={16} className="text-gold" aria-hidden />Meus compromissos</h2>
        {canConnect ? <Button size="sm" variant="secondary" onClick={connect}>{google.phase === 'reconnect' ? 'Reconectar Google Agenda' : 'Conectar Google Agenda'}</Button>
          : <span className="text-xs text-muted">Próximos {DAYS} dias</span>}
      </div>
      {google.error && <p role="alert" className="mb-2 text-sm text-orange">{google.error}</p>}
      {rows.length === 0 ? <p className="text-sm text-muted">{google.phase === 'loading' || agenda.loading ? 'Carregando…' : 'Nenhum compromisso no período.'}</p> : (
        <ul className="divide-y divide-border/60 text-sm">
          {(all ? rows : rows.slice(0, FIRST)).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="w-44 shrink-0 text-xs text-muted">{r.date === from ? 'Hoje' : fmtDate(r.date)} · {r.allDay ? 'Dia inteiro' : `${r.start}–${r.end}`}</span>
              <span className="min-w-0 flex-1 break-words font-medium">{r.title}</span>
              {r.link?.startsWith('https://')
                ? <a href={r.link} target="_blank" rel="noopener noreferrer" className="chip border-border bg-surface-2" aria-label={`Abrir ${r.title} no Google Agenda`}>Google <ExternalLink size={11} aria-hidden /></a>
                : <Link to={`/agenda?data=${r.date}`} className="chip border-gold-300/50" aria-label={`Ver ${r.title} na Agenda`}>Agenda</Link>}
            </li>
          ))}
        </ul>
      )}
      {rows.length > FIRST && <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll(!all)}>{all ? 'Mostrar menos' : `Ver todos (${rows.length})`}</Button>}
    </Card>
  );
}
