/* Smoke da importação de planilha, direto na API (produção local).
 *
 * O que precisa ser verdade, em ordem de gravidade:
 *  1. CONFERIR não grava NADA — é a promessa da tela; se ela falhar, o usuário perde a
 *     única chance de ver o que vai entrar antes de entrar;
 *  2. reimportar o mesmo arquivo NÃO duplica (chave natural: documento / número);
 *  3. contrato só entra se o parceiro existir — contrato órfão é import inútil;
 *  4. linha com erro é pulada sem derrubar o lote inteiro;
 *  5. o vínculo contrato→parceiro é gravado de verdade;
 *  6. o endereço da planilha é exigido para ativar (como na tela) e gravado no formato
 *     da tela; CEP e UF escritos errado são recusados (PO, 29/11/2026).
 *
 * Cria e remove os próprios registros de teste, pelo id; se os CNPJs ou números
 * reservados já existirem, para antes de criar (T-05).
 *
 * Uso: node tools/smoke/run-with-env.mjs tools/smoke/smoke-import.mjs
 */
import { PrismaClient } from '@prisma/client'
import { novoRegistro, apagarCriados, exigirMarcaLivre } from './registro-de-criados.mjs'

const API = `${process.env.SMOKE_API ?? 'http://localhost:3001'}/api`
import { senhaDoSmoke } from './ambiente.mjs'
const PASS = senhaDoSmoke()
/* o lote exige nome e SHA-256 do arquivo (L-09); o smoke não tem arquivo de verdade */
const ARQUIVO = { nome: 'smoke-import.xlsx', sha256: '0'.repeat(64) }
const prisma = new PrismaClient()

/* CNPJs válidos (dígito verificador confere) reservados para o teste. */
const DOC_A = '11222333000181'
const DOC_B = '11444777000161'
/* linhas que precisam ser RECUSADAS; reservados mesmo assim, para a limpeza achar se entrarem */
const DOC_CEP_ERRADO = '11444777000242'
const DOC_SEM_ENDERECO = '11444777000323'
const DOCS = [DOC_A, DOC_B, DOC_CEP_ERRADO, DOC_SEM_ENDERECO]
/* as chaves de um endereço gravado pela tela (PEnd, partner-fields.tsx) */
const CHAVES_DO_ENDERECO = [
  'address1',
  'address2',
  'bairro',
  'cep',
  'cidade',
  'complemento',
  'estado',
  'id',
  'logradouro',
  'numero',
  'pais_endereco',
]
const ENDERECO = {
  cep: '01310100',
  logradouro: 'Av. Paulista',
  numero: '1000',
  complemento: 'Sala 12',
  bairro: 'Bela Vista',
  cidade: 'São Paulo',
  estado: 'sp',
}
const NUM_CONTRATO = 'SMOKE-IMP-001'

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

const login = async () => {
  const admin = await prisma.user.findFirst({
    where: { role: 'admin', status: 'ATIVO' },
    select: { email: true },
  })
  if (!admin) throw new Error('nenhum admin ativo no banco')
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: admin.email, password: PASS }),
  })
  if (!r.ok)
    throw new Error(
      `login ${admin.email}: ${r.status} — ajuste SMOKE_PASS se a senha do admin mudou`,
    )
  return (await r.json()).accessToken
}

const chamar = async (token, rota, corpo) => {
  const r = await fetch(`${API}${rota}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(corpo),
  })
  return { status: r.status, body: await r.json().catch(() => null) }
}

/* T-05: apaga pelo id do que ESTE roteiro criou. Antes apagava por CNPJ fixo — numa
   base em que esses CNPJs fossem de um parceiro real, levava o cadastro junto. */
const NUMEROS = [NUM_CONTRATO, 'SMOKE-IMP-ORFAO']
const registro = novoRegistro('smoke-import')
/* com a marca conferida livre no início, tudo com esses CNPJs/números é nosso */
const anotar = async () => {
  registro.anotar(
    'partner',
    (
      await prisma.partner.findMany({
        where: { documento: { in: DOCS } },
        select: { id: true },
      })
    ).map((p) => p.id),
  )
  registro.anotar(
    'contract',
    (
      await prisma.contract.findMany({ where: { numero: { in: NUMEROS } }, select: { id: true } })
    ).map((c) => c.id),
  )
}
let marcaConferida = false
const limpar = async () => {
  if (!marcaConferida) return
  await anotar()
  await apagarCriados(prisma, registro, ['contract', 'partner'])
}

async function main() {
  const token = await login()
  exigirMarcaLivre({
    [`parceiro(s) com os CNPJs reservados ao roteiro (${DOCS.join(', ')})`]:
      await prisma.partner.count({ where: { documento: { in: DOCS } } }),
    [`contrato(s) com os números ${NUMEROS.join(', ')}`]: await prisma.contract.count({
      where: { numero: { in: NUMEROS } },
    }),
  })
  marcaConferida = true

  const parceiros = [
    {
      categoria: 'PJ_BR',
      razaoSocial: 'Smoke Import A LTDA',
      documento: '11.222.333/0001-81',
      status: 'ATIVO',
      email: 'a@smoke-import.local',
      ...ENDERECO,
    },
    {
      categoria: 'PJ_BR',
      razaoSocial: 'Smoke Import B LTDA',
      documento: '11.444.777/0001-61',
      status: 'ativa',
      ...ENDERECO,
      cep: '20040-002',
      estado: 'RJ',
      cidade: 'Rio de Janeiro',
    },
    { categoria: 'PJ_BR', razaoSocial: 'Documento errado', documento: '11.222.333/0001-99' }, // DV inválido
    {
      categoria: 'PJ_BR',
      razaoSocial: 'CEP errado',
      documento: DOC_CEP_ERRADO,
      status: 'ATIVO',
      ...ENDERECO,
      cep: '1310-10',
    },
    {
      categoria: 'PJ_BR',
      razaoSocial: 'Ativo sem endereço',
      documento: DOC_SEM_ENDERECO,
      status: 'ATIVO',
    },
    { categoria: '', razaoSocial: '', documento: '' }, // linha vazia — ignorada
  ]

  console.log('\n1) Conferir NÃO grava nada')
  const conf = await chamar(token, '/import/parceiros/conferir', {
    linhas: parceiros,
    modo: 'CRIAR',
    arquivo: ARQUIVO,
  })
  check(conf.status === 200 || conf.status === 201, 'conferência responde', String(conf.status))
  check(conf.body?.total === 5, 'linha em branco descartada (5 de 6)', `total=${conf.body?.total}`)
  check(
    conf.body?.criar === 2 && conf.body?.erro === 3,
    '2 a criar, 3 com erro',
    JSON.stringify({ criar: conf.body?.criar, erro: conf.body?.erro }),
  )
  const gravouNaConferencia = await prisma.partner.count({
    where: { documento: { in: DOCS } },
  })
  check(
    gravouNaConferencia === 0,
    'NADA foi gravado ao conferir',
    `encontrados=${gravouNaConferencia}`,
  )

  const erros = conf.body?.linhas?.filter((l) => l.acao === 'ERRO') ?? []
  const motivo = (re) => erros.find((l) => re.test(l.problemas?.[0]?.mensagem ?? ''))
  check(!!motivo(/dígito verificador/i), 'o erro explica o motivo', JSON.stringify(erros))
  check(
    !!motivo(/CEP "1310-10" é inválido: use 8 dígitos/),
    'CEP inválido recusado, dizendo o formato',
    JSON.stringify(erros.map((l) => l.problemas)),
  )
  check(
    !!motivo(/^Para ativar, preencha: “CEP”, “Estado”, “Logradouro”/),
    'parceiro ATIVO sem endereço recusado, como na tela',
    JSON.stringify(erros.map((l) => l.problemas)),
  )

  console.log('\n2) Importar de verdade')
  const ap = await chamar(token, '/import/parceiros/aplicar', {
    linhas: parceiros,
    modo: 'CRIAR',
    arquivo: ARQUIVO,
  })
  check(ap.body?.aplicado?.criados === 2, '2 parceiros criados', JSON.stringify(ap.body?.aplicado))
  const criados = await prisma.partner.findMany({
    where: { documento: { in: DOCS } },
    select: { documento: true, status: true, contatos: true, enderecos: true },
  })
  check(criados.length === 2, 'só os 2 bons estão no banco', `total=${criados.length}`)
  check(
    criados.every((p) => p.status === 'ATIVO'),
    'situação "ativa" normalizada para ATIVO',
  )
  const comContato = criados.find((p) => p.documento === DOC_A)
  check(
    String(comContato?.contatos ?? '').includes('a@smoke-import.local'),
    'e-mail virou contato do parceiro',
  )
  const enderecosA = JSON.parse(String(comContato?.enderecos ?? '[]'))
  check(
    enderecosA.length === 1 &&
      JSON.stringify(Object.keys(enderecosA[0]).sort()) === JSON.stringify(CHAVES_DO_ENDERECO),
    'endereço gravado com as chaves da tela',
    JSON.stringify(enderecosA),
  )
  check(
    /^e_\d+_\d+$/.test(enderecosA[0]?.id ?? '') &&
      enderecosA[0]?.cep === '01310-100' &&
      enderecosA[0]?.estado === 'SP' &&
      enderecosA[0]?.logradouro === 'Av. Paulista',
    'CEP com máscara, UF em maiúscula e id no formato da tela',
    JSON.stringify(enderecosA[0]),
  )

  console.log('\n3) Reimportar o MESMO arquivo não duplica')
  const denovo = await chamar(token, '/import/parceiros/aplicar', {
    linhas: parceiros,
    modo: 'CRIAR',
    arquivo: ARQUIVO,
  })
  check(
    denovo.body?.aplicado?.criados === 0,
    'nada criado na segunda vez',
    JSON.stringify(denovo.body?.aplicado),
  )
  check(
    denovo.body?.ignorar === 2,
    'as duas linhas foram reconhecidas como já existentes',
    `ignorar=${denovo.body?.ignorar}`,
  )
  const total = await prisma.partner.count({ where: { documento: { in: DOCS } } })
  check(total === 2, 'continuam 2 no banco (não duplicou)', `total=${total}`)

  console.log('\n4) Contrato exige parceiro existente')
  const contratos = [
    {
      numero: NUM_CONTRATO,
      titulo: 'Contrato do smoke',
      tipo: 'Prestação de serviços',
      documentoParceiro: '11.222.333/0001-81',
      situacao: 'Vigente',
      inicioVigencia: '01/01/2024',
      terminoVigencia: '31/12/2026',
      valorTotal: 'R$ 120.000,00',
    },
    {
      numero: 'SMOKE-IMP-ORFAO',
      titulo: 'Sem parceiro',
      tipo: 'Prestação de serviços',
      documentoParceiro: '99.999.999/0001-99',
      situacao: 'VIGENTE',
      valorTotal: '1000',
    },
  ]
  const confC = await chamar(token, '/import/contratos/conferir', {
    linhas: contratos,
    modo: 'CRIAR',
    arquivo: ARQUIVO,
  })
  check(
    confC.body?.criar === 1 && confC.body?.erro === 1,
    '1 a criar, 1 órfão barrado',
    JSON.stringify({ criar: confC.body?.criar, erro: confC.body?.erro }),
  )
  const orfao = confC.body?.linhas?.find((l) => l.acao === 'ERRO')
  check(
    /Importe os parceiros primeiro/i.test(orfao?.problemas?.[0]?.mensagem ?? ''),
    'o erro diz o que fazer',
    orfao?.problemas?.[0]?.mensagem,
  )

  console.log('\n5) Linha com erro não derruba o lote')
  const apC = await chamar(token, '/import/contratos/aplicar', {
    linhas: contratos,
    modo: 'CRIAR',
    arquivo: ARQUIVO,
  })
  check(
    apC.body?.aplicado?.criados === 1,
    'o contrato bom entrou mesmo com o outro em erro',
    JSON.stringify(apC.body?.aplicado),
  )

  const contrato = await prisma.contract.findFirst({ where: { numero: NUM_CONTRATO } })
  check(!!contrato, 'contrato no banco')
  check(
    String(contrato?.valorTotal) === '120000',
    'valor "R$ 120.000,00" virou 120000 (Decimal)',
    String(contrato?.valorTotal),
  )
  check(
    contrato?.terminoVigencia === '2026-12-31',
    'data dd/mm/aaaa virou ISO',
    String(contrato?.terminoVigencia),
  )
  check(contrato?.situacao === 'VIGENTE', '"Vigente" normalizado', String(contrato?.situacao))

  const partes =
    typeof contrato?.partes === 'string' ? JSON.parse(contrato.partes) : contrato?.partes
  const parceiroA = await prisma.partner.findFirst({
    where: { documento: DOC_A },
    select: { id: true },
  })
  check(
    partes?.[0]?.ref_id === parceiroA?.id,
    'o vínculo com o parceiro foi gravado',
    JSON.stringify(partes?.[0]),
  )

  console.log('\n6) Modo "atualizar" sobrescreve em vez de ignorar')
  const alterado = [{ ...contratos[0], titulo: 'Título alterado pelo import' }]
  const upd = await chamar(token, '/import/contratos/aplicar', {
    linhas: alterado,
    modo: 'CRIAR_E_ATUALIZAR',
    arquivo: ARQUIVO,
  })
  check(upd.body?.aplicado?.atualizados === 1, '1 atualizado', JSON.stringify(upd.body?.aplicado))
  const depois = await prisma.contract.findFirst({
    where: { numero: NUM_CONTRATO },
    select: { titulo: true },
  })
  check(depois?.titulo === 'Título alterado pelo import', 'o título mudou no banco', depois?.titulo)

  console.log('\n7) Reimportar com endereço novo troca o principal; sem endereço, mantém')
  const idAntes = enderecosA[0]?.id
  const novoEndereco = [
    { ...parceiros[0], cep: '30130-010', cidade: 'Belo Horizonte', estado: 'MG', numero: '5' },
  ]
  const updP = await chamar(token, '/import/parceiros/aplicar', {
    linhas: novoEndereco,
    modo: 'CRIAR_E_ATUALIZAR',
    arquivo: ARQUIVO,
  })
  check(updP.body?.aplicado?.atualizados === 1, '1 parceiro atualizado', JSON.stringify(updP.body))
  const lerA = async () =>
    JSON.parse(
      String(
        (
          await prisma.partner.findFirst({
            where: { documento: DOC_A },
            select: { enderecos: true },
          })
        )?.enderecos ?? '[]',
      ),
    )
  const trocado = await lerA()
  check(
    trocado.length === 1 && trocado[0].id === idAntes && trocado[0].cidade === 'Belo Horizonte',
    'o principal foi substituído, com o mesmo id',
    JSON.stringify(trocado),
  )
  const reg = await prisma.importacaoRegistro.findFirst({
    where: { loteId: updP.body?.loteId },
    select: { antes: true, depois: true },
  })
  check(
    String(reg?.antes ?? '').includes('São Paulo') &&
      String(reg?.depois ?? '').includes('Belo Horizonte'),
    'o antes/depois do lote mostra a troca do endereço',
  )
  const semEndereco = Object.fromEntries(
    Object.entries(parceiros[0]).filter(([k]) => !(k in ENDERECO)),
  )
  const semEnd = await chamar(token, '/import/parceiros/aplicar', {
    linhas: [{ ...semEndereco, nomeFantasia: 'Smoke A' }],
    modo: 'CRIAR_E_ATUALIZAR',
    arquivo: ARQUIVO,
  })
  check(
    semEnd.body?.aplicado?.atualizados === 1,
    'ATIVO sem endereço na planilha, mas com endereço gravado, atualiza',
    JSON.stringify(semEnd.body),
  )
  check(
    JSON.stringify(await lerA()) === JSON.stringify(trocado),
    'sem endereço na planilha, o gravado fica',
  )

  await limpar()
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
