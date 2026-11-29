/* O CI é o que garante as regras desta etapa; se alguém o simplificar, isto avisa.
   Lê o ci.yml como texto (sem parser de YAML: não é dependência do projeto) e separa
   os jobs pela indentação. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const ci = readFileSync(join(RAIZ, '.github', 'workflows', 'ci.yml'), 'utf8').replace(/\r\n/g, '\n')

const jobs = {}
{
  const corpo = ci.slice(ci.indexOf('\njobs:\n') + 7)
  const partes = corpo.split(/^ {2}([\w-]+):\s*$/m)
  for (let i = 1; i < partes.length; i += 2) jobs[partes[i]] = partes[i + 1]
}

test('o check obrigatório do master continua com o mesmo nome', () => {
  assert.ok(
    jobs['build-test-audit'],
    'job build-test-audit sumiu (é o check exigido pela proteção do master)',
  )
})

test('build-test-audit confere versão, ferramentas, bundle e deploy', () => {
  const j = jobs['build-test-audit']
  for (const passo of [
    'npm run check:versao',
    'npm run test:tools',
    'node tools/check-bundle-web.mjs',
    'node tools/check-deploy-scripts.mjs',
    'npm run audit:gate',
  ]) {
    assert.ok(j.includes(passo), `falta "${passo}"`)
  }
  assert.match(j, /--coverage/, 'cobertura informativa (T-10)')
})

test('banco: SQL Server do zero, migrações 2x e migrate diff', () => {
  const j = jobs.banco
  assert.ok(j, 'job banco ausente')
  assert.match(j, /mcr\.microsoft\.com\/mssql\/server/)
  assert.ok(
    (j.match(/migrate deploy/g) ?? []).length >= 2,
    'migrate deploy precisa rodar duas vezes',
  )
  assert.match(
    j,
    /No pending migrations to apply/,
    'a segunda execução tem de provar que não aplicou nada',
  )
  assert.match(j, /migrate diff[^\n]*--exit-code/)
  assert.match(j, /smoke-rollback/)
})

test('segredos: gitleaks no histórico inteiro, binário conferido', () => {
  const j = jobs.segredos
  assert.ok(j, 'job segredos ausente')
  assert.match(j, /fetch-depth:\s*0/)
  assert.match(j, /gitleaks git/)
  assert.match(j, /sha256sum -c/)
})

test('pacote: monta, prova que sobe e publica o .zip com o SHA-256', () => {
  const j = jobs.pacote
  assert.ok(j, 'job pacote ausente')
  assert.match(j, /montar-pacote\.mjs/)
  assert.match(j, /provar-pacote\.mjs/)
  assert.match(j, /upload-artifact/)
  assert.match(j, /\.sha256/)
})

test('e2e só em push para master e no disparo manual', () => {
  const j = jobs.e2e
  assert.ok(j, 'job e2e ausente')
  assert.match(ci, /workflow_dispatch:/)
  assert.match(
    j,
    /if:\s*github\.event_name == 'push' && github\.ref == 'refs\/heads\/master' \|\| github\.event_name == 'workflow_dispatch'/,
  )
  assert.match(j, /playwright install --with-deps chromium/)
})

test('todo setup-node usa o .nvmrc', () => {
  const passos = (ci.match(/actions\/setup-node@/g) ?? []).length
  const comArquivo = (ci.match(/node-version-file:\s*\.nvmrc/g) ?? []).length
  assert.ok(passos > 0)
  assert.equal(comArquivo, passos)
  assert.doesNotMatch(ci, /^\s*node-version:\s/m)
})
