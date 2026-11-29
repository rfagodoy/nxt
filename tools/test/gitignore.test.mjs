/* S-40b: arquivo de segredo nunca entra no Git, o exemplo sempre entra.
   Pergunta ao próprio Git (`check-ignore`), não lê o .gitignore na mão: é o
   comportamento do Git que importa, com todas as regras somadas. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const ignorado = (caminho) =>
  spawnSync('git', ['check-ignore', '-q', '--no-index', caminho], { cwd: RAIZ }).status === 0

for (const caminho of [
  '.env',
  '.env.local',
  '.env.production',
  'apps/api/.env',
  'apps/api/.env.staging',
  'apps/web/.env.production.local',
  '.nxt-roteiros/seed-demo.json',
  'pacote/nxt.zip',
]) {
  test(`ignora ${caminho}`, () => assert.equal(ignorado(caminho), true))
}

for (const caminho of ['apps/api/.env.example', 'apps/web/.env.example', '.env.example']) {
  test(`versiona ${caminho}`, () => assert.equal(ignorado(caminho), false))
}
