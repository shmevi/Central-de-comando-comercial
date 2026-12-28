import * as React from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronRight, HardDrive, LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import { NAV, NAV_GROUPS, MOBILE_TABS, type NavGroup } from '@/app/nav';
import { BrandLogo, useAppIcon } from './BrandLogo';
import { prefetchIdle, prefetchRoute } from '@/app/routes';
import { useCompactOnScroll } from './useCompactOnScroll';
import { usePushDrawer } from './usePushDrawer';
import { NetStatus } from './NetStatus';
import { GoogleAutoSync } from '@/features/google/GoogleAutoSync';
import { MusicProvider } from '@/features/music/music';
import { MiniPlayer, MusicButton } from '@/features/music/MiniPlayer';

/** Pré-carrega código e dados da tela quando a pessoa aponta para o link (antes do clique). */
const intent = (to: string) => ({ onMouseEnter: () => prefetchRoute(to), onFocus: () => prefetchRoute(to), onTouchStart: () => prefetchRoute(to) });
import { cn } from '@/lib/utils';
import { useScope } from '@/app/scope';
import { useInstitutions, useSettings } from '@/app/hooks';
import { useAuth } from '@/app/auth';
import { Button } from '@/components/ui/button';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { GlobalSearch } from '@/features/search/GlobalSearch';
import { DiarioChat } from '@/features/diario/DiarioChat';
import { Loading } from '@/components/ui/misc';
import { useCardGlow } from '@/components/ui/fx';

function Brand() {
  return (
    <div className="flex items-center gap-3 px-1">
      <BrandLogo size={38} />
      <div className="min-w-0 leading-none">
        <div className="font-brand text-[14px] uppercase leading-tight tracking-[.01em] text-fg">Central de Comando</div>
        <div className="mt-1 text-[10px] font-semibold uppercase tracking-[.32em] text-gold">Comercial</div>
      </div>
    </div>
  );
}

const GROUPS_KEY = 'ccc:nav-closed';
/** Grupos recolhidos, lembrados neste navegador. O grupo da página atual sempre abre. */
function useCollapsedGroups(activeGroup: NavGroup | undefined) {
  const [closed, setClosed] = React.useState<NavGroup[]>(() => {
    try { return JSON.parse(localStorage.getItem(GROUPS_KEY) ?? '[]'); } catch { return []; }
  });
  React.useEffect(() => { if (activeGroup && closed.includes(activeGroup)) setClosed((c) => c.filter((g) => g !== activeGroup)); }, [activeGroup]); // eslint-disable-line
  React.useEffect(() => { try { localStorage.setItem(GROUPS_KEY, JSON.stringify(closed)); } catch { /* ignore */ } }, [closed]);
  const toggle = (g: NavGroup) => setClosed((c) => (c.includes(g) ? c.filter((x) => x !== g) : [...c, g]));
  return { isOpen: (g: NavGroup) => !closed.includes(g), toggle };
}

function NavList({ onNavigate, idPrefix }: { onNavigate?: () => void; idPrefix: string }) {
  const loc = useLocation();
  const activeGroup = NAV.find((n) => (n.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(n.to)))?.group;
  const { isOpen, toggle } = useCollapsedGroups(activeGroup);
  return (
    <nav aria-label="Navegação principal" className="flex flex-col gap-1">
      {NAV_GROUPS.map((g) => {
        const open = isOpen(g);
        const listId = `${idPrefix}-grupo-${g.replace(/\W+/g, '-').toLowerCase()}`;
        const Chevron = open ? ChevronDown : ChevronRight;
        return (
          <div key={g}>
            <button type="button" onClick={() => toggle(g)} aria-expanded={open} aria-controls={listId}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-[10px] font-semibold uppercase tracking-[.2em] text-muted/80 transition hover:bg-surface-2 hover:text-fg">
              {g}
              <Chevron size={14} aria-hidden className="transition-transform duration-200" />
            </button>
            {/* grid-rows 0fr↔1fr: anima a altura sem medir o conteúdo; inert/hidden tira os links fechados do Tab */}
            <div id={listId} className={cn('grid transition-[grid-template-rows,opacity] duration-200 ease-out', open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}
              aria-hidden={!open} {...(!open ? { inert: '' } : {})}>
              <ul className="flex min-h-0 flex-col gap-0.5 overflow-hidden pb-2">
                {NAV.filter((n) => n.group === g).map(({ to, label, icon: Icon }) => (
                  <li key={to}>
                    <NavLink to={to} end={to === '/'} onClick={onNavigate} {...intent(to)}
                      className={({ isActive }) => cn('group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition',
                        isActive ? 'bg-surface-3 font-medium text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
                      {({ isActive }) => (<>
                        <span aria-hidden className={cn('absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-gold-300 transition-opacity', isActive ? 'opacity-100' : 'opacity-0')} />
                        <Icon size={17} aria-hidden className={isActive ? 'text-gold' : ''} />{label}
                      </>)}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function ScopeSelect() {
  const { scope, setScope } = useScope();
  const { active } = useInstitutions();
  return (
    <label className="flex items-center gap-2 text-xs">
      <span className="sr-only font-medium text-muted sm:not-sr-only">Instituição</span>
      <select value={scope} onChange={(e) => setScope(e.target.value)} className="field h-9 w-auto max-w-[6.5rem] py-1 pr-7 sm:max-w-none sm:pr-8" aria-label="Filtrar por instituição">
        <option value="all">Todas</option>
        {active.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        <option value="none">Sem instituição</option>
      </select>
    </label>
  );
}

function ThemeToggle() {
  const { settings, save } = useSettings();
  const dark = settings.theme !== 'light';
  return (
    <Button variant="ghost" size="icon" aria-label={dark ? 'Ativar modo claro' : 'Ativar modo escuro'} onClick={() => save({ theme: dark ? 'light' : 'dark' })}>
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </Button>
  );
}

export function AppShell() {
  return <MusicProvider><Shell /></MusicProvider>;
}

function Shell() {
  useAppIcon(); // logo personalizada também na aba e no atalho da tela inicial
  React.useEffect(() => { prefetchIdle(); }, []); // código das telas leves, com o navegador ocioso
  const loc = useLocation();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const pushRef = React.useRef<HTMLDivElement>(null);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const drawer = usePushDrawer(rootRef, pushRef);
  const bar = useCompactOnScroll(drawer.active, loc.pathname);
  const { mode, email, signOut } = useAuth();
  const { settings } = useSettings();

  React.useEffect(() => {
    const t = settings.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : settings.theme;
    document.documentElement.dataset.theme = t;
  }, [settings.theme]);
  const { hide } = drawer;
  React.useEffect(() => { hide(); }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { // foco no menu ao abrir (um quadro depois: o navegador ainda está tirando o foco da tela de trás)
    if (!drawer.open) return;
    const id = requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, [drawer.open]);
  useCardGlow();

  return (
    <div ref={rootRef} className="shell min-h-dvh lg:grid lg:grid-cols-[264px_1fr]"
      data-drawer={drawer.active || undefined} data-dragging={drawer.dragging || undefined}>
      <a href="#conteudo" className="card sr-only px-3 py-2 focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70]">Pular para o conteúdo</a>
      <aside className="scrollbar-thin sticky top-0 hidden h-dvh flex-col gap-6 overflow-y-auto border-r border-border/60 bg-surface/70 px-3 py-5 lg:flex">
        <Brand />
        <NavList idPrefix="lateral" />
        <div className="mt-auto space-y-2 px-1 text-xs text-muted">
          <div className="panel p-3">
            <div className="flex items-center gap-2"><span className={cn('h-1.5 w-1.5 rounded-full', mode === 'supabase' ? 'bg-success' : 'bg-orange')} aria-hidden />
              {mode === 'supabase' ? 'Supabase' : 'Local (navegador)'}</div>
            {email && <div className="mt-1 truncate text-fg/80">{email}</div>}
          </div>
          {mode === 'supabase' && <Button variant="ghost" size="sm" onClick={signOut} className="w-full"><LogOut size={14} />Sair</Button>}
        </div>
      </aside>

      {/* Menu do celular: fica por baixo do conteúdo, que é empurrado para a direita (ver .shell-push no CSS). */}
      <div className="drawer scrollbar-thin flex flex-col gap-6 overflow-y-auto overscroll-contain bg-surface px-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] lg:hidden"
        id="menu-celular" role="dialog" aria-modal="true" aria-label="Menu" aria-hidden={!drawer.open}
        {...(!drawer.open ? { inert: '' } : {})}>
        <div className="flex items-center justify-between"><Brand /><Button ref={closeRef} variant="ghost" size="icon" aria-label="Fechar menu" onClick={drawer.hide}><X size={18} /></Button></div>
        <NavList idPrefix="gaveta" onNavigate={drawer.hide} />
        {mode === 'supabase' && <Button variant="ghost" size="sm" onClick={signOut}><LogOut size={14} />Sair</Button>}
      </div>

      <div ref={pushRef} className="shell-push flex min-w-0 flex-col">
        {/* Com o menu aberto, a tela atrás não recebe foco nem toque (só a camada escura, que fecha o menu). */}
        <div className="contents" {...(drawer.open ? { inert: '' } : {})}>
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-border/60 bg-bg/80 px-4 py-2.5 backdrop-blur-md lg:px-8">
          <div className="flex items-center gap-2 lg:hidden">
            <Button variant="ghost" size="icon" aria-label="Abrir menu" aria-expanded={drawer.open} aria-controls="menu-celular" onClick={drawer.show}><Menu size={20} /></Button>
            <BrandLogo size={28} />
          </div>
          <div className="flex items-center gap-2 text-xs text-muted">
            <span className="hidden lg:inline">Fuso: America/Recife</span>
            {mode === 'local' && (
              <span className="chip border-orange/40 text-orange" title="Modo local: os dados ficam salvos apenas neste navegador. Exporte backups em Configurações.">
                <HardDrive size={12} aria-hidden /><span className="hidden sm:inline">Dados só neste navegador</span><span className="sr-only sm:hidden">Dados só neste navegador</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-1"><MusicButton /><DiarioChat /><GlobalSearch /><ScopeSelect /><ThemeToggle /></div>
        </header>
        <NetStatus />
        {mode === 'supabase' && loc.pathname !== '/agenda' && loc.pathname !== '/reunioes' && <GoogleAutoSync />}
        <main id="conteudo" className="shell-push-main mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">
          <ErrorBoundary resetKey={loc.pathname}>
            <React.Suspense fallback={<Loading />}><div key={loc.pathname} className="fx-pane"><Outlet /></div></React.Suspense>
          </ErrorBoundary>
        </main>
        {/* Barra inferior: encolhe ao rolar para baixo, volta ao rolar para cima (useCompactOnScroll + .tabbar no CSS). */}
        <nav aria-label="Atalhos" className="tabbar lg:hidden" data-compact={bar.compact || undefined} onFocusCapture={bar.expand}>
          {NAV.filter((n) => MOBILE_TABS.includes(n.to)).map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'} {...intent(to)} className={({ isActive }) => cn('tabbar-item', isActive ? 'text-gold' : 'text-muted')}>
              {({ isActive }) => (<>
                <span className={cn('tabbar-icon', isActive && 'bg-gold-300/15')} aria-hidden><Icon size={21} strokeWidth={isActive ? 2.25 : 2} /></span>
                <span className={cn('tabbar-label', isActive && 'font-semibold')}>{label.split(' ')[0]}</span>
              </>)}
            </NavLink>
          ))}
          <button type="button" onClick={drawer.show} aria-expanded={drawer.open} aria-controls="menu-celular" className="tabbar-item text-muted">
            <span className="tabbar-icon" aria-hidden><Menu size={21} /></span><span className="tabbar-label">Mais</span>
          </button>
        </nav>
        <MiniPlayer />
        </div>
        {/* Conteúdo empurrado: escurece levemente e um toque fecha o menu. */}
        {drawer.active && <div className="shell-scrim lg:hidden" aria-hidden onClick={drawer.hide} />}
      </div>
    </div>
  );
}
