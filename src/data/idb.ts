/**
 * Chave → valor no IndexedDB do navegador (cabe muito mais que o localStorage e não trava a tela).
 * Sem IndexedDB (navegação privada antiga, testes): guarda só na memória.
 */
const DB = 'central-offline';
const STORE = 'kv';
const memory = new Map<string, unknown>();

let dbp: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbp;
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return db().then((d) => new Promise<T | undefined>((resolve) => {
    if (!d) return resolve(undefined);
    try {
      const req = fn(d.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch { resolve(undefined); }
  }));
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  if (memory.has(key)) return memory.get(key) as T;
  const v = await run<T>('readonly', (s) => s.get(key) as IDBRequest<T>);
  if (v !== undefined) memory.set(key, v);
  return v;
}
export async function idbSet(key: string, value: unknown): Promise<void> {
  memory.set(key, value);
  await run('readwrite', (s) => s.put(value, key));
}
/** Apaga todas as chaves que começam com o prefixo (ex.: tudo de um usuário ao sair). */
export async function idbClearPrefix(prefix: string): Promise<void> {
  for (const k of [...memory.keys()]) if (k.startsWith(prefix)) memory.delete(k);
  await run('readwrite', (s) => s.delete(IDBKeyRange.bound(prefix, prefix + '￿')));
}
