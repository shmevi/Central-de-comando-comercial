// Gera supabase/functions/central-mcp/index.ts (arquivo único, sem dependências) a partir de src/integrations/mcp/server.ts.
// Uso: node scripts/build-mcp.mjs  (ou npm run build:mcp). Com --check, só confere se o arquivo está atualizado.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'supabase/functions/central-mcp/index.ts');

export async function bundleMcp() {
  const r = await build({
    stdin: { contents: `import { handleMcp } from './src/integrations/mcp/server';\ndeclare const Deno: any;\nDeno.serve((req: Request) => handleMcp(req, { env: (k: string) => Deno.env.get(k) }));\n`, resolveDir: root, loader: 'ts', sourcefile: 'entry.ts' },
    bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', write: false, legalComments: 'none',
    alias: { '@': path.join(root, 'src') },
  });
  const header = '// GERADO por scripts/build-mcp.mjs a partir de src/integrations/mcp/server.ts. Não edite à mão: rode `npm run build:mcp`.\n'
    + '// Edge Function `central-mcp` (servidor MCP da Central). Publicar com "Verify JWT" DESLIGADO: a função confere a chave pessoal sozinha.\n';
  return header + r.outputFiles[0].text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const code = await bundleMcp();
  if (process.argv.includes('--check')) {
    const cur = readFileSync(out, 'utf8');
    if (cur !== code) { console.error('supabase/functions/central-mcp/index.ts desatualizado: rode npm run build:mcp'); process.exit(1); }
    console.log('central-mcp em dia');
  } else { writeFileSync(out, code); console.log('gerado', path.relative(root, out)); }
}
