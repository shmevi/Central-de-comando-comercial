import * as React from 'react';
import { Copy, Eye, EyeOff, ExternalLink, KeyRound, Lock, Pencil, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { useCollection } from '@/data/store';
import { PageHeader, Card, EmptyState, Loading } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Dialog, useConfirm } from '@/components/ui/dialog';
import { TextField, TextArea } from '@/components/ui/form';
import { SearchInput } from '@/components/ui/search';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { createMeta, decrypt, encrypt, generatePassword, strength, unlock, type VaultSecret } from '@/features/vault/crypto';

/** Chave só na memória; tranca sozinho após 10 min sem uso ou ao recarregar o app. */
const IDLE_MS = 10 * 60_000;
let sessionKey: CryptoKey | null = null;
let lastUse = 0;
const keyAlive = () => (sessionKey && Date.now() - lastUse < IDLE_MS ? sessionKey : (sessionKey = null));

type Item = VaultSecret & { id: string };
const EMPTY: VaultSecret = { title: '', login: '', password: '', url: '', notes: '', category: '' };
const STRENGTH = [{ label: 'Fraca', cls: 'bg-danger' }, { label: 'Razoável', cls: 'bg-orange' }, { label: 'Boa', cls: 'bg-warning' }, { label: 'Forte', cls: 'bg-success' }];

function copy(text: string, what: string, toast: ReturnType<typeof useToast>) {
  navigator.clipboard.writeText(text).then(() => toast(`${what} copiado.`), () => toast('Não foi possível copiar.', 'erro'));
}

/** Tela de criar / destrancar o cofre. */
function LockScreen({ hasVault, onKey }: { hasVault: boolean; onKey: (k: CryptoKey) => void }) {
  const keys = useCollection('vault_keys');
  const [pw, setPw] = React.useState('');
  const [pw2, setPw2] = React.useState('');
  const [err, setErr] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    if (!hasVault) {
      if (pw.length < 8) return setErr('Use pelo menos 8 caracteres.');
      if (pw !== pw2) return setErr('As duas senhas não são iguais.');
    }
    setBusy(true);
    try {
      if (hasVault) {
        const k = await unlock(pw, keys.items[0]);
        if (!k) { setErr('Senha mestra incorreta.'); return; }
        onKey(k);
      } else {
        const { meta, key } = await createMeta(pw);
        await keys.create(meta);
        onKey(key);
      }
    } catch (er) { setErr((er as Error).message); } finally { setBusy(false); }
  }
  return (
    <Card className="mx-auto max-w-md p-6">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-gold-300/15 text-gold"><Lock size={20} /></span>
        <div>
          <h2 className="font-display text-lg font-semibold tracking-wide">{hasVault ? 'Cofre trancado' : 'Criar cofre de senhas'}</h2>
          <p className="text-xs text-muted">{hasVault ? 'Digite a senha mestra para ver suas senhas.' : 'Escolha uma senha mestra. Ela protege todas as outras.'}</p>
        </div>
      </div>
      <form onSubmit={submit} className="space-y-3">
        <TextField label="Senha mestra" type="password" autoComplete={hasVault ? 'current-password' : 'new-password'} autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
        {!hasVault && <TextField label="Repita a senha mestra" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />}
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
        <Button type="submit" className="w-full" disabled={busy || !pw}>{busy ? 'Aguarde…' : hasVault ? 'Destrancar' : 'Criar cofre'}</Button>
      </form>
      {!hasVault && (
        <p className="mt-4 rounded-xl border border-orange/30 bg-orange/5 p-3 text-xs">
          <b>Importante:</b> a senha mestra não fica salva em lugar nenhum. Se você esquecer, ninguém consegue recuperar as senhas guardadas (nem o suporte). Anote em local seguro.
        </p>
      )}
    </Card>
  );
}

function ItemDialog({ open, item, onClose, onSave }: { open: boolean; item: Item | null; onClose: () => void; onSave: (v: VaultSecret) => Promise<void> }) {
  const [d, setD] = React.useState<VaultSecret>(EMPTY);
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (open) { setD(item ? { ...EMPTY, ...item } : EMPTY); setShow(!item); } }, [open, item]);
  const set = (k: keyof VaultSecret, v: string) => setD((x) => ({ ...x, [k]: v }));
  const st = d.password ? STRENGTH[strength(d.password)] : null;
  async function save() { setBusy(true); try { await onSave(d); } finally { setBusy(false); } }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={item ? 'Editar senha' : 'Nova senha'}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button disabled={busy || !d.title.trim() || !d.password} onClick={save}>Salvar</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField className="sm:col-span-2" label="Nome" placeholder="Ex.: Instagram CPPEM" required value={d.title} onChange={(e) => set('title', e.target.value)} />
        <TextField label="Login / e-mail" autoComplete="off" value={d.login} onChange={(e) => set('login', e.target.value)} />
        <TextField label="Categoria" placeholder="Ex.: Redes sociais" value={d.category} onChange={(e) => set('category', e.target.value)} />
        <div className="sm:col-span-2">
          <label htmlFor="cofre-senha" className="mb-1.5 block text-sm font-medium">Senha</label>
          <div className="flex gap-2">
            <input id="cofre-senha" className="field font-mono" type={show ? 'text' : 'password'} autoComplete="new-password" value={d.password} onChange={(e) => set('password', e.target.value)} />
            <Button type="button" variant="secondary" size="icon" className="h-10 w-10 shrink-0" aria-label={show ? 'Esconder senha' : 'Mostrar senha'} onClick={() => setShow(!show)}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</Button>
            <Button type="button" variant="secondary" size="icon" className="h-10 w-10 shrink-0" aria-label="Gerar senha forte" title="Gerar senha forte" onClick={() => { set('password', generatePassword(16)); setShow(true); }}><RefreshCw size={16} /></Button>
          </div>
          {st && <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted"><span className={cn('h-1.5 w-12 rounded-full', st.cls)} />{st.label}</div>}
        </div>
        <TextField className="sm:col-span-2" label="Site (opcional)" placeholder="https://…" value={d.url} onChange={(e) => set('url', e.target.value)} />
        <TextArea className="sm:col-span-2" label="Observações" value={d.notes} onChange={(e) => set('notes', e.target.value)} />
      </div>
    </Dialog>
  );
}

function Row({ it, onEdit, onDelete }: { it: Item; onEdit: () => void; onDelete: () => void }) {
  const toast = useToast();
  const [show, setShow] = React.useState(false);
  const href = /^https?:\/\//i.test(it.url) ? it.url : it.url ? `https://${it.url}` : '';
  return (
    <li><Card className="p-4">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-surface-2 font-semibold text-gold" aria-hidden>{it.title.charAt(0).toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{it.title}</span>
            {it.category && <span className="chip border-border text-[11px]">{it.category}</span>}
            {href && <a href={href} target="_blank" rel="noopener noreferrer" className="text-muted hover:text-fg" aria-label={`Abrir site de ${it.title}`}><ExternalLink size={13} /></a>}
          </div>
          {it.login && (
            <button type="button" className="mt-1 flex max-w-full items-center gap-1.5 text-sm text-muted hover:text-fg" onClick={() => copy(it.login, 'Login', toast)} aria-label={`Copiar login de ${it.title}`}>
              <span className="truncate">{it.login}</span><Copy size={12} className="shrink-0" />
            </button>
          )}
          <div className="mt-1 flex items-center gap-1.5">
            <code className="truncate font-mono text-sm">{show ? it.password : '••••••••••'}</code>
            <button type="button" className="text-muted hover:text-fg" aria-label={show ? 'Esconder senha' : `Mostrar senha de ${it.title}`} onClick={() => setShow(!show)}>{show ? <EyeOff size={14} /> : <Eye size={14} />}</button>
          </div>
          {it.notes && <p className="mt-1.5 whitespace-pre-wrap break-words text-xs text-muted">{it.notes}</p>}
        </div>
        <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
          <Button size="sm" onClick={() => copy(it.password, 'Senha', toast)} aria-label={`Copiar senha de ${it.title}`}><Copy size={14} />Senha</Button>
          <div className="flex">
            <Button variant="ghost" size="icon" aria-label={`Editar ${it.title}`} onClick={onEdit}><Pencil size={15} /></Button>
            <Button variant="ghost" size="icon" aria-label={`Excluir ${it.title}`} onClick={onDelete}><Trash2 size={15} /></Button>
          </div>
        </div>
      </div>
    </Card></li>
  );
}

export default function Senhas() {
  const items = useCollection('vault_items');
  const keys = useCollection('vault_keys');
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const [key, setKey] = React.useState<CryptoKey | null>(() => keyAlive());
  const [list, setList] = React.useState<Item[] | null>(null);
  const [q, setQ] = React.useState('');
  const [edit, setEdit] = React.useState<Item | null | 'new'>(null);

  const useKey = React.useCallback((k: CryptoKey) => { sessionKey = k; lastUse = Date.now(); setKey(k); }, []);
  const lock = React.useCallback(() => { sessionKey = null; setKey(null); setList(null); }, []);

  // Tranca sozinho depois de 10 min parado.
  React.useEffect(() => {
    if (!key) return;
    const touch = () => { lastUse = Date.now(); };
    const t = setInterval(() => { if (!keyAlive()) { lock(); toast('Cofre trancado por inatividade.'); } }, 15_000);
    window.addEventListener('pointerdown', touch); window.addEventListener('keydown', touch);
    return () => { clearInterval(t); window.removeEventListener('pointerdown', touch); window.removeEventListener('keydown', touch); };
  }, [key, lock, toast]);

  // Decifra a lista sempre que muda.
  React.useEffect(() => {
    if (!key) return;
    let alive = true;
    Promise.all(items.items.map(async (x) => {
      try { return { ...EMPTY, ...(await decrypt<VaultSecret>(key, x.iv, x.data)), id: x.id }; } catch { return null; }
    })).then((xs) => { if (alive) setList((xs.filter(Boolean) as Item[]).sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))); });
    return () => { alive = false; };
  }, [key, items.items]);

  const loaded = items.loaded && keys.loaded;
  const hasVault = keys.items.length > 0;
  const term = q.trim().toLowerCase();
  const shown = (list ?? []).filter((x) => !term || [x.title, x.login, x.url, x.category, x.notes].some((v) => v.toLowerCase().includes(term)));

  async function save(v: VaultSecret) {
    if (!key) return;
    const clean = { ...v, title: v.title.trim(), login: v.login.trim(), url: v.url.trim(), category: v.category.trim() };
    try {
      const enc = await encrypt(key, clean);
      if (edit && edit !== 'new') await items.update(edit.id, enc); else await items.create(enc);
      toast('Senha salva.'); setEdit(null);
    } catch (e) { toast((e as Error).message, 'erro'); }
  }
  async function del(it: Item) {
    if (await confirm({ title: 'Excluir senha', message: `Excluir “${it.title}”? Esta ação não pode ser desfeita.`, danger: true, confirmLabel: 'Excluir' })) {
      items.remove(it.id).then(() => toast('Senha excluída.'), (e) => toast(e.message, 'erro'));
    }
  }

  return (
    <div>
      <PageHeader title="Senhas" eyebrow="Sistema" subtitle={key ? `${list?.length ?? 0} ${list?.length === 1 ? 'login guardado' : 'logins guardados'} · criptografado neste aparelho` : 'Cofre criptografado com senha mestra'}
        actions={key && <>
          <Button variant="ghost" onClick={lock}><Lock size={16} />Trancar</Button>
          <Button onClick={() => setEdit('new')}><Plus size={16} />Nova senha</Button>
        </>} />
      {!loaded ? <Loading /> : !key ? <LockScreen hasVault={hasVault} onKey={useKey} /> : list === null ? <Loading label="Abrindo o cofre…" /> : (
        <>
          {list.length > 0 && <SearchInput id="busca-senhas" className="mb-4 max-w-md" value={q} onChange={setQ} placeholder="Buscar por nome, login ou categoria…" label="Buscar senhas" />}
          {list.length === 0 ? (
            <EmptyState icon={<KeyRound size={20} />} title="Nenhuma senha guardada" description="Guarde logins de redes sociais, sistemas e fornecedores. Tudo fica criptografado com a sua senha mestra." action={<Button onClick={() => setEdit('new')}><Plus size={16} />Nova senha</Button>} />
          ) : shown.length === 0 ? <p className="text-sm text-muted">Nada encontrado para “{q}”.</p> : (
            <ul className="grid gap-2 lg:grid-cols-2">{shown.map((it) => <Row key={it.id} it={it} onEdit={() => setEdit(it)} onDelete={() => del(it)} />)}</ul>
          )}
          {items.items.length > (list?.length ?? 0) && <p className="mt-3 text-xs text-orange">{items.items.length - list.length} item(ns) não puderam ser abertos com esta senha mestra.</p>}
          <p className="mt-6 flex items-center gap-1.5 text-xs text-muted"><ShieldCheck size={13} />O conteúdo é criptografado antes de sair do aparelho. O cofre tranca sozinho após 10 minutos parado.</p>
        </>
      )}
      <ItemDialog open={edit !== null} item={edit && edit !== 'new' ? edit : null} onClose={() => setEdit(null)} onSave={save} />
      {confirmNode}
    </div>
  );
}
