import * as React from 'react';
import { CloudOff, Loader2, RefreshCw, ShieldAlert, TriangleAlert, X } from 'lucide-react';
import { probe, useNet } from '@/data/net';
import { dismissFailures, OFFLINE } from '@/data/offline';
import { cn } from '@/lib/utils';

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * Faixa logo abaixo do cabeçalho com o estado da conexão (modo offline). Some quando está tudo certo.
 * - sem internet → dados salvos no aparelho + alterações na fila;
 * - internet ok, servidor de dados não → a rede (ex.: 4G da operadora) está bloqueando o supabase.co;
 * - enviando a fila / alteração recusada pelo servidor.
 */
export function NetStatus() {
  const net = useNet();
  const [trying, setTrying] = React.useState(false);
  if (!OFFLINE) return null;
  const retry = async () => { setTrying(true); await probe(); setTrying(false); };
  const queue = net.pending ? ` ${plural(net.pending, 'alteração aguarda', 'alterações aguardam')} envio.` : '';

  let tone: 'warn' | 'info' | 'danger' | null = null;
  let Icon = CloudOff; let text: React.ReactNode = null; let action: React.ReactNode = null;
  if (net.failed.length) {
    tone = 'danger'; Icon = TriangleAlert;
    text = <>{plural(net.failed.length, 'alteração feita sem internet não foi salva', 'alterações feitas sem internet não foram salvas')}: {net.failed[0]}</>;
    action = <button type="button" onClick={dismissFailures} className="net-btn" aria-label="Fechar aviso"><X size={14} /></button>;
  } else if (net.server === false) {
    tone = 'warn';
    if (net.blocked) {
      Icon = ShieldAlert;
      text = <>A internet funciona, mas esta rede não está chegando ao servidor de dados (supabase.co). Acontece em algumas operadoras de celular. Mostrando os dados salvos neste aparelho.{queue}</>;
    } else {
      text = <>Sem conexão. Mostrando os dados salvos neste aparelho.{queue || ' O que você lançar será enviado quando a internet voltar.'}</>;
    }
    action = <button type="button" onClick={retry} disabled={trying} className="net-btn"><RefreshCw size={13} className={cn(trying && 'animate-spin')} />Tentar de novo</button>;
  } else if (net.syncing || net.pending) {
    tone = 'info'; Icon = Loader2;
    text = <>Enviando {plural(net.pending, 'alteração feita', 'alterações feitas')} sem internet…</>;
  }
  if (!tone) return <div role="status" aria-live="polite" className="sr-only" />;

  return (
    <div role="status" aria-live="polite"
      className={cn('flex items-start gap-2.5 border-b px-4 py-2 text-xs leading-snug sm:items-center lg:px-8',
        tone === 'warn' && 'border-orange/30 bg-orange/10 text-fg',
        tone === 'info' && 'border-border/60 bg-surface-2/80 text-muted',
        tone === 'danger' && 'border-danger/40 bg-danger/10 text-fg')}>
      <Icon size={15} aria-hidden className={cn('mt-px shrink-0 sm:mt-0', tone === 'warn' && 'text-orange', tone === 'danger' && 'text-danger', tone === 'info' && 'animate-spin')} />
      <p className="min-w-0 flex-1">{text}</p>
      {action}
    </div>
  );
}
