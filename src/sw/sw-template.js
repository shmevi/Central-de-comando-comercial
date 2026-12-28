/* Service worker da Central (gerado no build por vite.config.ts a partir deste modelo — não edite dist/sw.js).
 * Faz o app ABRIR sem internet: guarda no aparelho a página e os arquivos da versão atual.
 * - Página (navegação): tenta a rede primeiro (pega a versão nova); sem rede ou demorando, usa a cópia.
 * - /assets/ (nomes com hash, nunca mudam): cópia primeiro.
 * - Outros arquivos do próprio site (ícones, manifesto): cópia na hora e atualiza em segundo plano.
 * - Nada de outros endereços (Supabase etc.) passa por aqui: dados ficam com o modo offline do app (IndexedDB). */
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const SHELL = 'central-shell-' + VERSION;
const RUNTIME = 'central-runtime';
const NAV_TIMEOUT = 6000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // Um arquivo que falhar não impede os outros (ele é guardado quando for usado).
    await Promise.all(PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('central-shell-') && key !== SHELL) await caches.delete(key);
    // Arquivos de versões antigas guardados sob demanda: remove (os da versão atual estão no SHELL).
    const rt = await caches.open(RUNTIME);
    for (const req of await rt.keys()) if (new URL(req.url).pathname.startsWith('/assets/') && !PRECACHE.includes(new URL(req.url).pathname)) await rt.delete(req);
    await self.clients.claim();
  })());
});

const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));

async function page(request) {
  const cache = await caches.open(SHELL);
  try {
    const res = await Promise.race([fetch(request), timeout(NAV_TIMEOUT)]);
    // Páginas estáticas (ex.: /privacidade.html) não podem tomar o lugar da cópia do app.
    const path = new URL(request.url).pathname;
    const isApp = !path.endsWith('.html') || path === '/index.html';
    if (isApp && res.ok && (res.headers.get('content-type') || '').includes('text/html')) cache.put('/index.html', res.clone());
    return res;
  } catch {
    return (await cache.match('/index.html')) || (await caches.match('/index.html')) || Response.error();
  }
}

async function asset(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) (await caches.open(RUNTIME)).put(request, res.clone());
  return res;
}

async function other(request) {
  const hit = await caches.match(request);
  const fresh = fetch(request).then(async (res) => { if (res.ok) (await caches.open(RUNTIME)).put(request, res.clone()); return res; }).catch(() => hit || Response.error());
  return hit || fresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase e outros: direto na rede
  if (url.searchParams.has('rede') || url.pathname === '/sw.js') return; // teste de conexão do app / o próprio SW
  if (request.mode === 'navigate') return event.respondWith(page(request));
  if (url.pathname.startsWith('/assets/')) return event.respondWith(asset(request));
  event.respondWith(other(request));
});
