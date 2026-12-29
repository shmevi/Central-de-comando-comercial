import type { BaseEntity, Collection } from '@/domain/types';

/** Contrato da camada de dados. A UI nunca fala diretamente com o Supabase. */
export interface ListOptions {
  /** true = tudo, ignorando o limite de "recentes" da coleção (backup/exportação). */
  all?: boolean;
  /** Só registros com o campo de data (WINDOW) a partir de `since` (inclusive) e antes de `until` (exclusive). */
  since?: string;
  until?: string;
}

export interface Repository<T extends BaseEntity> {
  list(opts?: ListOptions): Promise<T[]>;
  create(input: Omit<T, 'id' | 'created_at' | 'updated_at'> & Partial<Pick<T, 'id'>>): Promise<T>;
  /** Várias criações numa ida ao servidor (ex.: sincronização, backup). Devolve na mesma ordem. */
  createMany(inputs: (Omit<T, 'id' | 'created_at' | 'updated_at'> & Partial<Pick<T, 'id'>>)[]): Promise<T[]>;
  update(id: string, patch: Partial<T>): Promise<T>;
  remove(id: string): Promise<void>;
}

/**
 * Coleções que crescem sem parar e só precisam do histórico recente na tela: o app carrega os N últimos
 * (o backup continua levando tudo, com `list({ all: true })`).
 */
export const RECENT_LIMIT: Partial<Record<Collection, number>> = { sync_logs: 300 };

/**
 * Coleções do dia a dia que crescem todo dia e são lidas ao abrir o app: o app carrega dos últimos `days` dias em
 * diante (e tudo o que é futuro). Telas que mostram datas mais antigas pedem o trecho que falta com `ensureFrom`.
 * O backup continua levando tudo (`list({ all: true })`).
 */
export const WINDOW: Partial<Record<Collection, { field: string; days: number }>> = {
  routine_blocks: { field: 'date', days: 120 },
  agenda_events: { field: 'date', days: 120 },
  notes: { field: 'date', days: 120 },
};

export class RepositoryError extends Error {
  constructor(message: string, public cause?: unknown) { super(message); }
}
