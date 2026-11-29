#!/usr/bin/env node
/* Catálogo de rotas e permissões da API (C-08): docs/rotas-e-permissoes.md.
 *
 *   node tools/rotas-e-permissoes.mjs           confere (sai com erro se estiver desatualizado)
 *   node tools/rotas-e-permissoes.mjs --gerar   regrava o arquivo
 *
 * O catálogo sai dos decorators dos controllers (@Public, @Autenticado, @Roles), lidos
 * pelo mesmo código que o guard usa em tempo de execução. Quem faz o trabalho é o teste
 * apps/api/src/auth/catalogo-de-rotas.test.ts: os controllers são TypeScript com
 * decorators, e o vitest já sabe carregá-los — repetir esse carregamento aqui seria
 * manter dois caminhos para a mesma coisa. */
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const API = join(RAIZ, 'apps', 'api')
const require = createRequire(join(API, 'package.json'))

const gerar = process.argv.includes('--gerar')
const pkg = require.resolve('vitest/package.json')
const bin = require('vitest/package.json').bin
const cli = join(dirname(pkg), typeof bin === 'string' ? bin : bin.vitest)

const r = spawnSync(process.execPath, [cli, 'run', 'src/auth/catalogo-de-rotas.test.ts'], {
  cwd: API,
  stdio: 'inherit',
  env: { ...process.env, NXT_GERAR_ROTAS: gerar ? '1' : '' },
})
if (r.status === 0)
  console.log(gerar ? '\ndocs/rotas-e-permissoes.md regravado.' : '\nCatálogo de rotas em dia.')
else
  console.error(
    gerar
      ? '\nFalha ao gerar o catálogo.'
      : '\nCatálogo desatualizado: rode node tools/rotas-e-permissoes.mjs --gerar',
  )
process.exit(r.status ?? 1)
