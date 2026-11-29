/* Rollback com a falha PROVOCADA no meio da gravação (T-04).
 *
 * Os outros smokes testam recusas (validação que barra antes de gravar). Este testa o
 * caso pior: o banco falha DEPOIS de parte da operação já ter sido gravada. Para isso
 * instala, só durante o teste, um gatilho no SQL Server que lança erro num INSERT
 * específico, e confere que nada ficou pela metade:
 *
 *  1. Importação de parceiros: a trilha do parceiro marcado ROLLBACK-FALHA falha.
 *     Esperado: esse parceiro NÃO fica gravado sem trilha, e todo parceiro que ficou
 *     gravado tem a sua linha de trilha.
 *  2. Ativação de workflow: a trilha "ATIVADO" (process_audit_logs) falha.
 *     Esperado: a ativação responde erro e o workflow continua em rascunho, com a
 *     mesma versão e sem grafo compilado — não pode ficar ATIVO sem registro de quem
 *     ativou. Depois, sem o gatilho, a mesma ativação passa: prova de que a falha foi
 *     a provocada, não uma validação.
 *
 * Em 29/11/2026 as duas gravações NÃO são transacionais (import.service grava parceiro
 * e trilha em comandos separados; processes.service#activate faz update e depois
 * retrato e trilha num try/catch que engole o erro), então este roteiro FALHA até a
 * etapa de transações e trilha imutável (E4) entrar. É o teste que reproduz o defeito.
 *
 * Só roda em banco de teste (nome nxt_ad_*, nxt_ci* ou *_teste): mexe no esquema.
 * Uso: SMOKE_API=http://localhost:3001 SMOKE_PASS=... node tools/smoke/run-with-env.mjs tools/smoke/smoke-rollback.mjs
 */
import { PrismaClient } from '@prisma/client'
import { novoRegistro, apagarCriados } from './registro-de-criados.mjs'

const API = `${process.env.SMOKE_API ?? 'http://localhost:3001'}/api`
const PASS = process.env.SMOKE_PASS
const prisma = new PrismaClient()
const MARCA = `ROLLBACK-${Date.now().toString(36).toUpperCase()}`
const GATILHO_IMPORT = 'nxt_smoke_falha_trilha_parceiro'
const GATILHO_ATIVACAO = 'nxt_smoke_falha_trilha_ativacao'

let pass = 0,
  fail = 0
const check = (ok, label, extra = '') => {
  if (ok) {
    pass++
    console.log(`  OK    ${label}`)
  } else {
    fail++
    console.log(`  FALHA ${label} ${extra}`)
  }
}

function exigirBancoDeTeste() {
  const banco = /database=([^;]+)/i.exec(process.env.DATABASE_URL ?? '')?.[1] ?? ''
  if (!/^(nxt_ad_|nxt_ci)|_teste$/i.test(banco)) {
    throw new Error(
      `Banco "${banco || '?'}" não parece de teste. Este roteiro cria gatilhos no esquema; use nxt_ad_*, nxt_ci* ou *_teste.`,
    )
  }
}

/* CNPJ válido a partir de um número (o import confere o dígito verificador). */
function cnpjDe(n) {
  const base = String(n).padStart(8, '0').slice(-8) + '0001'
  const dv = (nums, pesos) => {
    const r = nums.reduce((a, x, k) => a + x * pesos[k], 0) % 11
    return r < 2 ? 0 : 11 - r
  }
  const d = base.split('').map(Number)
  const d1 = dv(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
  return base + d1 + dv([...d, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
}

let token
const A = async (rota, init = {}) => {
  const r = await fetch(`${API}${rota}`, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
  })
  const t = await r.text()
  let body = null
  try {
    body = t ? JSON.parse(t) : null
  } catch {
    body = t
  }
  return { ok: r.ok, status: r.status, body }
}

/* CREATE TRIGGER tem de ser o primeiro comando do lote, e o Prisma não manda o SQL
   cru sozinho — por isso vai dentro de um sp_executesql, que abre um lote próprio. */
const criarGatilho = (sql) =>
  prisma.$executeRawUnsafe(`EXEC sp_executesql N'${sql.trim().replace(/'/g, "''")}'`)

const removerGatilhos = async () => {
  await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS dbo.${GATILHO_IMPORT}`)
  await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS dbo.${GATILHO_ATIVACAO}`)
}

const registro = novoRegistro('smoke-rollback')
const criadosPelaApi = { workflow: null, papel: null }

async function importacao() {
  console.log('\n1) Importação interrompida na trilha do 3º parceiro')
  const semente = 30000000 + (Date.now() % 9_000_000)
  const linhas = [
    {
      categoria: 'PJ_BR',
      razaoSocial: `${MARCA} Bom 1`,
      documento: cnpjDe(semente),
      status: 'ATIVO',
    },
    {
      categoria: 'PJ_BR',
      razaoSocial: `${MARCA} Bom 2`,
      documento: cnpjDe(semente + 1),
      status: 'ATIVO',
    },
    {
      categoria: 'PJ_BR',
      razaoSocial: `ROLLBACK-FALHA ${MARCA}`,
      documento: cnpjDe(semente + 2),
      status: 'ATIVO',
    },
  ]
  const documentos = linhas.map((l) => l.documento)
  const jaExistem = await prisma.partner.count({ where: { documento: { in: documentos } } })
  if (jaExistem) throw new Error(`os CNPJs gerados já existem (${jaExistem}); rode de novo`)

  await removerGatilhos()
  await criarGatilho(`
CREATE TRIGGER dbo.${GATILHO_IMPORT} ON dbo.partner_audit_logs AFTER INSERT AS
    BEGIN
      IF EXISTS (SELECT 1 FROM inserted i JOIN dbo.partners p ON p.id = i.partnerId WHERE p.razaoSocial LIKE N'ROLLBACK-FALHA%')
        THROW 50001, N'falha provocada pelo smoke-rollback', 1;
    END`)
  try {
    const r = await A('/import/parceiros/aplicar', {
      method: 'POST',
      body: JSON.stringify({ linhas, modo: 'CRIAR' }),
    })
    console.log(
      `  (resposta ${r.status}: ${JSON.stringify(r.body?.aplicado ?? r.body?.message ?? '').slice(0, 120)})`,
    )
  } finally {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS dbo.${GATILHO_IMPORT}`)
  }

  const gravados = await prisma.partner.findMany({
    where: { documento: { in: documentos } },
    select: { id: true, razaoSocial: true },
  })
  registro.anotar(
    'partner',
    gravados.map((p) => p.id),
  )

  const trilhas = await prisma.partnerAuditLog.groupBy({
    by: ['partnerId'],
    where: { partnerId: { in: gravados.map((p) => p.id) } },
    _count: true,
  })
  const comTrilha = new Set(trilhas.map((t) => t.partnerId))
  const falho = gravados.find((p) => p.razaoSocial.startsWith('ROLLBACK-FALHA'))
  check(
    !falho,
    'o parceiro cuja trilha falhou NÃO ficou gravado',
    falho ? `(ficou: ${falho.id}, sem trilha)` : '',
  )
  const semTrilha = gravados.filter((p) => !comTrilha.has(p.id))
  check(
    semTrilha.length === 0,
    'todo parceiro gravado tem a sua trilha',
    `(${semTrilha.length} sem trilha)`,
  )
}

async function ativacao() {
  console.log('\n2) Ativação interrompida na trilha ATIVADO')
  const papel = await A('/workflow-roles', {
    method: 'POST',
    body: JSON.stringify({ name: `${MARCA} papel` }),
  })
  if (!papel.ok)
    throw new Error(`não consegui criar o papel: ${papel.status} ${JSON.stringify(papel.body)}`)
  criadosPelaApi.papel = papel.body.id

  const bpmn = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d1" targetNamespace="http://nxt">
  <bpmn:process id="P1" isExecutable="true">
    <bpmn:startEvent id="start" name="Início"><bpmn:outgoing>e1</bpmn:outgoing></bpmn:startEvent>
    <bpmn:userTask id="a1" name="Conferir"><bpmn:incoming>e1</bpmn:incoming><bpmn:outgoing>e2</bpmn:outgoing></bpmn:userTask>
    <bpmn:endEvent id="end" name="Fim"><bpmn:incoming>e2</bpmn:incoming></bpmn:endEvent>
    <bpmn:sequenceFlow id="e1" sourceRef="start" targetRef="a1" />
    <bpmn:sequenceFlow id="e2" sourceRef="a1" targetRef="end" />
  </bpmn:process>
</bpmn:definitions>`
  const formSchema = {
    steps: [
      {
        stepId: 'a1',
        stepName: 'Conferir',
        stepType: 'userTask',
        slaBusinessDays: 1,
        fields: [],
        executor: { papelId: papel.body.id, entityType: 'ORG', mode: 'FIXA' },
      },
    ],
  }
  const wf = await A('/processes', {
    method: 'POST',
    body: JSON.stringify({
      name: `${MARCA} workflow`,
      kind: 'CONTRATO',
      bpmnXml: bpmn,
      formSchema,
    }),
  })
  if (!wf.ok)
    throw new Error(`não consegui criar o workflow: ${wf.status} ${JSON.stringify(wf.body)}`)
  const id = wf.body.id
  criadosPelaApi.workflow = id
  if (!/^[a-z0-9]+$/i.test(id)) throw new Error(`id inesperado: ${id}`)

  const antes = await prisma.processDefinition.findUnique({
    where: { id },
    select: { status: true, version: true, compiledGraph: true },
  })
  const ativadosAntes = await prisma.processAuditLog.count({
    where: { processId: id, event: 'ATIVADO' },
  })

  await removerGatilhos()
  await criarGatilho(`
CREATE TRIGGER dbo.${GATILHO_ATIVACAO} ON dbo.process_audit_logs AFTER INSERT AS
    BEGIN
      IF EXISTS (SELECT 1 FROM inserted WHERE processId = '${id}' AND event = 'ATIVADO')
        THROW 50002, N'falha provocada pelo smoke-rollback', 1;
    END`)
  let resposta
  try {
    resposta = await A(`/processes/${id}/activate`, { method: 'PATCH' })
  } finally {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS dbo.${GATILHO_ATIVACAO}`)
  }
  check(!resposta.ok, 'a ativação interrompida responde erro', `(${resposta.status})`)

  const depois = await prisma.processDefinition.findUnique({
    where: { id },
    select: { status: true, version: true, compiledGraph: true },
  })
  check(
    depois.status === antes.status,
    `o workflow continua ${antes.status}`,
    `(ficou ${depois.status})`,
  )
  check(
    depois.version === antes.version,
    'a versão não andou',
    `(${antes.version} → ${depois.version})`,
  )
  check(depois.compiledGraph === antes.compiledGraph, 'o grafo compilado não foi gravado')
  const ativadosDepois = await prisma.processAuditLog.count({
    where: { processId: id, event: 'ATIVADO' },
  })
  check(ativadosDepois === ativadosAntes, 'nenhuma trilha "ATIVADO" ficou registrada')

  /* Controle: sem o gatilho, a MESMA ativação tem de passar. Se não passar, a falha
     acima foi uma validação e os OKs dela não provam nada. */
  if (depois.status !== 'ACTIVE') {
    const controle = await A(`/processes/${id}/activate`, { method: 'PATCH' })
    check(
      controle.ok,
      'sem o gatilho, a mesma ativação passa (a falha era a provocada)',
      `${controle.status} ${JSON.stringify(controle.body?.message ?? '')}`,
    )
  }
}

async function limpar() {
  await removerGatilhos().catch((e) => console.error('não removeu os gatilhos:', e.message))
  if (criadosPelaApi.workflow)
    await A(`/processes/${criadosPelaApi.workflow}`, { method: 'DELETE' })
  if (criadosPelaApi.papel) await A(`/workflow-roles/${criadosPelaApi.papel}`, { method: 'DELETE' })
  await apagarCriados(prisma, registro, ['partner'])
}

async function main() {
  exigirBancoDeTeste()
  if (!PASS) throw new Error('Defina SMOKE_PASS com a senha do admin do banco de teste.')
  const admin = await prisma.user.findFirst({
    where: { role: 'admin', status: 'ATIVO' },
    select: { id: true, email: true },
  })
  if (!admin) throw new Error('nenhum admin ativo no banco')
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: admin.email, password: PASS }),
  })
  if (!r.ok) throw new Error(`login: ${r.status} — confira SMOKE_PASS`)
  token = (await r.json()).accessToken

  try {
    await importacao()
    await ativacao()
  } finally {
    await limpar()
  }
  console.log(`\nResultado: ${pass} OK, ${fail} falha(s)`)
  process.exit(fail === 0 ? 0 : 1)
}

main()
  .catch(async (e) => {
    console.error(e instanceof Error ? e.message : e)
    await limpar().catch((erro) => console.error('A limpeza também falhou:', erro.message))
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
