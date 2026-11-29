import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  novoRegistro,
  carregarRegistro,
  apagarCriados,
  exigirMarcaLivre,
} from '../smoke/registro-de-criados.mjs'

/* prisma falso: cada modelo registra os deleteMany que recebeu */
function prismaFalso(modelos) {
  const chamadas = []
  const p = { chamadas }
  for (const m of modelos) {
    p[m] = {
      deleteMany: async (args) => {
        chamadas.push({ modelo: m, args })
        return { count: args.where.id.in.length }
      },
    }
  }
  return p
}

test('apaga pelo id, na ordem pedida (filhos antes)', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'reg-'))
  try {
    const r = novoRegistro('t', { pasta })
    r.anotar('partner', ['p1', 'p2'])
    r.anotar('contract', ['c1'])
    const prisma = prismaFalso(['partner', 'contract'])
    const apagados = await apagarCriados(prisma, r, ['contract', 'partner'])
    assert.deepEqual(
      prisma.chamadas.map((c) => c.modelo),
      ['contract', 'partner'],
    )
    assert.deepEqual(prisma.chamadas[1].args, { where: { id: { in: ['p1', 'p2'] } } })
    assert.deepEqual(apagados, { contract: 1, partner: 2 })
    assert.equal(r.vazio(), true, 'o que foi apagado sai do registro')
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('fatia em 1000 ids (limite de parâmetros do SQL Server) e nunca manda lista vazia', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'reg-'))
  try {
    const r = novoRegistro('t', { pasta })
    r.anotar(
      'partner',
      Array.from({ length: 2500 }, (_, i) => `p${i}`),
    )
    const prisma = prismaFalso(['partner', 'contract'])
    await apagarCriados(prisma, r, ['contract', 'partner'])
    assert.deepEqual(
      prisma.chamadas.map((c) => c.args.where.id.in.length),
      [1000, 1000, 500],
    )
    assert.ok(prisma.chamadas.every((c) => c.modelo === 'partner'))
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('modelo anotado fora da ordem é erro (não apaga às cegas)', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'reg-'))
  try {
    const r = novoRegistro('t', { pasta })
    r.anotar('workflowTask', ['t1'])
    await assert.rejects(apagarCriados(prismaFalso(['partner']), r, ['partner']), /workflowTask/)
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('anotar não duplica e ignora vazio', () => {
  const r = novoRegistro('t', { pasta: tmpdir() })
  r.anotar('partner', ['a', 'a', 'b'])
  r.anotar('partner', ['b', null, undefined])
  assert.deepEqual(r.ids('partner'), ['a', 'b'])
})

test('salvo e recarregado em outro processo devolve os mesmos ids', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'reg-'))
  try {
    const r = novoRegistro('seed-demo', { pasta })
    r.anotar('contract', ['c1', 'c2'])
    r.salvar()
    const de = carregarRegistro('seed-demo', { pasta })
    assert.deepEqual(de.ids('contract'), ['c1', 'c2'])
    de.apagarArquivo()
    assert.equal(existsSync(de.arquivo), false)
    assert.equal(carregarRegistro('seed-demo', { pasta }), null)
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('marca já existente aborta, dizendo o que existe', () => {
  assert.doesNotThrow(() => exigirMarcaLivre({ 'parceiros DEMO': 0, 'contratos DEMO': 0 }))
  assert.throws(
    () => exigirMarcaLivre({ 'parceiros DEMO': 2, 'contratos DEMO': 0 }),
    /2 parceiros DEMO/,
  )
})
