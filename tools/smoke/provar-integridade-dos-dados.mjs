/* Prova, direto no banco, o que a Etapa 4 da aderência promete sobre os dados.
 *
 * Cada verificação roda numa transação que é DESFEITA no fim — o roteiro não deixa
 * nada para trás e pode rodar em qualquer base de desenvolvimento, quantas vezes quiser.
 *
 *  - L-06: as trilhas de auditoria recusam UPDATE e DELETE (trigger).
 *  - E-10: READ_COMMITTED_SNAPSHOT ligado.
 *  - B-02: contrato com organização inexistente é recusado (FK).
 *  - B-03: situação fora do domínio é recusada (CHECK); número de contrato repetido na
 *          mesma organização é recusado (índice único filtrado); documento de parceiro idem.
 *  - L-09: o registro da importação é imutável.
 *
 * Uso: node tools/smoke/run-with-env.mjs tools/smoke/provar-integridade-dos-dados.mjs
 */
import { PrismaClient } from '@prisma/client'
import { randomUUID } from 'node:crypto'

const prisma = new PrismaClient()
let pass = 0,
  fail = 0
const check = (ok, label, extra = '') => {
  if (ok) {
    pass++
    console.log(`  OK   ${label}`)
  } else {
    fail++
    console.log(`  FALHA ${label} ${extra}`)
  }
}

class Desfazer extends Error {}

/** Roda `fn` numa transação e a desfaz. Devolve a mensagem do erro do banco (ou null). */
async function recusado(fn) {
  try {
    await prisma.$transaction(async (tx) => {
      await fn(tx)
      throw new Desfazer()
    })
    return null
  } catch (e) {
    if (e instanceof Desfazer) return null
    return String(e?.message ?? e)
  }
}

const tabelaExiste = async (nome) =>
  (await prisma.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM sys.tables WHERE name = @P1`, nome))[0]
    .n > 0

async function main() {
  const org = await prisma.organization.findFirst({ select: { id: true } })
  if (!org) throw new Error('Sem organização: rode o seed antes.')

  console.log('L-06 — trilha imutável')
  for (const [tabela, coluna] of [
    ['contract_audit_logs', 'contractId'],
    ['partner_audit_logs', 'partnerId'],
    ['process_audit_logs', 'processId'],
  ]) {
    for (const op of ['UPDATE', 'DELETE']) {
      const msg = await recusado(async (tx) => {
        const id = randomUUID()
        await tx.$executeRawUnsafe(
          `INSERT INTO ${tabela} (id, ${coluna}, [user], event, changes, createdAt) VALUES (@P1, 'x', 'roteiro', 'TESTE', '[]', SYSUTCDATETIME())`,
          id,
        )
        if (op === 'UPDATE')
          await tx.$executeRawUnsafe(`UPDATE ${tabela} SET event = 'MUDOU' WHERE id = @P1`, id)
        else await tx.$executeRawUnsafe(`DELETE FROM ${tabela} WHERE id = @P1`, id)
      })
      check(
        !!msg && /não pode ser alterada nem apagada/.test(msg),
        `${op} em ${tabela} recusado pelo trigger`,
        msg ?? '(aceitou)',
      )
    }
  }
  {
    const msg = await recusado(async (tx) => {
      const id = randomUUID()
      await tx.$executeRawUnsafe(
        `INSERT INTO login_events (id, email, success, createdAt) VALUES (@P1, 'roteiro@x', 0, SYSUTCDATETIME())`,
        id,
      )
      await tx.$executeRawUnsafe(`DELETE FROM login_events WHERE id = @P1`, id)
    })
    check(
      !!msg && /não pode ser alterada/.test(msg),
      'DELETE em login_events recusado pelo trigger',
      msg ?? '(aceitou)',
    )
  }

  console.log('E-10 — leitura sem espera')
  const [rcsi] = await prisma.$queryRawUnsafe(
    `SELECT CAST(is_read_committed_snapshot_on AS INT) AS ligado FROM sys.databases WHERE name = DB_NAME()`,
  )
  check(rcsi.ligado === 1, 'READ_COMMITTED_SNAPSHOT ligado')

  if (await tabelaExiste('importacao_registros')) {
    console.log('L-09 — registro da importação imutável')
    const msg = await recusado(async (tx) => {
      const lote = randomUUID(),
        reg = randomUUID()
      await tx.$executeRawUnsafe(
        `INSERT INTO importacao_lotes (id, organizationId, tipo, modo, arquivoNome, arquivoSha256, conteudoSha256, autor, iniciadoEm)
         VALUES (@P1, @P2, 'contratos', 'CRIAR', 'x.xlsx', REPLICATE('a', 64), REPLICATE('b', 64), 'roteiro', SYSUTCDATETIME())`,
        lote,
        org.id,
      )
      await tx.$executeRawUnsafe(
        `INSERT INTO importacao_registros (id, loteId, linha, entidadeTipo, entidadeId, acao, depois, versaoDepois, createdAt)
         VALUES (@P1, @P2, 2, 'CONTRATO', 'x', 'CRIAR', '{}', SYSUTCDATETIME(), SYSUTCDATETIME())`,
        reg,
        lote,
      )
      await tx.$executeRawUnsafe(
        `UPDATE importacao_registros SET entidadeId = 'y' WHERE id = @P1`,
        reg,
      )
    })
    check(
      !!msg && /não pode ser alterad/.test(msg),
      'UPDATE em importacao_registros recusado',
      msg ?? '(aceitou)',
    )
    const msg2 = await recusado(async (tx) => {
      const lote = randomUUID()
      await tx.$executeRawUnsafe(
        `INSERT INTO importacao_lotes (id, organizationId, tipo, modo, arquivoNome, arquivoSha256, conteudoSha256, autor, iniciadoEm)
         VALUES (@P1, @P2, 'contratos', 'CRIAR', 'x.xlsx', REPLICATE('a', 64), REPLICATE('b', 64), 'roteiro', SYSUTCDATETIME())`,
        lote,
        org.id,
      )
      await tx.$executeRawUnsafe(`DELETE FROM importacao_lotes WHERE id = @P1`, lote)
    })
    check(
      !!msg2 && /não pode ser/.test(msg2),
      'DELETE em importacao_lotes recusado',
      msg2 ?? '(aceitou)',
    )
  }

  const temIntegridade =
    (
      await prisma.$queryRawUnsafe(
        `SELECT COUNT(*) AS n FROM sys.indexes WHERE name = 'ux_contracts_org_numero'`,
      )
    )[0].n > 0
  if (temIntegridade) {
    console.log('B-02/B-03 — integridade no banco')
    const novoContrato = (tx, campos) =>
      tx.$executeRawUnsafe(
        `INSERT INTO contracts (id, organizationId, numero, titulo, tipo, situacao, updatedAt) VALUES (@P1, @P2, @P3, 'roteiro', 't', @P4, SYSUTCDATETIME())`,
        randomUUID(),
        campos.org ?? org.id,
        campos.numero ?? `ROTEIRO-${randomUUID()}`,
        campos.situacao ?? 'EM_CADASTRO',
      )
    let msg = await recusado((tx) => novoContrato(tx, { org: 'org-que-nao-existe' }))
    check(
      !!msg && /FOREIGN KEY|foreign key/i.test(msg),
      'contrato de organização inexistente recusado (FK)',
      msg ?? '(aceitou)',
    )
    msg = await recusado((tx) => novoContrato(tx, { situacao: 'INVENTADA' }))
    check(
      !!msg && /CHECK/i.test(msg),
      'situação fora do domínio recusada (CHECK)',
      msg ?? '(aceitou)',
    )
    msg = await recusado(async (tx) => {
      await novoContrato(tx, { numero: 'ROTEIRO-REPETIDO' })
      await novoContrato(tx, { numero: 'ROTEIRO-REPETIDO' })
    })
    check(
      !!msg && /ux_contracts_org_numero|duplicate|duplicad/i.test(msg),
      'número de contrato repetido na organização recusado',
      msg ?? '(aceitou)',
    )
    msg = await recusado(async (tx) => {
      await novoContrato(tx, { numero: '' })
      await novoContrato(tx, { numero: '' })
    })
    check(msg === null, 'número vazio não conta como repetido (índice filtrado)', msg ?? '')
    const novoParceiro = (tx, doc) =>
      tx.$executeRawUnsafe(
        `INSERT INTO partners (id, organizationId, categoria, status, documento, razaoSocial, updatedAt) VALUES (@P1, @P2, 'PJ_BR', 'ATIVO', @P3, 'roteiro', SYSUTCDATETIME())`,
        randomUUID(),
        org.id,
        doc,
      )
    msg = await recusado(async (tx) => {
      await novoParceiro(tx, '00000000000191')
      await novoParceiro(tx, '00000000000191')
    })
    check(
      !!msg && /ux_partners_org_documento|duplicate|duplicad/i.test(msg),
      'documento de parceiro repetido na organização recusado',
      msg ?? '(aceitou)',
    )
    msg = await recusado(async (tx) => {
      await novoParceiro(tx, null)
      await novoParceiro(tx, null)
    })
    check(msg === null, 'parceiro sem documento não conta como repetido', msg ?? '')
  }

  console.log(`\n${pass} ok, ${fail} falha(s)`)
  if (fail) process.exitCode = 1
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
