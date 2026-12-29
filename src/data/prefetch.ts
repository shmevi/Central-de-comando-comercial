/**
 * Pré-carregamento de dados e telas.
 * - HOME_DATA: o que a tela inicial (Hoje) e o menu precisam — pedido em paralelo assim que a sessão existe.
 * - ROUTE_DATA: o que cada módulo lê. Pedido quando a pessoa APONTA para o item do menu (mouse, foco ou toque),
 *   então quando ela clica os dados normalmente já estão em memória (sem tela de "carregando").
 */
import type { Collection } from '@/domain/types';

export const HOME_DATA: readonly Collection[] = ['settings', 'institutions', 'routine_blocks', 'routine_templates', 'agenda_events', 'notes', 'meetings'];

export const ROUTE_DATA: Record<string, readonly Collection[]> = {
  '/': HOME_DATA,
  '/rotina': ['routine_blocks', 'routine_templates'],
  '/agenda': ['agenda_events', 'meetings'],
  '/disparos': ['dispatch_plans', 'dispatches', 'dispatch_budgets'],
  '/arquivos': ['files'],
  '/equipes': ['people', 'feedbacks', 'person_metrics', 'person_calls', 'call_goals'],
  '/treinamentos': ['trainings', 'people'],
  '/reunioes': ['meetings', 'agenda_events'],
  '/projetos': ['projects', 'project_maps'],
  '/relatorios': ['report_entries', 'routine_blocks', 'person_metrics', 'person_calls', 'call_goals', 'dispatches', 'dispatch_budgets', 'meetings', 'trainings', 'feedbacks', 'interviews'],
  '/senhas': ['vault_items', 'vault_keys'],
  '/metas': ['goals', 'goal_keys', 'goal_items'],
  '/configuracoes': ['routine_templates', 'tasks'],
};
