import * as React from 'react';
import { ArrowLeft, Check, Lock, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useCollection } from '@/data/store';
import { useNow } from '@/app/hooks';
import { PageHeader, Card, EmptyState, Loading, Segmented, Progress } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Dialog, useConfirm } from '@/components/ui/dialog';
import { TextField, TextArea } from '@/components/ui/form';
import { useToast } from '@/components/ui/toast';
import { addDays, fmtDate } from '@/lib/time';
import { cn } from '@/lib/utils';
import { createMeta, decrypt, unlock } from '@/features/vault/crypto';
import { Mountain } from '@/features/goals/Mountain';
import {
  AREAS, PACE_LABEL, addProgress, bookStats, defaultCamps, emptyGoal, habitTotal, habitWeek, heightLabel, pace, progress, saveBook,
  toggleHabitDay, toggleStep, uid, valueAt, weekStart, withLog, type Area, type Book, type Goal, type GoalType, type PaceStatus,
} from '@/features/goals/model';

const IDLE_MS = 10 * 60_000;
let sessionKey: CryptoKey | null = null;
let lastUse = 0;
const keyAlive = () => (sessionKey && Date.now() - lastUse < IDLE_MS ? sessionKey : (sessionKey = null));

type Row = { id: string; g: Goal };
const TYPE_LABEL: Record<GoalType, string> = { valor: 'Valor', etapas: 'Etapas', habito: 'Hábito', livros: 'Livros' };
const PACE_CLS: Record<PaceStatus, string> = { topo: 'text-gold', no_ritmo: 'text-success', adiantado: 'text-success', atencao: 'text-orange', sem_prazo: 'text-muted', inicio: 'text-muted' };
const pct = (v: number) => `${Math.round(v * 100)}%`;
const num = (s: string) => { const v = Number(s.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(v) ? v : NaN; };
const monthYear = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('.', '');

function Stars({ value, onChange, size = 15 }: { value: number | null; onChange?: (v: number) => void; size?: number }) {
  return (
    <span className="inline-flex gap-0.5" role={onChange ? 'radiogroup' : 'img'} aria-label={onChange ? 'Nota' : `Nota ${value ?? 0} de 5`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const on = (value ?? 0) >= i;
        const icon = <Star size={size} className={on ? 'fill-gold-300 text-gold-300' : 'text-muted/50'} />;
        return onChange ? <button key={i} type="button" role="radio" aria-checked={value === i} aria-label={`${i} de 5`} onClick={() => onChange(i)} className="p-0.5">{icon}</button> : <span key={i}>{icon}</span>;
      })}
    </span>
  );
}

// ------------------------------------------------------------------ senha
function LockScreen({ hasKey, onKey }: { hasKey: boolean; onKey: (k: CryptoKey) => void }) {
  const keys = useCollection('goal_keys');
  const [pw, setPw] = React.useState(''); const [pw2, setPw2] = React.useState('');
  const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    if (!hasKey) { if (pw.length < 8) return setErr('Use pelo menos 8 caracteres.'); if (pw !== pw2) return setErr('As duas senhas não são iguais.'); }
    setBusy(true);
    try {
      if (hasKey) { const k = await unlock(pw, keys.items[0]); if (!k) { setErr('Senha incorreta.'); return; } onKey(k); }
      else { const { meta, key } = await createMeta(pw); await keys.create(meta); onKey(key); }
    } catch (er) { setErr((er as Error).message); } finally { setBusy(false); }
  }
  return (
    <Card className="mx-auto max-w-md p-6">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-gold-300/10 text-gold"><Lock size={19} /></span>
        <div><h2 className="font-semibold">{hasKey ? 'Metas trancadas' : 'Criar senha das metas'}</h2>
          <p className="text-xs text-muted">{hasKey ? 'Digite a senha para continuar.' : 'Só quem souber a senha vê suas metas.'}</p></div>
      </div>
      <form onSubmit={submit} className="space-y-3">
        <TextField label="Senha das metas" type="password" autoFocus autoComplete={hasKey ? 'current-password' : 'new-password'} value={pw} onChange={(e) => setPw(e.target.value)} />
        {!hasKey && <TextField label="Repita a senha" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />}
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
        <Button type="submit" className="w-full" disabled={busy || !pw}>{busy ? 'Aguarde…' : hasKey ? 'Abrir minhas metas' : 'Criar senha e entrar'}</Button>
      </form>
      {!hasKey && <p className="mt-4 rounded-xl border border-border bg-surface-2 p-3 text-xs text-muted">A senha tranca esta tela. As metas ficam protegidas pelo seu login, e a IA conectada (Configurações › Conexão com IA) também consegue atualizá-las.</p>}
    </Card>
  );
}

// ------------------------------------------------------------------ criar / editar meta
function GoalDialog({ open, row, today, onClose, onSave }: { open: boolean; row: Row | null; today: string; onClose: () => void; onSave: (g: Goal) => Promise<void> }) {
  const [g, setG] = React.useState<Goal>(() => emptyGoal(today));
  const [txt, setTxt] = React.useState({ start: '0', target: '', current: '', steps: '' });
  const [err, setErr] = React.useState('');
  React.useEffect(() => {
    if (!open) return;
    const base = row ? row.g : emptyGoal(today);
    setG(base); setErr('');
    setTxt({ start: String(base.start), target: base.target ? String(base.target) : '', current: String(base.current), steps: '' });
  }, [open, row, today]);
  const set = <K extends keyof Goal>(k: K, v: Goal[K]) => setG((x) => ({ ...x, [k]: v }));
  const setType = (t: GoalType) => setG((x) => ({ ...x, type: t, unit: t === 'valor' ? (x.unit || 'R$') : x.unit, target: t === 'livros' && !x.target ? 12 : x.target }));
  async function save() {
    if (!g.title.trim()) return setErr('Escreva a meta.');
    let next: Goal = { ...g, title: g.title.trim(), why: g.why.trim() };
    if (g.type === 'valor') {
      const s = num(txt.start), t = num(txt.target);
      if (!Number.isFinite(s) || !Number.isFinite(t) || s === t) return setErr('Informe o começo e a meta (valores diferentes).');
      next = { ...next, start: s, target: t, current: row ? next.current : s };
    }
    if (g.type === 'livros') { const t = num(txt.target); if (!(t > 0)) return setErr('Quantos livros?'); next = { ...next, target: Math.round(t) }; }
    if (g.type === 'etapas' && !row) {
      const steps = txt.steps.split('\n').map((s) => s.trim()).filter(Boolean).map((title) => ({ id: uid(), title, deadline: null, done_at: null }));
      if (!steps.length) return setErr('Escreva as etapas, uma por linha.');
      next = { ...next, steps };
    }
    if (g.type === 'habito' && !(g.per_week >= 1 && g.per_week <= 7)) return setErr('De 1 a 7 vezes por semana.');
    if (!row) next = { ...next, created: today, log: [{ id: uid(), date: today, kind: 'inicio', text: 'Saiu da base' }] };
    await onSave(next);
  }
  const unitPreview = (pctv: number) => (g.type === 'valor' && Number.isFinite(num(txt.start)) && Number.isFinite(num(txt.target)) ? ` · ${(num(txt.start) + (num(txt.target) - num(txt.start)) * pctv).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}` : '');
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={row ? 'Editar meta' : 'Nova meta'} wide
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save}>{row ? 'Salvar' : 'Começar a escalada'}</Button></>}>
      <div className="space-y-4">
        <TextField label="Qual é a meta?" placeholder="Ex.: Juntar R$ 30 mil de reserva" value={g.title} onChange={(e) => set('title', e.target.value)} />
        <div><p className="mb-1.5 text-sm font-medium">Área</p><Segmented label="Área" value={g.area} onChange={(v) => set('area', v as Area)} options={AREAS.map((a) => ({ value: a, label: a }))} /></div>
        {!row && (
          <div><p className="mb-1.5 text-sm font-medium">Como medir a subida</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Tipo de meta">
              {([['valor', 'De um número a outro'], ['etapas', 'Lista de passos'], ['habito', 'Vezes por semana'], ['livros', 'Livros com nota e review']] as [GoalType, string][]).map(([t, d]) => (
                <button key={t} type="button" role="radio" aria-checked={g.type === t} onClick={() => setType(t)}
                  className={cn('rounded-xl border p-3 text-left transition', g.type === t ? 'border-gold-300/70 bg-gold-300/5' : 'border-border hover:border-gold-300/40')}>
                  <span className="block text-sm font-semibold">{TYPE_LABEL[t]}</span><span className="text-xs text-muted">{d}</span>
                </button>
              ))}
            </div></div>
        )}
        {g.type === 'valor' && (
          <div className="grid gap-3 sm:grid-cols-4">
            <TextField label="Começo" value={txt.start} onChange={(e) => setTxt({ ...txt, start: e.target.value })} />
            <TextField label="Meta" value={txt.target} placeholder="30000" onChange={(e) => setTxt({ ...txt, target: e.target.value })} />
            <TextField label="Unidade" placeholder="R$, kg, vendas" value={g.unit} onChange={(e) => set('unit', e.target.value.slice(0, 12))} />
            <TextField label="Prazo" type="date" value={g.deadline ?? ''} onChange={(e) => set('deadline', e.target.value || null)} />
          </div>
        )}
        {g.type === 'livros' && <div className="grid gap-3 sm:grid-cols-2"><TextField label="Quantos livros" value={txt.target} onChange={(e) => setTxt({ ...txt, target: e.target.value })} /><TextField label="Prazo" type="date" value={g.deadline ?? ''} onChange={(e) => set('deadline', e.target.value || null)} /></div>}
        {g.type === 'habito' && <div className="grid gap-3 sm:grid-cols-2"><TextField label="Vezes por semana" type="number" min={1} max={7} value={String(g.per_week)} onChange={(e) => set('per_week', Number(e.target.value))} /><TextField label="Até quando" type="date" value={g.deadline ?? ''} onChange={(e) => set('deadline', e.target.value || null)} /></div>}
        {g.type === 'etapas' && (
          <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
            {!row ? <TextArea label="Etapas (uma por linha)" rows={4} placeholder={'Escolher a instituição\nFazer a matrícula\nConcluir módulo 1'} value={txt.steps} onChange={(e) => setTxt({ ...txt, steps: e.target.value })} /> : <p className="text-sm text-muted">As etapas são editadas na tela da meta.</p>}
            <TextField label="Prazo final" type="date" value={g.deadline ?? ''} onChange={(e) => set('deadline', e.target.value || null)} />
          </div>
        )}
        <TextArea label="Por que essa meta importa?" rows={2} value={g.why} onChange={(e) => set('why', e.target.value)} />
        <div><p className="mb-1 text-sm font-medium">Acampamentos</p><p className="mb-2 text-xs text-muted">Paradas no caminho. Pode dar nome a cada uma.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {g.camps.map((c, i) => <TextField key={c.pct} label={`${pct(c.pct)}${unitPreview(c.pct)}`} placeholder="Nome (opcional)" value={c.name} onChange={(e) => set('camps', g.camps.map((x, j) => (j === i ? { ...x, name: e.target.value.slice(0, 60) } : x)))} />)}
          </div></div>
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ registrar avanço (meta de valor)
function ProgressDialog({ open, g, today, onClose, onSave }: { open: boolean; g: Goal | null; today: string; onClose: () => void; onSave: (g: Goal) => Promise<void> }) {
  const [mode, setMode] = React.useState<'somar' | 'total'>('somar');
  const [value, setValue] = React.useState(''); const [date, setDate] = React.useState(today);
  const [text, setText] = React.useState(''); const [next, setNext] = React.useState(''); const [conf, setConf] = React.useState<number | null>(null);
  React.useEffect(() => { if (open) { setMode('somar'); setValue(''); setDate(today); setText(''); setNext(''); setConf(null); } }, [open, today]);
  if (!g) return null;
  const v = num(value);
  const preview = Number.isFinite(v) ? addProgress(g, { date, mode, value: v, text, confidence: conf, next }) : null;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Registrar avanço" description={g.title}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button disabled={!preview} onClick={() => preview && onSave(preview)}>Subir</Button></>}>
      <div className="space-y-3">
        <Segmented label="Como informar" value={mode} onChange={setMode} options={[{ value: 'somar', label: 'Somar ao atual' }, { value: 'total', label: 'Novo total' }]} />
        <div className="grid grid-cols-2 gap-3"><TextField label={mode === 'somar' ? 'Quanto avançou' : 'Total agora'} value={value} autoFocus onChange={(e) => setValue(e.target.value)} /><TextField label="Data" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} /></div>
        {preview && (
          <div className="rounded-xl border border-gold-300/30 bg-gold-300/5 p-3 text-sm">
            <div className="flex justify-between"><span className="text-muted">Altura</span><span className="tabular-nums">{pct(progress(g))} → <b className="text-gold">{pct(progress(preview))}</b></span></div>
            <Progress className="my-2 h-1.5" value={progress(preview) * 100} label="Nova altura" />
            <p className="text-xs text-muted">{heightLabel(preview)}</p>
          </div>
        )}
        <TextArea label="O que você fez?" rows={2} value={text} onChange={(e) => setText(e.target.value)} />
        <div><p className="mb-1.5 text-sm font-medium">Confiança de chegar ao topo</p><Segmented label="Confiança" value={String(conf ?? '')} onChange={(x) => setConf(Number(x))} options={['1', '2', '3', '4', '5'].map((x) => ({ value: x, label: x }))} /></div>
        <TextField label="Próximo passo" value={next} onChange={(e) => setNext(e.target.value)} />
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ livro
const EMPTY_BOOK = (): Book => ({ id: uid(), title: '', author: '', pages: null, status: 'lido', started: null, finished: null, rating: null, review: '', quote: '' });
function BookDialog({ open, book, today, onClose, onSave, onDelete }: { open: boolean; book: Book | null; today: string; onClose: () => void; onSave: (b: Book) => void; onDelete?: (b: Book) => void }) {
  const [b, setB] = React.useState<Book>(EMPTY_BOOK);
  React.useEffect(() => { if (open) setB(book ?? { ...EMPTY_BOOK(), finished: today }); }, [open, book, today]);
  const set = <K extends keyof Book>(k: K, v: Book[K]) => setB((x) => ({ ...x, [k]: v }));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={book ? 'Editar livro' : 'Adicionar livro'}
      footer={<>{book && onDelete && <Button variant="ghost" className="mr-auto text-danger" onClick={() => onDelete(b)}>Excluir</Button>}<Button variant="ghost" onClick={onClose}>Cancelar</Button><Button disabled={!b.title.trim()} onClick={() => onSave({ ...b, title: b.title.trim(), author: b.author.trim(), finished: b.status === 'lido' ? (b.finished ?? today) : null, rating: b.status === 'lido' ? b.rating : null })}>Salvar livro</Button></>}>
      <div className="space-y-3">
        <TextField label="Título" autoFocus value={b.title} onChange={(e) => set('title', e.target.value.slice(0, 200))} />
        <div className="grid grid-cols-[1fr_100px] gap-3"><TextField label="Autor" value={b.author} onChange={(e) => set('author', e.target.value.slice(0, 120))} /><TextField label="Páginas" inputMode="numeric" value={b.pages ? String(b.pages) : ''} onChange={(e) => set('pages', Number(e.target.value.replace(/\D/g, '')) || null)} /></div>
        <div><p className="mb-1.5 text-sm font-medium">Situação</p><Segmented label="Situação" value={b.status} onChange={(v) => set('status', v)} options={[{ value: 'quero', label: 'Quero ler' }, { value: 'lendo', label: 'Lendo' }, { value: 'lido', label: 'Lido' }]} /></div>
        {b.status !== 'quero' && <div className="grid grid-cols-2 gap-3"><TextField label="Comecei" type="date" value={b.started ?? ''} onChange={(e) => set('started', e.target.value || null)} />{b.status === 'lido' && <TextField label="Terminei" type="date" max={today} value={b.finished ?? ''} onChange={(e) => set('finished', e.target.value || null)} />}</div>}
        {b.status === 'lido' && <>
          <div><p className="mb-1 text-sm font-medium">Nota</p><div className="flex items-center gap-2"><Stars value={b.rating} onChange={(v) => set('rating', v)} size={24} /><span className="text-xs text-muted">{b.rating ? `${b.rating} de 5` : 'sem nota'}</span></div></div>
          <TextArea label="Review" rows={4} placeholder="O que achou? O que vai levar para a prática?" value={b.review} onChange={(e) => set('review', e.target.value.slice(0, 4000))} />
          <TextField label="Trecho para guardar (opcional)" value={b.quote} onChange={(e) => set('quote', e.target.value.slice(0, 600))} />
        </>}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ cartão e detalhe
function GoalCard({ row, today, onOpen }: { row: Row; today: string; onOpen: () => void }) {
  const { g } = row; const p = progress(g); const pc = pace(g, today);
  return (
    <li>
      <button type="button" onClick={onOpen} className="group block w-full overflow-hidden rounded-2xl border border-border/80 bg-surface text-left transition hover:border-gold-300/50" aria-label={`Abrir meta ${g.title}`}>
        <Mountain id={`c-${row.id}`} pct={p} camps={g.camps} />
        <div className="p-4">
          <div className="text-[11px] uppercase tracking-wider text-muted">{g.area} · {TYPE_LABEL[g.type]}</div>
          <div className="mt-0.5 flex items-baseline justify-between gap-3"><span className="min-w-0 truncate font-semibold">{g.title}</span><span className="text-lg font-semibold tabular-nums text-gold">{pct(p)}</span></div>
          <div className="mt-1 flex justify-between gap-2 text-xs"><span className="text-muted">{heightLabel(g)}</span><span className={PACE_CLS[pc.status]}>{PACE_LABEL[pc.status]}</span></div>
        </div>
      </button>
    </li>
  );
}

function Detail({ row, today, onBack, onSave, onEdit, onDelete }: { row: Row; today: string; onBack: () => void; onSave: (g: Goal) => Promise<void>; onEdit: () => void; onDelete: () => void }) {
  const { g } = row;
  const [progressOpen, setProgressOpen] = React.useState(false);
  const [book, setBook] = React.useState<Book | null | 'new'>(null);
  const [tab, setTab] = React.useState<Book['status']>('lido');
  const [stepText, setStepText] = React.useState(''); const [note, setNote] = React.useState('');
  const p = progress(g), pc = pace(g, today);
  const next = g.camps.find((c) => c.pct > p);
  const marker = g.type === 'valor' ? heightLabel(g).split(' de ')[0] : heightLabel(g).split(' ').slice(0, 3).join(' ');
  const stats: [string, React.ReactNode][] = [
    ['Altura', `${pct(p)} · ${heightLabel(g)}`],
    ['Ritmo', <span key="r" className={PACE_CLS[pc.status]}>{PACE_LABEL[pc.status]}{pc.expected != null && pc.status !== 'topo' ? ` (esperado ${pct(pc.expected)})` : ''}</span>],
    [pc.status === 'topo' ? 'Chegou em' : 'Previsão de chegada', pc.status === 'topo' ? fmtDate(g.done_at) : pc.forecast ? monthYear(pc.forecast) : '—'],
  ];
  const week = weekStart(today);
  const hw = g.type === 'habito' ? habitWeek(g, today) : null;
  const bs = g.type === 'livros' ? bookStats(g) : null;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={onBack}><ArrowLeft size={16} />Metas</Button>
        <div className="flex"><Button variant="ghost" size="icon" aria-label="Editar meta" onClick={onEdit}><Pencil size={15} /></Button><Button variant="ghost" size="icon" aria-label="Excluir meta" onClick={onDelete}><Trash2 size={15} /></Button></div>
      </div>
      <div className="overflow-hidden rounded-2xl border border-border/80 bg-surface">
        <Mountain id={`d-${row.id}`} pct={p} camps={g.camps} label={marker} big />
        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-border/70 p-5">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-muted">{g.area} · {TYPE_LABEL[g.type]}{g.deadline && ` · prazo ${fmtDate(g.deadline)}`}</div>
            <h2 className="mt-1 text-xl font-semibold">{g.title}</h2>
            {g.why && <p className="mt-1 max-w-2xl text-sm text-muted">{g.why}</p>}
            {next && <p className="mt-1 text-xs text-muted">Próximo acampamento: {next.name || pct(next.pct)}{g.type === 'valor' && ` · ${valueAt(g, next.pct).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}${g.unit === 'R$' ? '' : ` ${g.unit}`}`}</p>}
          </div>
          {g.type === 'valor' && <Button onClick={() => setProgressOpen(true)}><Plus size={16} />Registrar avanço</Button>}
          {g.type === 'livros' && <Button onClick={() => setBook('new')}><Plus size={16} />Adicionar livro</Button>}
          {g.type === 'habito' && <Button disabled={g.days.includes(today)} onClick={() => onSave(toggleHabitDay(g, today))}><Check size={16} />{g.days.includes(today) ? 'Feito hoje' : 'Fiz hoje'}</Button>}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">{stats.map(([k, v]) => <Card key={k} className="p-4"><div className="text-xs text-muted">{k}</div><div className="mt-1 font-semibold">{v}</div></Card>)}</div>

      <div className={cn('grid gap-5 [&>*]:min-w-0', g.type !== 'valor' && 'lg:grid-cols-[1.3fr_1fr]')}>
        {g.type !== 'valor' && <Card className="p-5">
          {g.type === 'etapas' && <>
            <h3 className="font-semibold">Etapas</h3>
            <ul className="mt-2 divide-y divide-border/60">
              {g.steps.map((s) => (
                <li key={s.id} className="flex items-center gap-3 py-2.5">
                  <button type="button" aria-label={`${s.done_at ? 'Reabrir' : 'Concluir'} ${s.title}`} aria-pressed={!!s.done_at} onClick={() => onSave(toggleStep(g, s.id, today))}
                    className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-md border transition', s.done_at ? 'border-success bg-success text-black' : 'border-border hover:border-gold-300')}>{s.done_at && <Check size={13} strokeWidth={3} />}</button>
                  <span className={cn('flex-1', s.done_at && 'text-muted line-through')}>{s.title}</span>
                  <span className="text-xs text-muted">{s.done_at ? fmtDate(s.done_at) : ''}</span>
                  <button type="button" aria-label={`Excluir ${s.title}`} className="text-muted hover:text-danger" onClick={() => onSave({ ...g, steps: g.steps.filter((x) => x.id !== s.id) })}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = stepText.trim(); if (!t) return; void onSave({ ...g, steps: [...g.steps, { id: uid(), title: t.slice(0, 200), deadline: null, done_at: null }] }); setStepText(''); }}>
              <label htmlFor="nova-etapa" className="sr-only">Nova etapa</label>
              <input id="nova-etapa" className="field" placeholder="Nova etapa" value={stepText} onChange={(e) => setStepText(e.target.value)} />
              <Button type="submit" variant="secondary" size="icon" className="h-10 w-10 shrink-0" aria-label="Adicionar etapa"><Plus size={16} /></Button>
            </form>
          </>}
          {g.type === 'habito' && hw && <>
            <div className="flex items-baseline justify-between"><h3 className="font-semibold">Semana</h3><span className="text-sm text-muted">{hw.thisWeek} de {g.per_week}{hw.streak ? ` · ${hw.streak} ${hw.streak === 1 ? 'semana batendo a meta' : 'semanas seguidas batendo a meta'}` : ''}</span></div>
            <div className="mt-3 grid grid-cols-7 gap-1.5 text-center text-[11px] text-muted">{['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((d, i) => <span key={i}>{d}</span>)}</div>
            <div className="mt-1 grid grid-cols-7 gap-1.5">
              {Array.from({ length: 35 }, (_, i) => addDays(week, i - 28)).map((d) => {
                const on = g.days.includes(d), future = d > today;
                return <button key={d} type="button" disabled={future} title={fmtDate(d)} aria-label={`${fmtDate(d)}: ${on ? 'feito' : 'não feito'}`} aria-pressed={on} onClick={() => onSave(toggleHabitDay(g, d))}
                  className={cn('aspect-square rounded-md border transition', on ? 'border-gold-300/60 bg-gold-300/80' : future ? 'border-dashed border-border/60' : 'border-border bg-surface-2 hover:border-gold-300/50', d === today && 'ring-1 ring-fg/40')} />;
              })}
            </div>
            <p className="mt-2 text-xs text-muted">Toque num dia para marcar ou desmarcar. Total até o prazo: {habitTotal(g)} vezes.</p>
          </>}
          {g.type === 'livros' && bs && <>
            <div className="grid grid-cols-4 gap-2 text-center">{[['Lidos', `${bs.read}/${g.target}`], ['Lendo', bs.reading], ['Nota média', bs.avg ? bs.avg.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : '—'], ['Páginas', bs.pages.toLocaleString('pt-BR')]].map(([k, v]) => <div key={k as string}><div className="text-[11px] uppercase tracking-wider text-muted">{k}</div><div className="text-lg font-semibold tabular-nums">{v}</div></div>)}</div>
            <div className="mt-4"><Segmented label="Livros" value={tab} onChange={setTab} options={[{ value: 'lido', label: 'Lidos', count: g.books.filter((b) => b.status === 'lido').length }, { value: 'lendo', label: 'Lendo', count: g.books.filter((b) => b.status === 'lendo').length }, { value: 'quero', label: 'Quero ler', count: g.books.filter((b) => b.status === 'quero').length }]} /></div>
            <ul className="mt-2 divide-y divide-border/60">
              {g.books.filter((b) => b.status === tab).sort((a, b) => (b.finished ?? '').localeCompare(a.finished ?? '')).map((b) => (
                <li key={b.id}><button type="button" className="flex w-full gap-3 py-3 text-left" onClick={() => setBook(b)} aria-label={`Editar ${b.title}`}>
                  <span aria-hidden className="flex h-16 w-11 shrink-0 items-end rounded bg-gradient-to-br from-surface-3 to-black p-1 text-[8px] font-semibold leading-tight text-fg/70">{b.title.slice(0, 28)}</span>
                  <span className="min-w-0 flex-1"><span className="block font-semibold">{b.title}</span><span className="block text-xs text-muted">{[b.author, b.pages ? `${b.pages} páginas` : ''].filter(Boolean).join(' · ')}</span>
                    {b.review && <span className="mt-1 block whitespace-pre-wrap text-sm text-fg/85">{b.review}</span>}
                    {b.quote && <span className="mt-1 block border-l-2 border-gold-300/50 pl-2 text-xs italic text-muted">{b.quote}</span>}</span>
                  {b.status === 'lido' && <span className="shrink-0 text-right"><Stars value={b.rating} /><span className="mt-1 block text-xs text-muted">{b.finished ? fmtDate(b.finished).slice(0, 5) : ''}</span></span>}
                </button></li>
              ))}
              {!g.books.some((b) => b.status === tab) && <li className="py-4 text-sm text-muted">Nenhum livro aqui.</li>}
            </ul>
          </>}
        </Card>}
        <Card className="p-5">
          <h3 className="font-semibold">Diário da escalada</h3>
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = note.trim(); if (!t) return; void onSave(withLog(g, g, { date: today, kind: 'nota', text: t.slice(0, 2000) })); setNote(''); }}>
            <label htmlFor="nota-meta" className="sr-only">Anotação</label>
            <input id="nota-meta" className="field" placeholder="Anotar algo sobre a meta" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button type="submit" variant="secondary" size="icon" className="h-10 w-10 shrink-0" aria-label="Anotar"><Plus size={16} /></Button>
          </form>
          <ol className="mt-4 space-y-3 border-l border-border pl-4">
            {[...g.log].reverse().slice(0, 40).map((l) => (
              <li key={l.id} className="relative text-sm">
                <span aria-hidden className={cn('absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full', l.text.startsWith('Acampamento') || l.text === 'Topo alcançado' ? 'bg-success' : 'bg-gold-300')} />
                <div className="text-xs text-muted">{fmtDate(l.date)}{l.kind === 'avanco' && l.value != null && ` · ${l.value >= 0 ? '+' : ''}${l.value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}${g.unit && g.unit !== 'R$' ? ` ${g.unit}` : ''}`}{l.confidence ? ` · confiança ${l.confidence}/5` : ''}</div>
                <div className="whitespace-pre-wrap">{l.text || 'Avanço registrado'}</div>
                {l.next && <div className="text-xs text-muted">Próximo passo: {l.next}</div>}
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <ProgressDialog open={progressOpen} g={g} today={today} onClose={() => setProgressOpen(false)} onSave={async (ng) => { await onSave(ng); setProgressOpen(false); }} />
      <BookDialog open={book !== null} book={book === 'new' ? null : book} today={today} onClose={() => setBook(null)}
        onSave={(b) => { void onSave(saveBook(g, b, today)); setTab(b.status); setBook(null); }}
        onDelete={(b) => { void onSave({ ...g, books: g.books.filter((x) => x.id !== b.id) }); setBook(null); }} />
    </div>
  );
}

// ------------------------------------------------------------------ página
export default function Metas() {
  const items = useCollection('goal_items'); // 0019 (cifradas): só para migrar
  const goalsCol = useCollection('goals');
  const keys = useCollection('goal_keys');
  const now = useNow();
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const [key, setKey] = React.useState<CryptoKey | null>(() => keyAlive());
  const [rows, setRows] = React.useState<Row[] | null>(null);
  const [area, setArea] = React.useState<'Todas' | Area>('Todas');
  const [open, setOpen] = React.useState<string | null>(null);
  const [edit, setEdit] = React.useState<Row | null | 'new'>(null);

  const useKey = React.useCallback((k: CryptoKey) => { sessionKey = k; lastUse = Date.now(); setKey(k); }, []);
  const lock = React.useCallback(() => { sessionKey = null; setKey(null); setRows(null); setOpen(null); }, []);
  React.useEffect(() => {
    if (!key) return;
    const touch = () => { lastUse = Date.now(); };
    const t = setInterval(() => { if (!keyAlive()) { lock(); toast('Metas trancadas por inatividade.'); } }, 15_000);
    window.addEventListener('pointerdown', touch); window.addEventListener('keydown', touch);
    return () => { clearInterval(t); window.removeEventListener('pointerdown', touch); window.removeEventListener('keydown', touch); };
  }, [key, lock, toast]);
  // Metas legíveis (0020): a tela e a IA usam o mesmo registro. A senha continua trancando a tela.
  React.useEffect(() => {
    if (!key) return;
    setRows(goalsCol.items.map((x) => ({ id: x.id, g: { ...emptyGoal(now.date), ...(x.data as Partial<Goal>) } })));
  }, [key, goalsCol.items, now.date]);
  // Migração única: metas que ainda estão cifradas (0019) viram metas legíveis e o registro antigo some.
  const migrating = React.useRef(false);
  React.useEffect(() => {
    if (!key || migrating.current || !items.items.length) return;
    migrating.current = true;
    (async () => {
      for (const x of items.items) {
        try { const g = await decrypt<Goal>(key, x.iv, x.data); await goalsCol.create({ data: g as unknown as Record<string, unknown> }); await items.remove(x.id); } catch { /* fica para depois */ }
      }
    })().finally(() => { migrating.current = false; });
  }, [key, items.items]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(id: string | null, g: Goal) {
    if (!key) return;
    try {
      const data = g as unknown as Record<string, unknown>;
      if (id) await goalsCol.update(id, { data }); else { const r = await goalsCol.create({ data }); setOpen(r.id); }
      if (g.done_at && !rows?.find((x) => x.id === id)?.g.done_at) toast(`Topo alcançado: ${g.title}`);
    } catch (e) { toast((e as Error).message, 'erro'); }
  }
  async function remove(r: Row) {
    if (!(await confirm({ title: 'Excluir meta', message: `Excluir “${r.g.title}” e todo o diário dela?`, danger: true, confirmLabel: 'Excluir' }))) return;
    await goalsCol.remove(r.id).catch((e) => toast(e.message, 'erro')); setOpen(null);
  }

  const loaded = goalsCol.loaded && keys.loaded && items.loaded;
  const list = (rows ?? []).filter((r) => area === 'Todas' || r.g.area === area).sort((a, b) => Number(!!a.g.done_at) - Number(!!b.g.done_at) || progress(b.g) - progress(a.g));
  const current = open ? rows?.find((r) => r.id === open) ?? null : null;
  const all = rows ?? [];
  const paces = all.map((r) => pace(r.g, now.date).status);
  const ws = weekStart(now.date);
  const kpis: [string, React.ReactNode, string?][] = [
    ['No ritmo', paces.filter((s) => s === 'no_ritmo' || s === 'adiantado').length, 'text-success'],
    ['Abaixo do ritmo', paces.filter((s) => s === 'atencao').length, 'text-orange'],
    ['Registros nesta semana', all.reduce((s, r) => s + r.g.log.filter((l) => l.date >= ws && l.kind !== 'nota' && l.kind !== 'inicio').length, 0)],
    ['Topos alcançados', all.filter((r) => r.g.done_at).length, 'text-gold'],
  ];

  return (
    <div>
      <PageHeader title="Metas pessoais" eyebrow="Estratégia" subtitle={key ? `${all.length} ${all.length === 1 ? 'meta' : 'metas'} · cada meta é uma montanha` : 'Protegidas por senha'}
        actions={key && <><Button variant="ghost" onClick={lock}><Lock size={16} />Trancar</Button><Button onClick={() => setEdit('new')}><Plus size={16} />Nova meta</Button></>} />
      {!loaded ? <Loading /> : !key ? <LockScreen hasKey={keys.items.length > 0} onKey={useKey} /> : rows === null ? <Loading label="Abrindo…" /> : current ? (
        <Detail key={current.id} row={current} today={now.date} onBack={() => setOpen(null)} onSave={(g) => save(current.id, g)} onEdit={() => setEdit(current)} onDelete={() => remove(current)} />
      ) : (
        <>
          {all.length > 0 && <>
            <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{kpis.map(([k, v, cls]) => <Card key={k} className="p-4"><div className="text-xs text-muted">{k}</div><div className={cn('mt-1 text-2xl font-semibold tabular-nums', cls)}>{v}</div></Card>)}</div>
            <div className="mb-4"><Segmented label="Área" value={area} onChange={setArea} options={[{ value: 'Todas', label: 'Todas' }, ...AREAS.map((a) => ({ value: a, label: a, count: all.filter((r) => r.g.area === a).length || undefined }))]} /></div>
          </>}
          {all.length === 0 ? <EmptyState title="Nenhuma meta ainda" description="Crie a primeira: escolha se vai medir por valor, etapas, hábito ou livros." action={<Button onClick={() => setEdit('new')}><Plus size={16} />Nova meta</Button>} />
            : list.length === 0 ? <p className="text-sm text-muted">Nenhuma meta nesta área.</p>
            : <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{list.map((r) => <GoalCard key={r.id} row={r} today={now.date} onOpen={() => setOpen(r.id)} />)}</ul>}
        </>
      )}
      <GoalDialog open={edit !== null} row={edit === 'new' ? null : edit} today={now.date} onClose={() => setEdit(null)}
        onSave={async (g) => { await save(edit && edit !== 'new' ? edit.id : null, edit && edit !== 'new' ? { ...g, camps: g.camps.length ? g.camps : defaultCamps() } : g); setEdit(null); }} />
      {confirmNode}
    </div>
  );
}
