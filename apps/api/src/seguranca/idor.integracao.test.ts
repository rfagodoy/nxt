/* Suíte de IDOR entre organizações (S-25b).
 *
 * Duas organizações (A e B), um administrador em cada. Com a sessão do admin de A, pede,
 * altera e apaga registros de B pelo id — o ataque mais simples que existe — e confere
 * que (1) a resposta não é sucesso nem traz dado de B e (2) o registro de B no banco
 * ficou exatamente como estava. O usuário é ADMIN de propósito: assim a recusa só pode
 * vir da conferência de organização, não do papel.
 *
 * Roda contra a API de pé e o banco dela (não sobe o Nest aqui: o vitest compila com
 * esbuild, que não emite os metadados de injeção que o Nest usa). Sem as variáveis,
 * a suíte é pulada:
 *
 *   NXT_TESTE_API=http://127.0.0.1:3001/api  DATABASE_URL=<o mesmo banco da API>
 *   npx vitest run src/seguranca/idor.integracao.test.ts
 *
 * Cria e remove tudo o que usa (marca "IDOR-TESTE"). Nunca aponte para base de cliente. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'crypto'
import { PrismaClient } from '@nxt/database'
import { hashPassword } from '../auth/password'

const API = process.env.NXT_TESTE_API ?? ''
const ATIVA = !!API && !!process.env.DATABASE_URL
const MARCA = 'IDOR-TESTE'
const SENHA = 'Idor-teste-forte-2026'
const sufixo = randomUUID().slice(0, 8)

const ORG_A = `org_idor_a_${sufixo}`
const ORG_B = `org_idor_b_${sufixo}`
const EMAIL_A = `idor-a-${sufixo}@nxt-idor.com.br`
const EMAIL_B = `idor-b-${sufixo}@nxt-idor.com.br`

/* eslint-disable @typescript-eslint/no-explicit-any */
let prisma: PrismaClient
let tokenA = ''
const b: Record<string, string> = {} // ids dos registros de B
const a: Record<string, string> = {} // ids dos registros de A (controle positivo)

async function chamar(metodo: string, caminho: string, corpo?: unknown) {
  const r = await fetch(`${API}${caminho}`, {
    method: metodo,
    headers: {
      authorization: `Bearer ${tokenA}`,
      ...(corpo ? { 'content-type': 'application/json' } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  })
  const texto = await r.text()
  return { status: r.status, texto }
}

/** O pedido sobre o registro de B foi recusado e não devolveu nada de B. */
function recusado(resposta: { status: number; texto: string }, rotulo: string) {
  expect(
    resposta.status,
    `${rotulo}: respondeu ${resposta.status} ${resposta.texto.slice(0, 200)}`,
  ).toBeGreaterThanOrEqual(400)
  expect(resposta.texto, `${rotulo}: vazou dado de B`).not.toContain(`${MARCA}-B`)
}

async function fotoDeB() {
  return {
    parceiro: await prisma.partner.findUnique({ where: { id: b.parceiro } }),
    contrato: await prisma.contract.findUnique({ where: { id: b.contrato } }),
    empresa: await prisma.groupCompany.findUnique({ where: { id: b.empresa } }),
    unidade: await prisma.orgUnit.findUnique({ where: { id: b.unidade } }),
    papel: await prisma.workflowRole.findUnique({ where: { id: b.papel } }),
    usuario: await prisma.user.findUnique({ where: { id: b.usuario } }),
    leituras: await prisma.notificationRead.count({ where: { notificationId: b.aviso } }),
  }
}

describe.skipIf(!ATIVA)('IDOR entre organizações (S-25b)', () => {
  let antes: Awaited<ReturnType<typeof fotoDeB>>

  beforeAll(async () => {
    prisma = new PrismaClient()
    const hash = await hashPassword(SENHA)
    for (const [org, email, lado, ids] of [
      [ORG_A, EMAIL_A, 'A', a],
      [ORG_B, EMAIL_B, 'B', b],
    ] as const) {
      await prisma.organization.create({
        data: { id: org, externalId: org, name: `${MARCA}-${lado}`, slug: org },
      })
      const u = await prisma.user.create({
        data: {
          organizationId: org,
          email,
          name: `${MARCA}-${lado} admin`,
          role: 'admin',
          passwordHash: hash,
          mustChangePassword: false,
        },
      })
      ids.usuario = u.id
      ids.parceiro = (
        await prisma.partner.create({
          data: {
            organizationId: org,
            categoria: 'PJ_BR',
            razaoSocial: `${MARCA}-${lado} parceiro`,
          },
        })
      ).id
      ids.contrato = (
        await prisma.contract.create({
          data: {
            organizationId: org,
            numero: `${MARCA}-${lado}-1`,
            titulo: `${MARCA}-${lado} contrato`,
            tipo: 'SERVICO',
          },
        })
      ).id
      ids.empresa = (
        await prisma.groupCompany.create({
          data: { organizationId: org, razaoSocial: `${MARCA}-${lado} empresa` },
        })
      ).id
      ids.unidade = (
        await prisma.orgUnit.create({
          data: {
            organizationId: org,
            groupCompanyId: ids.empresa,
            nome: `${MARCA}-${lado} unidade`,
          },
        })
      ).id
      ids.papel = (
        await prisma.workflowRole.create({
          data: { organizationId: org, name: `${MARCA}-${lado} papel` },
        })
      ).id
      ids.aviso = (
        await prisma.notification.create({
          data: {
            organizationId: org,
            tipo: 'VIGENCIA',
            titulo: `${MARCA}-${lado} aviso`,
            mensagem: `${MARCA}-${lado}`,
            dedupKey: `${MARCA}-${sufixo}`,
          },
        })
      ).id
    }
    const r = await fetch(`${API}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: EMAIL_A, password: SENHA }),
    })
    expect(r.status, 'login do admin de A').toBe(200)
    tokenA = ((await r.json()) as any).accessToken
    antes = await fotoDeB()
  }, 60_000)

  afterAll(async () => {
    if (!prisma) return
    const orgs = { organizationId: { in: [ORG_A, ORG_B] } }
    const passos: Array<() => Promise<unknown>> = [
      () => prisma.notification.deleteMany({ where: orgs }),
      () => prisma.workflowRole.deleteMany({ where: orgs }),
      () => prisma.orgUnit.deleteMany({ where: orgs }),
      () => prisma.groupCompany.deleteMany({ where: orgs }),
      () => prisma.contract.deleteMany({ where: orgs }),
      () => prisma.partner.deleteMany({ where: orgs }),
      /* user_audit_logs e login_events ficam: são imutáveis por gatilho (L-06). */
      () => prisma.organization.deleteMany({ where: { id: { in: [ORG_A, ORG_B] } } }),
    ]
    for (const passo of passos) await passo().catch((e) => console.warn('limpeza IDOR:', String(e)))
    await prisma.$disconnect()
  })

  it('controle: o admin de A lê os próprios registros (os pedidos estão bem montados)', async () => {
    for (const caminho of [
      `/partners/${a.parceiro}`,
      `/contracts/${a.contrato}`,
      `/group-companies/${a.empresa}`,
      `/org-units/${a.unidade}`,
    ]) {
      const r = await chamar('GET', caminho)
      expect(r.status, caminho).toBe(200)
      expect(r.texto).toContain(`${MARCA}-A`)
    }
  })

  it('ler registro de B pelo id → recusado, sem dado de B', async () => {
    for (const caminho of [
      `/partners/${b.parceiro}`,
      `/partners/${b.parceiro}/audit`,
      `/contracts/${b.contrato}`,
      `/contracts/${b.contrato}/audit`,
      `/group-companies/${b.empresa}`,
      `/org-units/${b.unidade}`,
      `/org-units/${b.unidade}/move-targets`,
    ]) {
      const r = await chamar('GET', caminho)
      // auditoria de id inexistente pode responder lista vazia: o que não pode é trazer B
      if (caminho.endsWith('/audit') && r.status === 200)
        expect(r.texto, caminho).not.toContain(`${MARCA}-B`)
      else recusado(r, `GET ${caminho}`)
    }
  })

  it('listas de A não trazem nada de B', async () => {
    for (const caminho of [
      '/partners',
      '/contracts',
      '/group-companies',
      '/org-units',
      '/workflow-roles',
      '/users',
      '/users/selectable',
      '/notifications',
    ]) {
      const r = await chamar('GET', caminho)
      expect(r.status, caminho).toBe(200)
      expect(r.texto, caminho).not.toContain(`${MARCA}-B`)
    }
  })

  it('alterar registro de B pelo id → recusado', async () => {
    const tentativas: Array<[string, string, unknown]> = [
      ['PATCH', `/partners/${b.parceiro}`, { razaoSocial: 'invadido' }],
      ['PATCH', `/contracts/${b.contrato}`, { titulo: 'invadido' }],
      ['PATCH', `/group-companies/${b.empresa}`, { razaoSocial: 'invadido' }],
      ['PATCH', `/org-units/${b.unidade}`, { nome: 'invadido' }],
      ['PATCH', `/workflow-roles/${b.papel}`, { name: 'invadido' }],
      ['PATCH', `/users/${b.usuario}`, { name: 'invadido', role: 'user' }],
      ['PATCH', `/users/${b.usuario}/password`, { password: 'Invadido-forte-2026' }],
    ]
    for (const [metodo, caminho, corpo] of tentativas)
      recusado(await chamar(metodo, caminho, corpo), `${metodo} ${caminho}`)
  })

  it('marcar aviso de B como lido não grava nada', async () => {
    const r = await chamar('POST', `/notifications/${b.aviso}/read`)
    expect(r.texto).not.toContain(`${MARCA}-B`)
    expect(await prisma.notificationRead.count({ where: { notificationId: b.aviso } })).toBe(0)
  })

  it('apagar registro de B pelo id → recusado', async () => {
    for (const caminho of [
      `/partners/${b.parceiro}`,
      `/contracts/${b.contrato}`,
      `/org-units/${b.unidade}`,
      `/group-companies/${b.empresa}`,
      `/workflow-roles/${b.papel}`,
    ]) {
      recusado(await chamar('DELETE', caminho), `DELETE ${caminho}`)
    }
    /* contrato e parceiro não se excluem mais: arquivam (L-04) */
    for (const caminho of [
      `/partners/${b.parceiro}/arquivar`,
      `/contracts/${b.contrato}/arquivar`,
    ]) {
      recusado(await chamar('POST', caminho, {}), `POST ${caminho}`)
    }
  })

  it('o banco de B ficou exatamente como estava', async () => {
    expect(await fotoDeB()).toEqual(antes)
  })
})
