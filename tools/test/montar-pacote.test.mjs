import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  LAYOUT,
  deveCopiar,
  sha256DoArquivo,
  linhaSha256,
  nomeDoPacote,
  proibidosNoPacote,
  importaDeSrc,
} from '../montar-pacote.mjs'

test('layout é o mesmo que o instalador copia (deploy/windows/install-nxt.ps1)', () => {
  assert.deepEqual(LAYOUT, [
    'apps/api',
    'apps/web',
    'packages',
    'deploy',
    'tools',
    'node_modules',
    'package.json',
    'package-lock.json',
  ])
})

for (const caminho of [
  'apps/api/dist/apps/api/src/main.js',
  'apps/api/package.json',
  'apps/web/.next/BUILD_ID',
  'apps/web/.next/static/chunks/a.js',
  'apps/web/public/logo.svg',
  'apps/web/next.config.ts',
  'apps/api/.env.example',
  'packages/database/prisma/schema.prisma',
  'packages/database/prisma/migrations/20261123140000_codigo_das_telas/migration.sql',
  'packages/contracts-core/dist/index.js',
  'deploy/windows/install-nxt.ps1',
  'tools/prisma-env.mjs',
]) {
  test(`copia ${caminho}`, () => assert.equal(deveCopiar(caminho), true))
}

for (const caminho of [
  'apps/api/.env',
  'apps/web/.env.local',
  'apps/web/.env.production',
  'apps/web/.next/cache/webpack/x.pack',
  'apps/web/src/app/page.tsx',
  'apps/api/node_modules/x/index.js',
  'packages/contracts-core/node_modules/.vite/x',
  'packages/workflow-core/test/a.test.ts',
  'apps/api/src/auth/auth.service.test.ts',
  'apps/api/dist/apps/api/src/auth/auth.service.test.js',
  'apps/api/.turbo/turbo-build.log',
  'apps/api/dist/tsconfig.build.tsbuildinfo',
  'apps/api/uploads/anexo.pdf',
  'tools/test/check-versao.test.mjs',
]) {
  test(`não copia ${caminho}`, () => assert.equal(deveCopiar(caminho), false))
}

test('caminho com barra invertida (Windows) vale igual', () => {
  assert.equal(deveCopiar('apps\\api\\.env'), false)
  assert.equal(deveCopiar('apps\\api\\dist\\main.js'), true)
})

test('SHA-256 de conteúdo conhecido e linha no formato do sha256sum', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'pac-'))
  try {
    const arq = join(pasta, 'x.zip')
    writeFileSync(arq, 'abc')
    const hash = await sha256DoArquivo(arq)
    assert.equal(hash, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    assert.equal(linhaSha256(hash, 'x.zip'), `${hash}  x.zip\n`)
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('nome do pacote leva versão e plataforma', () => {
  assert.equal(nomeDoPacote('2.3.0', 'win32'), 'nxt-2.3.0-windows-x64')
  assert.equal(nomeDoPacote('2.3.0', 'linux'), 'nxt-2.3.0-linux-x64')
})

test('ferramentas de desenvolvimento no node_modules do pacote são problema', () => {
  assert.deepEqual(
    proibidosNoPacote(['vitest', 'eslint', '@nestjs/cli', 'turbo', 'next', 'prisma']),
    ['vitest', 'eslint', '@nestjs/cli', 'turbo'],
  )
  assert.deepEqual(proibidosNoPacote(['next', 'prisma', '@prisma/client']), [])
})

test('next.config que importa de ./src/ é recusado (src não vai no pacote)', () => {
  assert.equal(importaDeSrc("import { X } from './src/lib/csp'"), true)
  assert.equal(importaDeSrc("const x = require('./src/lib/csp')"), true)
  assert.equal(importaDeSrc("import { X } from './csp-sem-pagina'"), false)
})
