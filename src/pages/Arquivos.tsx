import * as React from 'react';
import { Download, FileText, Pencil, Trash2, Upload } from 'lucide-react';
import { actions, useCollection } from '@/data/store';
import { useInstitutions } from '@/app/hooks';
import { useScope } from '@/app/scope';
import { Card, EmptyState, ErrorState, Loading, PageHeader } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Dialog, useConfirm } from '@/components/ui/dialog';
import { SelectField, TextArea, TextField } from '@/components/ui/form';
import { InstitutionBadge } from '@/components/domain/Institution';
import { SearchInput } from '@/components/ui/search';
import { useToast } from '@/components/ui/toast';
import type { FileItem } from '@/domain/types';
import { downloadFile, fileLimit, fmtSize, removeStoredFile, storeFile, validateFile } from '@/data/files';
import { DATA_MODE } from '@/data/index';
import { fmtDateTime } from '@/lib/time';

/**
 * Arquivos: enviar, baixar, renomear e excluir. Cada arquivo pode ficar ligado a uma BU (ou ser geral)
 * e segue o filtro de instituição do topo. No Supabase o conteúdo fica no bucket privado "arquivos".
 */
const isMissingTable = (e: string | null) => !!e && /files|não encontrada|does not exist|schema cache|not found|404/i.test(e);

export default function Arquivos() {
  const files = useCollection('files');
  const { options } = useInstitutions();
  const { scope, matches } = useScope();
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [q, setQ] = React.useState('');
  const [inst, setInst] = React.useState<string>(scope !== 'all' && scope !== 'none' ? scope : '');
  const [busy, setBusy] = React.useState(false);
  const [editing, setEditing] = React.useState<FileItem | null>(null);
  const [dragging, setDragging] = React.useState(false);
  React.useEffect(() => { if (scope !== 'all' && scope !== 'none') setInst(scope); }, [scope]);

  const list = files.items.filter((f) => matches(f.institution_id) || (scope !== 'none' && !f.institution_id))
    .filter((f) => !q || `${f.name} ${f.notes}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const totalSize = list.reduce((s, f) => s + f.size, 0);

  async function upload(fl: FileList | File[] | null) {
    const arr = Array.from(fl ?? []);
    if (!arr.length) return;
    setBusy(true);
    let ok = 0;
    for (const file of arr) {
      const err = validateFile(file);
      if (err) { toast(err, 'erro'); continue; }
      try {
        const path = await storeFile(file);
        try {
          await actions.create('files', { institution_id: inst || null, name: file.name.slice(0, 255), path, size: file.size, mime: file.type || '', notes: '' });
          ok++;
        } catch (e) { await removeStoredFile(path).catch(() => {}); throw e; } // não deixa conteúdo órfão no Storage
      } catch (e) { toast((e as Error).message, 'erro'); }
    }
    setBusy(false);
    if (inputRef.current) inputRef.current.value = '';
    if (ok) toast(ok === 1 ? 'Arquivo enviado.' : `${ok} arquivos enviados.`);
  }

  async function remove(f: FileItem) {
    if (!(await confirm({ title: 'Excluir arquivo', message: `“${f.name}” será apagado. Não dá para desfazer.`, confirmLabel: 'Excluir', danger: true }))) return;
    try { await removeStoredFile(f.path); await actions.remove('files', f.id); toast('Arquivo excluído.'); } catch (e) { toast((e as Error).message, 'erro'); }
  }

  return (
    <div>
      <PageHeader title="Arquivos" eyebrow="Gestão" subtitle={`${list.length} arquivo(s) · ${fmtSize(totalSize)}${DATA_MODE === 'supabase' ? '' : ' · modo local: só neste navegador'}`}
        actions={<Button onClick={() => inputRef.current?.click()} disabled={busy}><Upload size={16} />{busy ? 'Enviando…' : 'Enviar arquivos'}</Button>} />
      <input ref={inputRef} type="file" multiple className="sr-only" aria-label="Escolher arquivos para enviar" onChange={(e) => upload(e.target.files)} />

      <Card
        className={`mb-5 flex flex-wrap items-end gap-3 border-dashed p-4 ${dragging ? 'border-gold-300/70 bg-gold-300/5' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); upload(e.dataTransfer.files); }}>
        <SelectField label="Enviar para a BU" className="min-w-[200px]" value={inst} onChange={(e) => setInst(e.target.value)} options={options} placeholder="Geral (sem BU)" />
        <p className="flex-1 pb-2 text-sm text-muted">Arraste arquivos para cá ou use “Enviar arquivos”. Até {fmtSize(fileLimit())} por arquivo.</p>
      </Card>

      <SearchInput id="busca-arquivos" className="mb-3 max-w-md" placeholder="Buscar pelo nome ou observação…" value={q} onChange={setQ} />

      {files.error ? (isMissingTable(files.error)
        ? <ErrorState message="A tabela de arquivos ainda não existe no banco. Rode o arquivo supabase/migrations/0010_disparos_e_arquivos.sql inteiro no SQL Editor do Supabase (deve terminar com “Success”) e recarregue a página." />
        : <ErrorState message={files.error} onRetry={files.reload} />)
        : files.loading ? <Loading />
        : list.length === 0 ? <EmptyState icon={<FileText />} title={q ? 'Nada encontrado' : 'Nenhum arquivo'} description={q ? 'Tente outro termo.' : 'Envie listas de leads, artes, planilhas e documentos para deixar tudo num lugar só.'} /> : (
          <ul className="space-y-2">
            {list.map((f) => (
              <li key={f.id}>
                <Card className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <FileText size={18} className="shrink-0 text-gold" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium" title={f.name}>{f.name}</div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">{fmtSize(f.size)} · {fmtDateTime(f.created_at)} <InstitutionBadge id={f.institution_id} /></div>
                    {f.notes && <p className="mt-1 line-clamp-2 text-xs text-muted">{f.notes}</p>}
                  </div>
                  <div className="flex">
                    <Button variant="ghost" size="icon" aria-label={`Baixar ${f.name}`} onClick={() => downloadFile(f).catch((e) => toast(e.message, 'erro'))}><Download size={16} /></Button>
                    <Button variant="ghost" size="icon" aria-label={`Editar ${f.name}`} onClick={() => setEditing(f)}><Pencil size={15} /></Button>
                    <Button variant="ghost" size="icon" aria-label={`Excluir ${f.name}`} onClick={() => remove(f)}><Trash2 size={15} /></Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      <EditDialog key={editing?.id ?? 'nenhum'} file={editing} onClose={() => setEditing(null)} />
      {confirmNode}
    </div>
  );
}

function EditDialog({ file, onClose }: { file: FileItem | null; onClose: () => void }) {
  const { options } = useInstitutions();
  const toast = useToast();
  // O formulário já nasce preenchido (o pai remonta o diálogo a cada arquivo com `key`): antes ele era preenchido
  // num efeito depois de abrir, e uma troca rápida de BU usava o formulário ainda vazio ("Informe o nome.").
  const [d, setD] = React.useState(() => ({ name: file?.name ?? '', institution_id: file?.institution_id ?? '', notes: file?.notes ?? '' }));
  const [err, setErr] = React.useState<string | null>(null);
  async function save() {
    if (!file) return;
    if (!d.name.trim()) return setErr('Informe o nome.');
    try { await actions.update('files', file.id, { name: d.name.trim().slice(0, 255), institution_id: d.institution_id || null, notes: d.notes.trim() }); toast('Arquivo atualizado.'); onClose(); }
    catch (e) { toast((e as Error).message, 'erro'); }
  }
  return (
    <Dialog open={!!file} onOpenChange={(o) => !o && onClose()} title="Editar arquivo"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
      <div className="space-y-3">
        <TextField label="Nome" required value={d.name} onChange={(e) => { const v = e.target.value; setD((x) => ({ ...x, name: v })); }} error={err} maxLength={255} />
        <SelectField label="BU" value={d.institution_id} onChange={(e) => { const v = e.target.value; setD((x) => ({ ...x, institution_id: v })); }} options={options} placeholder="Geral (sem BU)" />
        <TextArea label="Observações" rows={3} value={d.notes} onChange={(e) => { const v = e.target.value; setD((x) => ({ ...x, notes: v })); }} />
      </div>
    </Dialog>
  );
}
