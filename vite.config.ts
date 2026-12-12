import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import type { Plugin } from 'vite';

/**
 * Gera dist/sw.js (service worker do modo offline) com a lista de arquivos desta versão.
 * O conteúdo muda a cada build → o navegador instala a versão nova sozinho.
 * Ficam de fora os pacotes pesados usados só ao exportar PDF (guardados quando forem usados).
 */
function serviceWorker(): Plugin {
  const OPTIONAL = /jspdf|html2canvas|purify|\.map$/;
  const PUBLIC = ['/manifest.webmanifest', '/apple-touch-icon.png', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/favicon-64.png', '/icons/apple-touch-icon.png'];
  return {
    name: 'central-service-worker',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter((f) => !OPTIONAL.test(f)).map((f) => `/${f}`).sort();
      const list = [...files, ...PUBLIC];
      const version = crypto.createHash('sha256').update(list.join('\n')).digest('hex').slice(0, 12);
      const template = fs.readFileSync(path.resolve(__dirname, 'src/sw/sw-template.js'), 'utf8');
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: template.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(list)) });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as any);
