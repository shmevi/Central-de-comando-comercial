import * as React from 'react';
import { Check, Copy, KeyRound, ShieldOff } from 'lucide-react';
import { Card } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/dialog';
import { DATA_CONFIG, DATA_MODE, supabase } from '@/data/supabaseClient';
import { fmtDateTime } from '@/lib/time';

/** Chave: "ccm_" + 32 bytes aleatórios (base64url). O banco guarda só o SHA-256. */
function newKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return 'ccm_' + btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function CopyBox({ value, label }: { value: string; label: string }) {
  const toast = useToast();
  const [ok, setOk] = React.useState(false);
  return (
    <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-2 p-2 pl-3">
      <code className="min-w-0 flex-1 break-all text-xs">{value}</code>
      <Button size="sm" variant="secondary" aria-label={`Copiar ${label}`} onClick={() => navigator.clipboard.writeText(value).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); toast(`${label} copiado.`); }, () => toast('Não foi possível copiar.', 'erro'))}>
        {ok ? <Check size={14} /> : <Copy size={14} />}Copiar
      </Button>
    </div>
  );
}

/** Configurações › Conexão com IA: chave pessoal do servidor MCP e passo a passo para o Claude. */
export function AiSettings() {
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const [info, setInfo] = React.useState<{ created_at: string; last_used_at: string | null } | null | undefined>(undefined);
  const [url, setUrl] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const base = `${(DATA_CONFIG.url ?? '').replace(/\/$/, '')}/functions/v1/central-mcp`;

  const load = React.useCallback(async () => {
    const { data, error } = await supabase().from('ai_tokens').select('created_at,last_used_at').maybeSingle();
    if (error) { setInfo(null); toast(`Não foi possível ler a conexão: ${error.message}`, 'erro'); return; }
    setInfo(data ?? null);
  }, [toast]);
  React.useEffect(() => { if (DATA_MODE === 'supabase') void load(); }, [load]);

  if (DATA_MODE !== 'supabase') return <Card className="p-5 text-sm text-muted">A conexão com IA precisa do app conectado ao Supabase: neste modo os dados ficam só neste navegador.</Card>;

  async function generate() {
    if (info && !(await confirm({ title: 'Gerar novo endereço', message: 'O endereço atual para de funcionar na hora. Você vai precisar trocar o endereço do conector no Claude.', confirmLabel: 'Gerar novo', danger: true }))) return;
    setBusy(true);
    try {
      const k = newKey(); const sb = supabase();
      const del = await sb.from('ai_tokens').delete().not('created_at', 'is', null); if (del.error) throw del.error;
      const ins = await sb.from('ai_tokens').insert({ token_hash: await sha256Hex(k) }); if (ins.error) throw ins.error;
      setUrl(`${base}/${k}`); await load();
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setBusy(false); }
  }
  async function revoke() {
    if (!(await confirm({ title: 'Desconectar IA', message: 'O Claude deixa de conseguir ler e atualizar o diário e as metas até você gerar outro endereço.', confirmLabel: 'Desconectar', danger: true }))) return;
    const { error } = await supabase().from('ai_tokens').delete().not('created_at', 'is', null);
    if (error) { toast(error.message, 'erro'); return; }
    setUrl(null); setInfo(null); toast('IA desconectada.');
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
      {confirmNode}
      <Card className="p-5">
        <h2 className="font-display text-base font-semibold tracking-wide">Conexão com IA</h2>
        <p className="mt-1 text-sm text-muted">Deixa o Claude registrar no Diário de bordo e atualizar suas Metas pelo chat: avanços, etapas, hábitos e livros com nota e review.</p>
        <p className="mt-3 text-sm">{info === undefined ? <span className="text-muted">Verificando…</span> : info ? <span className="text-success">Conectado · {info.last_used_at ? `último uso ${fmtDateTime(info.last_used_at)}` : 'ainda não usado'}</span> : <span className="text-muted">Sem conexão</span>}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={busy || info === undefined} onClick={generate}><KeyRound size={16} />{info ? 'Gerar novo endereço' : 'Gerar endereço'}</Button>
          {info && <Button variant="ghost" onClick={revoke}><ShieldOff size={16} />Desconectar</Button>}
        </div>
        {url && (
          <div role="status" className="mt-4 space-y-2">
            <CopyBox value={url} label="Endereço" />
            <p className="text-xs text-muted">Copie agora: ele contém a sua chave e não aparece de novo. Quem tiver esse endereço consegue mexer no seu diário e nas metas, então não compartilhe.</p>
          </div>
        )}
      </Card>
      <Card className="p-5">
        <h2 className="font-display text-base font-semibold tracking-wide">No Claude (uma vez)</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
          <li>No claude.ai, abra <b>Configurações › Conectores</b> e clique em <b>Adicionar conector personalizado</b>.</li>
          <li>Nome: <b>Central de Comando</b>. URL: cole o endereço gerado ao lado. Salve.</li>
          <li>Numa conversa, ative o conector no botão de ferramentas. Na primeira vez que ele for usar, permita.</li>
        </ol>
        <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-muted">Exemplos</p>
        <ul className="mt-2 space-y-1.5 text-sm text-muted">
          <li>“Registra no diário: fechamos 12 matrículas hoje e ficou pendente ligar para os leads de sexta.”</li>
          <li>“Guardei mais R$ 1.500 na reserva de emergência.”</li>
          <li>“Terminei Hábitos Atômicos, nota 5. Review: …”</li>
          <li>“Como estão minhas metas?”</li>
        </ul>
      </Card>
    </div>
  );
}
