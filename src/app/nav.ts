import { KeyRound, MountainSnow, CalendarDays, ClipboardList, Cog, FileBarChart, FolderKanban, FolderOpen, GraduationCap, Home, Send, Timer, Users } from 'lucide-react';

export const NAV_GROUPS = ['Dia a dia', 'Gestão', 'Estratégia', 'Sistema'] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export const NAV: { to: string; label: string; icon: typeof Home; group: NavGroup }[] = [
  { to: '/', label: 'Hoje', icon: Home, group: 'Dia a dia' },
  { to: '/rotina', label: 'Minha Rotina', icon: Timer, group: 'Dia a dia' },
  { to: '/agenda', label: 'Agenda Semanal', icon: CalendarDays, group: 'Dia a dia' },
  { to: '/disparos', label: 'Disparos', icon: Send, group: 'Dia a dia' },
  { to: '/equipes', label: 'Equipes e Feedbacks', icon: Users, group: 'Gestão' },
  { to: '/treinamentos', label: 'Treinamentos', icon: GraduationCap, group: 'Gestão' },
  { to: '/reunioes', label: 'Reuniões', icon: ClipboardList, group: 'Gestão' },
  { to: '/arquivos', label: 'Arquivos', icon: FolderOpen, group: 'Gestão' },
  { to: '/projetos', label: 'Projetos', icon: FolderKanban, group: 'Estratégia' },
  { to: '/metas', label: 'Metas pessoais', icon: MountainSnow, group: 'Estratégia' },
  { to: '/relatorios', label: 'Relatórios', icon: FileBarChart, group: 'Estratégia' },
  { to: '/senhas', label: 'Senhas', icon: KeyRound, group: 'Sistema' },
  { to: '/configuracoes', label: 'Configurações', icon: Cog, group: 'Sistema' },
];

export const MOBILE_TABS = ['/', '/rotina', '/disparos', '/agenda'];
