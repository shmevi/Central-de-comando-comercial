import * as React from 'react';
import { CalendarDays } from 'lucide-react';
import { Card } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';
import { DATA_MODE } from '@/data';
import { callGoogle, connectGoogle, GoogleError, parseGoogleReturn, type GoogleReply } from '@/integrations/google/client';
import { fmtDateTime } from '@/lib/time';

/** A volta do Google é usada uma única vez, mesmo que o React monte a tela duas vezes. */
let finishing: Promise<GoogleReply> | null = null;
function finishReturn(): Promise<GoogleReply> | null {
  const back = parseGoogleReturn(window.location.hash);
  if (!back) return finishing;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  finishing = 'erro' in back
    ? Promise.reject(new GoogleError('denied', back.erro === 'access_denied' ? 'A autorização foi cancelada no Google.' : 'O Google não concluiu a autorização. Tente de novo.'))
    : callGoogle({ op: 'finish', code: back.code, state: back.state });
  return finishing;
}

export function GoogleCalendarSection() {
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const [info, setInfo] = React.useState<GoogleReply | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try { setInfo(await callGoogle({ op: 'status' })); setProblem(null); }
    catch (e) { setProblem((e as Error).message); }
  }, []);

  React.useEffect(() => {
    if (DATA_MODE !== 'supabase') return;
    const back = finishReturn();
    if (!back) { void load(); return; }
    setBusy(true);
    back.then(async () => {
      toast('Google Agenda conectado.');
      await callGoogle({ op: 'sync' }).catch((e) => toast((e as Error).message, 'erro'));
    })
      .catch((e) => toast((e as Error).message, 'erro'))
      .finally(() => { finishing = null; setBusy(false); void load(); });
  }, [load, toast]);

  if (DATA_MODE !== 'supabase') return null;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast((e as Error).message, 'erro'); }
    finally { setBusy(false); }
  };
  const connect = () => act(connectGoogle);
  const sync = () => act(async () => {
    const r = await callGoogle({ op: 'sync' });
    await load();
    toast(r.pushed?.pending ? 'Sincronização parcial: clique de novo para enviar o restante.' : 'Google Agenda sincronizado.');
  });
  const disconnect = async () => {
    if (!(await confirm({ title: 'Desconectar o Google Agenda', message: 'A Central deixa de mostrar e de enviar eventos. O que já foi enviado continua no seu Google Agenda.', danger: true, confirmLabel: 'Desconectar' }))) return;
    await act(async () => { await callGoogle({ op: 'disconnect' }); await load(); toast('Google Agenda desconectado.'); });
  };

  return (
    <Card className="p-5">
      <h2 className="flex items-center gap-2 font-display text-base font-semibold tracking-wide"><CalendarDays size={16} className="text-gold" aria-hidden />Google Agenda</h2>
      <p className="mt-1 text-xs text-muted">Seus eventos do Google aparecem na Agenda da Central, e os eventos e reuniões da Central vão para o seu calendário principal. De reuniões vão só título e horário. A sincronização é automática.</p>
      <div className="mt-3 space-y-3 text-sm">
        {problem ? <p role="alert" className="text-danger">{problem}</p> : !info ? <p role="status" className="text-muted">Conferindo…</p> : info.connected ? (
          <>
            <p>Conectado como <strong className="break-all">{info.account}</strong>{info.lastSyncAt && <span className="text-muted"> · sincronizado em {fmtDateTime(info.lastSyncAt)}</span>}</p>
            {info.needsReconnect && <p role="alert" className="text-orange">O Google pediu uma nova autorização. Clique em Reconectar.</p>}
            <div className="flex flex-wrap gap-2">
              {info.needsReconnect
                ? <Button size="sm" disabled={busy} onClick={connect}>Reconectar</Button>
                : <Button size="sm" variant="secondary" disabled={busy} onClick={sync}>Sincronizar agora</Button>}
              <Button size="sm" variant="ghost" disabled={busy} onClick={disconnect}>Desconectar</Button>
            </div>
          </>
        ) : <Button size="sm" disabled={busy} onClick={connect}>Conectar Google Agenda</Button>}
      </div>
      {confirmNode}
    </Card>
  );
}
