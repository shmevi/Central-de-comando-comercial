/**
 * Arquivos da Central.
 * - Modo Supabase: conteúdo no bucket privado "arquivos" (Storage), na pasta do próprio usuário (<user_id>/...).
 *   Os metadados (nome, tamanho, BU) ficam na tabela `files`. RLS do Storage e da tabela restringem ao dono.
 * - Modo local: o conteúdo fica no próprio registro como data URL (só neste navegador, com limite pequeno).
 * A UI usa apenas estas funções; nunca chama o Storage diretamente.
 */
import { DATA_MODE } from './index';
import { supabase } from './supabaseClient';

export const FILES_BUCKET = 'arquivos';
export const FILE_MAX_BYTES = 50 * 1024 * 1024;     // igual ao limite do bucket (migration 0010)
export const FILE_MAX_BYTES_LOCAL = 1024 * 1024;     // localStorage tem pouco espaço (~5 MB no total)
export const fileLimit = () => (DATA_MODE === 'supabase' ? FILE_MAX_BYTES : FILE_MAX_BYTES_LOCAL);

/** Nome seguro para o caminho no Storage (sem acentos, espaços ou barras). O nome original fica na tabela. */
export function safeName(name: string): string {
  const base = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  return (base || 'arquivo').slice(-120);
}

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function validateFile(file: File): string | null {
  if (!file.size) return `“${file.name}” está vazio.`;
  const max = fileLimit();
  if (file.size > max) return `“${file.name}” passa do limite de ${fmtSize(max)}${DATA_MODE === 'supabase' ? '' : ' no modo local (dados só neste navegador)'}.`;
  return null;
}

const readDataUrl = (file: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('Não foi possível ler o arquivo.')); r.readAsDataURL(file);
});

/** Envia o conteúdo e devolve o valor a gravar em files.path. */
export async function storeFile(file: File): Promise<string> {
  const err = validateFile(file);
  if (err) throw new Error(err);
  if (DATA_MODE !== 'supabase') return readDataUrl(file);
  const sb = supabase();
  const uid = (await sb.auth.getSession()).data.session?.user.id;
  if (!uid) throw new Error('Sessão expirada. Entre novamente para enviar arquivos.');
  const path = `${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName(file.name)}`;
  const { error } = await sb.storage.from(FILES_BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
  if (error) throw new Error(error.message.includes('Bucket not found')
    ? 'Armazenamento de arquivos não configurado: aplique a migration 0010 no Supabase.'
    : `Falha ao enviar “${file.name}”: ${error.message}`);
  return path;
}

/** Baixa o arquivo com o nome original. */
export async function downloadFile(item: { path: string; name: string; mime: string }): Promise<void> {
  let url: string; let revoke = false;
  if (item.path.startsWith('data:')) url = item.path;
  else {
    const { data, error } = await supabase().storage.from(FILES_BUCKET).download(item.path);
    if (error || !data) throw new Error(`Não foi possível baixar “${item.name}”${error ? `: ${error.message}` : ''}.`);
    url = URL.createObjectURL(data); revoke = true;
  }
  const a = document.createElement('a'); a.href = url; a.download = item.name; document.body.appendChild(a); a.click(); a.remove();
  if (revoke) setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Apaga o conteúdo do Storage (no modo local não há o que apagar fora do registro). */
export async function removeStoredFile(path: string): Promise<void> {
  if (!path || path.startsWith('data:') || DATA_MODE !== 'supabase') return;
  const { error } = await supabase().storage.from(FILES_BUCKET).remove([path]);
  if (error) throw new Error(`Não foi possível apagar o arquivo: ${error.message}`);
}
