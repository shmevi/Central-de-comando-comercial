import { useCollection } from '@/data/store';
import { signatureOf, useGoogleCalendar } from './useGoogleCalendar';

/** Mantém o Google Agenda em dia em qualquer tela (Agenda e Reuniões já fazem isso sozinhas). */
export function GoogleAutoSync() {
  const events = useCollection('agenda_events');
  const meetings = useCollection('meetings');
  useGoogleCalendar(events.loaded && meetings.loaded ? signatureOf(events.items, meetings.items) : null);
  return null;
}
