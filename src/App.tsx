import { Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/app/auth';
import { ScopeProvider } from '@/app/scope';
import { ToastProvider } from '@/components/ui/toast';
import { AppShell } from '@/components/layout/AppShell';
import { PAGE_LOADERS } from '@/app/routes';
import { lazyPage } from '@/app/staleBuild';
import { ErrorState, Loading } from '@/components/ui/misc';
import Hoje from '@/pages/Hoje';
import Login, { ConfigError, SetPassword } from '@/pages/Login';

const Rotina = lazyPage(PAGE_LOADERS['/rotina']);
const Agenda = lazyPage(PAGE_LOADERS['/agenda']);
const Disparos = lazyPage(PAGE_LOADERS['/disparos']);
const WhatsApp = lazyPage(PAGE_LOADERS['/whatsapp']);
const Arquivos = lazyPage(PAGE_LOADERS['/arquivos']);
const Equipes = lazyPage(PAGE_LOADERS['/equipes']);
const EquipePessoa = lazyPage(PAGE_LOADERS['/equipes/:personId']);
const ProjetoMapa = lazyPage(PAGE_LOADERS['/projetos/:id']);
const Treinamentos = lazyPage(PAGE_LOADERS['/treinamentos']);
const Reunioes = lazyPage(PAGE_LOADERS['/reunioes']);
const Projetos = lazyPage(PAGE_LOADERS['/projetos']);
const Relatorios = lazyPage(PAGE_LOADERS['/relatorios']);
const Senhas = lazyPage(PAGE_LOADERS['/senhas']);
const Configuracoes = lazyPage(PAGE_LOADERS['/configuracoes']);

function NotFound() { return <ErrorState message="Página não encontrada." />; }

function Gate() {
  const { status, error } = useAuth();
  if (status === 'loading') return <Loading label="Preparando a central…" />;
  if (status === 'config_error') return <ConfigError message={error ?? ''} />;
  if (status === 'set_password') return <SetPassword />;
  if (status === 'error') return <div className="p-4"><ErrorState message={`Não foi possível iniciar: ${error}`} onRetry={() => location.reload()} /></div>;
  if (status === 'signed_out') return <Login />;
  return (
    <ScopeProvider>
      <Suspense fallback={<Loading />}>{/* fallback só para o primeiro carregamento; as telas têm Suspense dentro do AppShell */}
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<Hoje />} />
            <Route path="rotina" element={<Rotina />} />
            <Route path="agenda" element={<Agenda />} />
            <Route path="disparos" element={<Disparos />} />
            <Route path="whatsapp" element={<WhatsApp />} />
            <Route path="arquivos" element={<Arquivos />} />
            <Route path="equipes" element={<Equipes />} />
            <Route path="equipes/:personId" element={<EquipePessoa />} />
            <Route path="treinamentos" element={<Treinamentos />} />
            <Route path="reunioes" element={<Reunioes />} />
            <Route path="projetos" element={<Projetos />} />
            <Route path="projetos/:id" element={<ProjetoMapa />} />
            <Route path="relatorios" element={<Relatorios />} />
            <Route path="senhas" element={<Senhas />} />
            <Route path="configuracoes" element={<Configuracoes />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </ScopeProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider><Gate /></AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
