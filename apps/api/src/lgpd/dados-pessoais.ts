/**
 * Dados pessoais de parceiros: o que é, como esconder e como impedir que vaze por filtro,
 * ordenação, histórico ou gravação (LGPD, P-03 e P-09 — Etapa 6 da aderência).
 *
 * Por que é puro e mora aqui: a mesma regra vale para a leitura, a lista (e a exportação
 * Excel, que é a lista com página grande), o histórico e a gravação. Se cada saída
 * decidisse sozinha, uma delas esqueceria um campo — e o padrão é justamente "todas as
 * saídas". O inventário que explica cada campo está em docs/lgpd/inventario.md.
 *
 * Quem NÃO tem a permissão recebe "(oculto)" no lugar do valor; campo vazio continua vazio.
 * CNPJ de empresa (categoria PJ_*) não é dado pessoal e fica visível.
 */

export const OCULTO = '(oculto)'

/** PF_BR / PF_EST. A categoria do parceiro é a única fonte da distinção PF × PJ. */
export function ehPessoaFisica(categoria: unknown): boolean {
  return typeof categoria === 'string' && categoria.startsWith('PF')
}

/** Campos escalares que são pessoais em qualquer categoria. */
const ESCALARES_PESSOAIS = ['rg', 'orgaoExpedidor', 'dataNascimento'] as const
/** Listas cujos itens são de pessoas (contato, sócio) ou pessoais por decisão do PO (endereço, banco). */
const LISTAS_PESSOAIS = ['contatos', 'enderecos', 'bancos', 'socios'] as const

const ocultarValor = (v: unknown) => (v == null || v === '' ? v : OCULTO)

function ocultarLista(lista: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(lista)) return []
  return lista.map((item) => {
    if (!item || typeof item !== 'object') return {}
    const saida: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(item as Record<string, unknown>))
      saida[k] = k === 'id' ? v : ocultarValor(v)
    return saida
  })
}

type ComListas = { contatos?: unknown; enderecos?: unknown; bancos?: unknown; socios?: unknown }

/** Cópia do parceiro (registro do Prisma ou linha da lista, antes do `toRow`) com os dados
 *  pessoais ocultos. `dadosPessoaisOcultos: true` avisa a tela para não validar nem gravar
 *  os "(oculto)". */
export function mascararParceiro<T extends Record<string, unknown> & ComListas>(
  p: T,
): Omit<T, keyof ComListas> & { [K in keyof ComListas]-?: Array<Record<string, unknown>> } & {
  dadosPessoaisOcultos: true
} {
  const saida: Record<string, unknown> = { ...p }
  if (ehPessoaFisica(p.categoria) && 'documento' in p) saida.documento = ocultarValor(p.documento)
  for (const k of ESCALARES_PESSOAIS) if (k in p) saida[k] = ocultarValor(p[k])
  for (const k of LISTAS_PESSOAIS) saida[k] = ocultarLista(p[k])
  saida.dadosPessoaisOcultos = true
  return saida as never
}

/* ── trilha ──────────────────────────────────────────────────────────────── */

/** Chave do campo na trilha (`field`) que é pessoal. Listas gravam `contatos.0.email`. */
function campoDaTrilhaEhPessoal(field: string): boolean {
  if ((ESCALARES_PESSOAIS as readonly string[]).includes(field)) return true
  return (LISTAS_PESSOAIS as readonly string[]).some((l) => field.startsWith(`${l}.`))
}

/** Na trilha não há categoria por linha (o parceiro pode ter mudado de PF para PJ): o
 *  documento só aparece quando tem cara de CNPJ (14 dígitos). */
const pareceCnpj = (v: string) => v.replace(/\D/g, '').length === 14

function ocultarDaTrilha(v: unknown, field: string): unknown {
  if (typeof v !== 'string' || v === '' || v === '—') return v
  if (field === 'documento') return pareceCnpj(v) ? v : OCULTO
  return OCULTO
}

/** Histórico do parceiro com os valores pessoais trocados por "(oculto)". */
export function mascararTrilha<T extends { changes: unknown }>(logs: T[]): T[] {
  return logs.map((l) => {
    if (!Array.isArray(l.changes)) return l
    const changes = (l.changes as Array<Record<string, unknown>>).map((c) => {
      const field = String(c?.field ?? '')
      if (field !== 'documento' && !campoDaTrilhaEhPessoal(field)) return c
      return {
        ...c,
        before: ocultarDaTrilha(c.before, field),
        after: ocultarDaTrilha(c.after, field),
      }
    })
    return { ...l, changes }
  })
}

/* ── gravação ────────────────────────────────────────────────────────────── */

/**
 * Gravação de quem não pode ver: os campos pessoais saem do pedido. Sem isso, a tela
 * devolveria os "(oculto)" que recebeu e apagaria o dado real. O documento sai quando o
 * parceiro é ou passa a ser PF (de PF para PJ também: o valor antigo era um CPF).
 */
export function semDadosPessoais<T extends Record<string, unknown>>(
  dto: T,
  categoriaAtual: string | null,
): Partial<T> {
  const saida: Record<string, unknown> = { ...dto }
  const novaCategoria = typeof dto.categoria === 'string' ? dto.categoria : categoriaAtual
  if (ehPessoaFisica(categoriaAtual) || ehPessoaFisica(novaCategoria)) delete saida.documento
  for (const k of ESCALARES_PESSOAIS) delete saida[k]
  for (const k of LISTAS_PESSOAIS) delete saida[k]
  return saida as Partial<T>
}

/* ── lista: filtro, busca e ordenação ────────────────────────────────────── */

/** Colunas da lista (`toRow` em partners.service.ts) que vêm de dado pessoal. Filtrar ou
 *  ordenar por elas descobriria o valor aos poucos, então são ignoradas para quem não pode
 *  ver. `identificador` não está aqui: CNPJ é filtrável; o CPF é barrado no `where`
 *  (`SOMENTE_PJ`). */
export const COLUNAS_PESSOAIS_DA_LISTA: ReadonlySet<string> = new Set([
  'cidade',
  'estado',
  'contato',
  'rg',
  'orgaoExpedidor',
  'dataNascimento',
  'email',
  'telefone',
  'celular',
  'cargo',
  'website',
  'cep',
  'logradouro',
  'numero',
  'complemento',
  'bairro',
  'address1',
  'address2',
  'endPais',
  'banco',
  'tipoConta',
  'agencia',
  'conta',
  'pix',
  'socNome',
  'socDoc',
  'socPart',
  'socCargo',
])

/** Condição que limita o ramo "documento" do `where` às empresas. */
export const SOMENTE_PJ = { categoria: { startsWith: 'PJ' } } as const

type Consulta = {
  filters?: Array<{ col: string }>
  columnFilters?: Array<{ col: string }>
  sort?: { col: string; dir: 'asc' | 'desc' }
}

/** Consulta da lista sem filtro nem ordenação por dado pessoal. */
export function consultaSemDadosPessoais<Q extends Consulta>(q: Q): Q {
  const permitido = (f: { col: string }) => !COLUNAS_PESSOAIS_DA_LISTA.has(f.col)
  const saida: Q = { ...q }
  if (q.filters) saida.filters = q.filters.filter(permitido)
  if (q.columnFilters) saida.columnFilters = q.columnFilters.filter(permitido)
  if (q.sort && (q.sort.col === 'identificador' || COLUNAS_PESSOAIS_DA_LISTA.has(q.sort.col)))
    delete saida.sort
  return saida
}
