/**
 * Ícone do app (aba do navegador e atalho na tela inicial) = logo enviada em Configurações → Identidade visual.
 *
 * - Ícones fixos (index.html, /manifest.webmanifest, public/icons) = logo da CPPEM, gerados com a mesma regra daqui.
 * - Com logo: gera ícones quadrados PNG a partir dela (fundo escuro, logo centralizada com margem) e troca:
 *   o favicon, o apple-touch-icon (iPhone/iPad) e o manifesto (Android/Chrome), que passa a ser um manifesto
 *   gerado aqui mesmo (blob:, permitido pela CSP em manifest-src) com os ícones da logo.
 * O celular grava o ícone no momento em que o atalho é criado: para trocar o ícone de um atalho antigo, é preciso
 * remover o atalho e adicionar de novo depois de enviar a logo.
 */
const BG = '#0B0B0D';
const DEFAULT_MANIFEST = '/manifest.webmanifest';

/**
 * Cor de fundo do ícone: se os 4 cantos da logo forem opacos e da mesma cor (logo com fundo próprio, ex.: branco),
 * usa essa cor — assim o ícone não vira "uma caixa dentro de outra". Logo transparente: fundo escuro da Central.
 */
export function backgroundFor(img: HTMLImageElement): string {
  try {
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return BG;
    g.drawImage(img, 0, 0);
    const pts = [[0, 0], [c.width - 1, 0], [0, c.height - 1], [c.width - 1, c.height - 1]].map(([x, y]) => g.getImageData(x, y, 1, 1).data);
    if (pts.some((d) => d[3] < 240)) return BG;
    const close = pts.every((d) => Math.abs(d[0] - pts[0][0]) + Math.abs(d[1] - pts[0][1]) + Math.abs(d[2] - pts[0][2]) < 30);
    return close ? `rgb(${pts[0][0]}, ${pts[0][1]}, ${pts[0][2]})` : BG;
  } catch { return BG; }
}

/** Recorte da parte visível da logo (sem a margem transparente que muitas imagens trazem). */
type Box = { x: number; y: number; w: number; h: number };
export function visibleBox(img: HTMLImageElement): Box {
  const full = { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight };
  try {
    const c = document.createElement('canvas'); c.width = full.w; c.height = full.h;
    const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return full;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, full.w, full.h).data;
    let x0 = full.w, y0 = full.h, x1 = -1, y1 = -1;
    for (let y = 0; y < full.h; y++) for (let x = 0; x < full.w; x++) {
      if (d[(y * full.w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return x1 < 0 ? full : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  } catch { return full; }
}

/** Desenha a imagem centralizada num quadrado; `pad` = margem (fração do lado). */
function squarePng(img: HTMLImageElement, size: number, pad: number, bg = BG, box: Box = { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }): string {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) throw new Error('canvas indisponível');
  g.fillStyle = bg; g.fillRect(0, 0, size, size);
  const side = size * (1 - 2 * pad);
  const k = Math.min(side / box.w, side / box.h);
  const w = box.w * k, h = box.h * k;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, box.x, box.y, box.w, box.h, (size - w) / 2, (size - h) / 2, w, h);
  return c.toDataURL('image/png');
}

const loadImage = (src: string) => new Promise<HTMLImageElement>((res, rej) => {
  const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('logo ilegível')); i.src = src;
});

/** Link <link rel=...> marcado como gerenciado por este módulo (cria se não existir). */
function link(rel: string, attrs: Record<string, string>): HTMLLinkElement {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"][data-app-icon]`);
  if (!el) { el = document.createElement('link'); el.rel = rel; el.dataset.appIcon = ''; document.head.appendChild(el); }
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

let manifestBlob: string | null = null;
let applied: string | null = null;
/** Ícones padrão do index.html, guardados para voltar a eles quando a logo for removida. */
let defaults: HTMLLinkElement[] | null = null;

/** Ícones gerados a partir da logo (exportado para teste). */
export async function buildIcons(src: string) {
  const img = await loadImage(src);
  const bg = backgroundFor(img);
  const box = visibleBox(img);
  return {
    favicon: squarePng(img, 64, 0.06, bg, box),
    apple: squarePng(img, 180, 0.1, bg, box), // o iPhone arredonda os cantos sozinho: quadrado cheio, sem borda
    i192: squarePng(img, 192, 0.1, bg, box),
    i512: squarePng(img, 512, 0.1, bg, box),
    maskable: squarePng(img, 512, 0.2, bg, box), // zona segura do Android (recorte em círculo)
  };
}

/** data: URL → Blob, sem fetch (a CSP não libera fetch de data:). */
export function dataUrlToBlob(u: string): Blob | null {
  const m = /^data:([^;,]+);base64,(.*)$/.exec(u); if (!m) return null;
  const bin = atob(m[2]); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new Blob([out], { type: m[1] });
}

/**
 * Aplica a logo como ícone do app; `null` volta ao monograma padrão. Nunca lança erro.
 * `publishApple`: guarda o PNG do iPhone num endereço https e devolve esse endereço. O iPhone ignora ícones
 * data:/blob: ao criar o atalho na tela de início (usaria uma miniatura da página), então o link
 * apple-touch-icon precisa apontar para um arquivo de verdade.
 */
export async function applyAppIcon(logoUrl: string | null, publishApple?: (png: Blob) => Promise<string | null>): Promise<void> {
  if (typeof document === 'undefined' || applied === logoUrl) return;
  applied = logoUrl;
  defaults ??= [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"]:not([data-app-icon]), link[rel="apple-touch-icon"]:not([data-app-icon])')];
  const manifest = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  try {
    if (!logoUrl) throw new Error('padrão');
    const icons = await buildIcons(logoUrl);
    if (applied !== logoUrl) return; // outra troca começou enquanto gerava
    defaults.forEach((l) => l.remove()); // sem concorrência: o navegador só vê os ícones da logo
    link('icon', { type: 'image/png', sizes: '64x64', href: icons.favicon });
    const apple = link('apple-touch-icon', { sizes: '180x180', href: icons.apple });
    const png = publishApple ? dataUrlToBlob(icons.apple) : null;
    if (publishApple && png) {
      void publishApple(png).then((https) => { if (https && applied === logoUrl && apple.isConnected) apple.href = https; }).catch(() => {});
    }
    const res = await fetch(DEFAULT_MANIFEST).then((r) => r.json()).catch(() => ({}));
    const json = { ...res, icons: [
      { src: icons.i192, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: icons.i512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: icons.maskable, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ], start_url: `${location.origin}/`, scope: `${location.origin}/` };
    const url = URL.createObjectURL(new Blob([JSON.stringify(json)], { type: 'application/manifest+json' }));
    if (manifestBlob) URL.revokeObjectURL(manifestBlob);
    manifestBlob = url;
    if (manifest) manifest.href = url;
  } catch {
    // Sem logo (ou logo ilegível): volta tudo ao padrão.
    document.head.querySelectorAll('link[data-app-icon]').forEach((l) => l.remove());
    defaults?.forEach((l) => { if (!l.isConnected) document.head.appendChild(l); });
    if (manifest) manifest.href = DEFAULT_MANIFEST;
    if (manifestBlob) { URL.revokeObjectURL(manifestBlob); manifestBlob = null; }
  }
}
