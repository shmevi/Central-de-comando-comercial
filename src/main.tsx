import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
// Fontes embutidas no app (sem chamar o Google Fonts: nada de IP do usuário enviado a terceiros).
// O subconjunto "latin" cobre todos os acentos do português.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './styles/index.css';
import './styles/brand-font';

try {
  const t = JSON.parse(localStorage.getItem('ccc:v1:settings') ?? '[]')[0]?.theme;
  document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark';
} catch { document.documentElement.dataset.theme = 'dark'; }

// Modo offline: o service worker guarda o app no aparelho para abrir sem internet (só no build de produção).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* sem SW: só não abre offline */ }); });
}

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
