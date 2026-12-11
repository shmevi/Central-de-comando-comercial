import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { TextField } from '@/components/ui/form';
import { useCollection } from '@/data/store';
import { displayName } from '@/lib/people';
import { fmtPhone } from './format';
import { getWhatsapp, WaAvatar } from './parts';

/** Nova conversa: digita o número (ou escolhe alguém da equipe com telefone), confere se tem WhatsApp e abre. */
export function NewChatDialog({ open, onOpenChange, onOpen }: {
  open: boolean; onOpenChange: (o: boolean) => void; onOpen: (c: { jid: string; name: string; phone: string }) => void;
}) {
  const people = useCollection('people');
  const [number, setNumber] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (open) { setNumber(''); setError(''); } }, [open]);

  const team = people.items
    .filter((p) => p.active !== false && p.phone.replace(/\D/g, '').length >= 10)
    .map((p) => ({ id: p.id, name: displayName(p.name), phone: p.phone }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  async function go(raw: string, name?: string) {
    setBusy(true); setError('');
    try {
      const r = await getWhatsapp().check(raw);
      if (!r.exists || !r.jid) { setError(`O número ${fmtPhone(r.number ?? raw)} não tem WhatsApp.`); return; }
      const phone = r.jid.split('@')[0];
      onOpen({ jid: r.jid, name: name || r.name || fmtPhone(phone), phone });
      onOpenChange(false);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Nova conversa" description="Digite o número com DDD. Sem o +55, a Central entende que é do Brasil."
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
        <Button form="wa-nova" type="submit" disabled={busy || number.replace(/\D/g, '').length < 10}>{busy ? 'Conferindo…' : 'Abrir conversa'}</Button>
      </>}>
      <form id="wa-nova" onSubmit={(e) => { e.preventDefault(); void go(number); }} className="space-y-4">
        <TextField label="Número" inputMode="tel" autoComplete="tel" placeholder="81 99999-0000" value={number} onChange={(e) => setNumber(e.target.value)}
          error={error || undefined} autoFocus />
      </form>
      {team.length > 0 && (
        <div className="mt-5">
          <p className="label mb-2">Da equipe</p>
          <ul className="space-y-1">
            {team.map((p) => (
              <li key={p.id}>
                <button type="button" disabled={busy} onClick={() => void go(p.phone, p.name)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-surface-2">
                  <WaAvatar name={p.name} jid={p.id} size={34} />
                  <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                  <span className="text-xs text-muted">{p.phone}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Dialog>
  );
}
