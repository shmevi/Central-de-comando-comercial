import * as React from 'react';
import { Check, Copy, KeyRound, ShieldOff } from 'lucide-react';
import { Card } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/dialog';
import { DATA_CONFIG, DATA_MODE, supabase } from '@/data/supabaseClient';
import { fmtDateTime } from '@/lib/time';
import { GPT_INSTRUCTIONS } from './text';

/** Token: "ccd_" + 32 bytes aleatórios em base64url. O banco guarda só o SHA-256. */
function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return 'ccd_' + btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function CopyField({ label, value, multiline }: { label: string; value: string; multiline?: boolean }) {
  const toast = useToast();
  const [done, setDone] = React.useState(false);
  const copy = () => navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); toast(`${label} copiado.`); }, () => toast('Não foi possível copiar.', 'erro'));
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted">{label}</span>
        <Button size="sm" variant="ghost" onClick={copy} aria-label={`Copiar ${label}`}>{done ? <Check size={14} /> : <Copy size={14} />}Copiar</Button>
      </div>
      {multiline
        ? <pre className="panel max-h-40 overflow-auto whitespace-pre-wrap break-words p-3 text-xs">{value}</pre>
        : <code className="panel block break-all p-3 text-xs">{value}</code>}
    </div>
  );
}

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <li className="flex gap-3">
    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-gold-300/15 text-xs font-bold text-gold" aria-hidden>{n}</span>
    <div className="min-w-0 flex-1 space-y-2 text-sm"><p className="font-medium">{title}</p>{children}</div>
  </li>
);

/** Configurações › ChatGPT: token pessoal e passo a passo para criar o GPT que preenche o Diário de bordo. */
export function ChatGPTSettings() {
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const [info, setInfo] = React.useState<{ created_at: string; last_used_at: string | null } | null | undefined>(undefined);
  const [token, setToken] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const base = `${(DATA_CONFIG.url ?? '').replace(/\/$/, '')}/functions/v1/diario-gpt`;

  const load = React.useCallback(async () => {
    const { data, error } = await supabase().from('gpt_tokens').select('created_at,last_used_at').maybeSingle();
    if (error) { setInfo(null); toast(`Não foi possível ler o token: ${error.message}`, 'erro'); return; }
    setInfo(data ?? null);
  }, [toast]);
  React.useEffect(() => { if (DATA_MODE === 'supabase') void load(); }, [load]);

  if (DATA_MODE !== 'supabase') {
    return <Card className="p-5 text-sm text-muted">A integração com o ChatGPT precisa do app conectado ao Supabase (os dados deste modo ficam só neste navegador). No Diário de bordo, use <b className="text-fg">Importar do ChatGPT</b>.</Card>;
  }

  async function generate() {
    if (info && !(await confirm({ title: 'Gerar novo token', message: 'O token atual para de funcionar na hora. Você vai precisar colar o novo na Ação do GPT.', confirmLabel: 'Gerar novo', danger: true }))) return;
    setBusy(true);
    try {
      const t = newToken();
      const sb = supabase();
      const del = await sb.from('gpt_tokens').delete().not('created_at', 'is', null);
      if (del.error) throw del.error;
      const ins = await sb.from('gpt_tokens').insert({ token_hash: await sha256Hex(t) });
      if (ins.error) throw ins.error;
      setToken(t); await load();
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setBusy(false); }
  }
  async function revoke() {
    if (!(await confirm({ title: 'Desconectar ChatGPT', message: 'O GPT deixa de conseguir gravar no diário até você gerar outro token.', confirmLabel: 'Desconectar', danger: true }))) return;
    const { error } = await supabase().from('gpt_tokens').delete().not('created_at', 'is', null);
    if (error) { toast(error.message, 'erro'); return; }
    setToken(null); setInfo(null); toast('ChatGPT desconectado.');
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
      {confirmNode}
      <Card className="p-5">
        <h2 className="font-display text-base font-semibold tracking-wide">IA no Diário de bordo</h2>
        <p className="mt-1 text-xs text-muted">Converse com o Claude (ou um GPT seu, se a sua conta do ChatGPT ainda puder criar GPTs) e ele grava conquistas, pendências e prioridades direto em Relatórios. Usa a sua assinatura: sem custo de API.</p>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          {info === undefined ? <span className="text-muted">Verificando…</span> : info ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">
              <Check size={12} />Conectado · {info.last_used_at ? `último uso ${fmtDateTime(info.last_used_at)}` : 'ainda não usado'}
            </span>
          ) : <span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs text-muted">Sem token</span>}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={busy || info === undefined} onClick={generate}><KeyRound size={16} />{info ? 'Gerar novo token' : 'Gerar token'}</Button>
          {info && <Button variant="ghost" onClick={revoke}><ShieldOff size={16} />Desconectar</Button>}
        </div>
        {token && (
          <div role="status" className="mt-4 space-y-2 rounded-xl border border-gold-300/40 bg-gold-300/5 p-3">
            <CopyField label="Token" value={token} />
            <CopyField label="URL do conector Claude" value={`${base}/mcp/${token}`} />
            <p className="text-xs text-muted">Copie agora: por segurança eles não aparecem de novo. A URL do conector contém o token: trate-a como senha. Se perder, gere outro.</p>
          </div>
        )}
      </Card>

      <div className="space-y-6">
      <Card className="p-5">
        <h2 className="font-display text-base font-semibold tracking-wide">Como conectar no Claude (uma vez)</h2>
        <ol className="mt-4 space-y-5">
          <Step n={1} title="Gere o token e copie a “URL do conector Claude”">
            <p className="text-xs text-muted">Ela só aparece logo depois de gerar o token.</p>
          </Step>
          <Step n={2} title="No Claude: Configurações › Conectores › Adicionar conector personalizado">
            <p className="text-xs text-muted">Nome: “Diário Comercial”. Em URL, cole a URL do conector. Deixe a parte de OAuth em branco.</p>
          </Step>
          <Step n={3} title="Ative o conector na conversa e teste">
            <p className="text-xs text-muted">Ex.: “o que tem no diário desta semana?”. As regras do diário (tipos, confirmação antes de gravar, datas) já vêm do próprio conector.</p>
          </Step>
        </ol>
      </Card>
      <Card className="p-5">
        <h2 className="font-display text-base font-semibold tracking-wide">Como criar o GPT (uma vez)</h2>
        <ol className="mt-4 space-y-5">
          <Step n={1} title="No ChatGPT: Explorar GPTs › Criar › Configurar">
            <p className="text-xs text-muted">Nome sugerido: “Diário Comercial”. Em Instruções, cole:</p>
            <CopyField label="Instruções" value={GPT_INSTRUCTIONS} multiline />
          </Step>
          <Step n={2} title="Criar nova ação › Importar de URL">
            <CopyField label="URL do esquema" value={`${base}/openapi`} />
          </Step>
          <Step n={3} title="Autenticação: Chave de API › Bearer">
            <p className="text-xs text-muted">Cole o token gerado ao lado. Em “Política de privacidade”, use o endereço do app.</p>
          </Step>
          <Step n={4} title="Salvar como “Somente eu” e testar">
            <p className="text-xs text-muted">Ex.: “hoje fechamos 12 matrículas e ficou pendente ligar para os leads de sexta”. Na primeira vez, o ChatGPT pede para permitir o acesso: escolha “Sempre permitir”.</p>
          </Step>
        </ol>
      </Card>
      </div>
    </div>
  );
}
