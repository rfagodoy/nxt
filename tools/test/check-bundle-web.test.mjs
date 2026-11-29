import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { varrerTexto, varrerPasta } from '../check-bundle-web.mjs'

const nomes = (achados) => achados.map((a) => a.nome).sort()

test('código de tela comum não reprova', () => {
  const js =
    'const t="Prismático e seleção de itens";fetch("/bff/api/contracts");const s="Selecione um item da lista"'
  assert.deepEqual(varrerTexto(js, 'a.js'), [])
})

test('cliente do Prisma no bundle reprova', () => {
  assert.deepEqual(nomes(varrerTexto('const p=new PrismaClient({})', 'a.js')), ['Prisma Client'])
  assert.deepEqual(nomes(varrerTexto('require("@prisma/client")', 'a.js')), ['Prisma Client'])
})

test('string de conexão e nomes de segredo reprovam', () => {
  assert.deepEqual(nomes(varrerTexto('x="sqlserver://h:1433;database=nxt"', 'a.js')), [
    'string de conexão SQL Server',
  ])
  assert.deepEqual(nomes(varrerTexto('process.env.AUTH_JWT_SECRET', 'a.js')), ['nome de segredo'])
  assert.deepEqual(nomes(varrerTexto('k.MAIL_ENCRYPTION_KEY', 'a.js')), ['nome de segredo'])
  assert.deepEqual(nomes(varrerTexto('DATABASE_URL', 'a.js')), ['nome de segredo'])
})

test('nome de variável como texto de ajuda na tela passa; lido pelo código, reprova', () => {
  const ajuda =
    '(0,t.jsx)("code",{children:"MAIL_ENCRYPTION_KEY"})," (ou ",(0,t.jsx)("code",{children:"AUTH_JWT_SECRET"})'
  assert.deepEqual(varrerTexto(ajuda, 'a.js'), [])
  assert.deepEqual(nomes(varrerTexto(ajuda + ';const k=process.env.AUTH_JWT_SECRET', 'a.js')), [
    'nome de segredo',
  ])
})

test('trecho de SQL reprova', () => {
  assert.deepEqual(nomes(varrerTexto('q="select id, nome from users where x=1"', 'a.js')), ['SQL'])
  assert.deepEqual(nomes(varrerTexto('q="INSERT INTO contracts (a) VALUES (1)"', 'a.js')), ['SQL'])
  assert.deepEqual(nomes(varrerTexto('q="DELETE FROM partners WHERE id=1"', 'a.js')), ['SQL'])
})

test('chave privada reprova', () => {
  assert.deepEqual(nomes(varrerTexto('-----BEGIN RSA PRIVATE KEY-----', 'a.js')), ['chave privada'])
})

test('o achado traz arquivo e trecho curto', () => {
  const [a] = varrerTexto('x'.repeat(500) + 'new PrismaClient()' + 'y'.repeat(500), 'pasta/a.js')
  assert.equal(a.arquivo, 'pasta/a.js')
  assert.match(a.trecho, /PrismaClient/)
  assert.ok(a.trecho.length <= 140)
})

test('varre a pasta inteira, só arquivos que vão ao navegador', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'bundle-'))
  try {
    mkdirSync(join(pasta, 'chunks'))
    writeFileSync(join(pasta, 'chunks', 'limpo.js'), 'console.log("ok")')
    writeFileSync(join(pasta, 'chunks', 'sujo.js'), 'new PrismaClient()')
    writeFileSync(join(pasta, 'estilo.css'), '/* sqlserver://x */')
    writeFileSync(join(pasta, 'chunks', 'sujo.js.map'), 'new PrismaClient()') // mapa não é servido
    const achados = varrerPasta(pasta)
    assert.equal(achados.length, 2)
    assert.deepEqual(achados.map((a) => a.arquivo.split('\\').join('/')).sort(), [
      'chunks/sujo.js',
      'estilo.css',
    ])
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})
