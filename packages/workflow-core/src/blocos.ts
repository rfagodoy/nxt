/* ─── Fluxo em BLOCOS — a forma de AUTORIA do workflow ─────────────────────────
 *
 * O editor não desenha mais losangos soltos. A pessoa monta uma SEQUÊNCIA de itens,
 * e cada item é uma atividade ou um bloco que já nasce completo:
 *   - "Escolher um caminho": caminhos com condição + um "caso contrário" fixo; todos se
 *     reencontram na saída do bloco. Um caminho pode, em vez de seguir, ENCERRAR o
 *     processo ou VOLTAR para uma atividade anterior.
 *   - "Fazer ao mesmo tempo": caminhos que começam juntos; o processo segue quando
 *     todos terminarem.
 *
 * O motor NÃO muda: `blocosParaGrafo` gera o mesmo grafo de nós e setas que ele já
 * executa. O que muda é que as formas que travavam a execução deixam de ser
 * desenháveis. As quatro armadilhas do motor, e como o gerador as evita:
 *   1. Caminhos de uma escolha chegando direto numa junção paralela → a junção conta
 *      CHEGADAS e esperaria mais do que vem. O gerador reencontra os caminhos num
 *      ponto único antes de seguir.
 *   2. Volta apontando para um losango de paralelo → ele viraria junção e travaria.
 *      A volta só aponta para ATIVIDADE.
 *   3. Volta saindo de uma frente do paralelo → duplicaria os ramos irmãos. Proibido.
 *      Dentro da mesma frente pode (PO, 08/11/2026): o laço só repete aquela frente.
 *   4. Linha paralela (PO, 08/11/2026): o caminho de um paralelo que não chega ao Fim não se
 *      junta a nada; ao terminar, só aquela linha acaba. Os caminhos podem ir direto ao Fim
 *      sem junção: o motor só conclui quando não sobra nada aberto.
 * As proibições vivem em `validarBlocos` (o editor nem oferece a opção nesses lugares).
 */
import type { WfGraph, WfNodeType } from './types'
import type { ProblemaAtivacao } from './activation-guard'

/** Condição estruturada de um caminho (mesma forma do EdgeConditionSpec do editor). */
export interface CondicaoCaminho {
  logic: 'AND' | 'OR'
  rules: Array<{ campo: string; op: string; valor: string }>
}

export interface ItemAtividade {
  kind: 'atividade'
  id: string
  tipo: 'userTask' | 'serviceTask'
  nome?: string
  /** Atividade VINCULADA (PO, 04/10/2026): usa a MESMA configuração da atividade `vinculoDe`
   *  (nome, executor, tela, prazo) — mudou numa, muda em todas. Cada uma é um nó próprio no
   *  grafo: na execução, cada frente gera a sua tarefa. */
  vinculoDe?: string
}

/** `termina`: linha paralela, a atividade não tem sucessora e só esta linha acaba. */
export type FimCaminho =
  { tipo: 'segue' } | { tipo: 'encerra' } | { tipo: 'volta'; alvoId: string } | { tipo: 'termina' }

export interface CaminhoCondicional {
  id: string
  /** rótulo escrito pela pessoa; sem ele, o editor mostra a condição em português */
  rotulo?: string
  /** expressão que o motor avalia — gerada pelo construtor a partir de `conditionSpec` */
  condition?: string
  conditionSpec?: CondicaoCaminho
  itens: ItemFluxo[]
  fim: FimCaminho
}
export interface CaminhoPadrao {
  id: string
  itens: ItemFluxo[]
  fim: FimCaminho
}
/** Quando mais de um filtro servir (decisão do PO, 04/10/2026):
 *  - 'primeiro': segue só o primeiro, de cima para baixo (como sempre foi) — permite que
 *    um caminho ENCERRE o processo ou VOLTE para uma atividade anterior;
 *  - 'todos': todos os que servirem acontecem juntos, e o processo segue quando todos
 *    terminarem. Aí um caminho com filtro só pode SEGUIR (o "Senão", que só acontece
 *    sozinho, continua podendo encerrar ou voltar).
 *  Ausente = 'primeiro' (escolhas gravadas antes). Escolha nova nasce 'todos'. */
export type ModoEscolha = 'primeiro' | 'todos'
export const modoDaEscolha = (b: Pick<BlocoEscolha, 'modo'>): ModoEscolha => b.modo ?? 'primeiro'

/** "Senão" desenhado antes de ele ser excluído: tem atividade, ou encerra/volta. Vazio e
 *  seguindo não conta — é o que toda escolha carrega por compatibilidade de formato. */
export const temSenaoAntigo = (b: Pick<BlocoEscolha, 'casoContrario'>): boolean =>
  b.casoContrario.itens.length > 0 || b.casoContrario.fim.tipo !== 'segue'

export interface BlocoEscolha {
  kind: 'escolha'
  id: string
  pergunta?: string
  modo?: ModoEscolha
  caminhos: CaminhoCondicional[]
  casoContrario: CaminhoPadrao
  /** id do losango que junta, quando desenhado à mão (desenho livre). Ausente = id + SUFIXO_REENCONTRO. */
  juntaId?: string
}

/** `fim` ausente = a frente chega na junção do bloco. `encerra` = vai direto ao Fim;
 *  `termina` = linha paralela. */
export interface CaminhoParalelo {
  id: string
  itens: ItemFluxo[]
  fim?: { tipo: 'encerra' } | { tipo: 'termina' }
}
export interface BlocoParalelo {
  kind: 'paralelo'
  id: string
  nome?: string
  caminhos: CaminhoParalelo[]
  juntaId?: string
}

export type ItemFluxo = ItemAtividade | BlocoEscolha | BlocoParalelo

export interface FluxoBlocos {
  versao: 1
  inicioId: string
  fimId: string
  itens: ItemFluxo[]
}

/** Grafo no formato do editor (o mesmo de `formSchema.graph`). */
export interface NoGerado {
  id: string
  type: WfNodeType
  name?: string
}
export interface SetaGerada {
  id: string
  from: string
  to: string
  condition?: string
  isDefault?: boolean
  label?: string
  conditionSpec?: CondicaoCaminho
}
export interface GrafoGerado {
  nodes: NoGerado[]
  edges: SetaGerada[]
}

/** Sufixo do nó de reencontro/junção gerado para um bloco (ou caminho). */
export const SUFIXO_REENCONTRO = '__fim'
export const ROTULO_CASO_CONTRARIO = 'Caso contrário'

export const novoFluxo = (inicioId = 'start', fimId = 'end'): FluxoBlocos => ({
  versao: 1,
  inicioId,
  fimId,
  itens: [],
})

/* ─── blocos → grafo ─────────────────────────────────────────────────────────── */

type PropsSeta = Pick<SetaGerada, 'condition' | 'conditionSpec' | 'label' | 'isDefault'>
/** Uma seta que ainda vai nascer: sai de `from` e aponta para o próximo item. */
interface Pendente {
  from: string
  props?: PropsSeta
}

/** `juncaoSempre` (desenho livre): a escolha ganha o losango que junta mesmo quando só um
 *  caminho segue — no desenho é ele que marca onde a escolha termina. Para o motor, um
 *  losango de uma saída é passagem pura. */
export function blocosParaGrafo(
  f: FluxoBlocos,
  opcoes: { juncaoSempre?: boolean } = {},
): GrafoGerado {
  const nodes: NoGerado[] = [{ id: f.inicioId, type: 'start' }]
  const edges: SetaGerada[] = []
  const ids = new Map<string, number>()
  /* Posição de cada caminho na escolha. O motor testa as saídas NA ORDEM em que aparecem
     no grafo, mas a seta de um caminho VAZIO só nasce no reencontro, depois das outras.
     Sem reordenar no fim, um caminho vazio em 1º lugar seria testado por último. */
  const ordemDoCaminho = new Map<PropsSeta, number>()
  const ordemDaSeta = new Map<SetaGerada, number>()
  const escolhas: string[] = []

  const ligar = (p: Pendente, to: string) => {
    const base = `f_${p.from}__${to}`
    const n = (ids.get(base) ?? 0) + 1
    ids.set(base, n)
    const seta: SetaGerada = { id: n === 1 ? base : `${base}_${n}`, from: p.from, to }
    if (p.props && ordemDoCaminho.has(p.props)) ordemDaSeta.set(seta, ordemDoCaminho.get(p.props)!)
    const pr = p.props
    if (pr?.condition?.trim()) seta.condition = pr.condition
    if (pr?.conditionSpec?.rules?.length) seta.conditionSpec = pr.conditionSpec
    if (pr?.label?.trim()) seta.label = pr.label
    if (pr?.isDefault) seta.isDefault = true
    edges.push(seta)
  }

  /** Reúne várias saídas num ponto só (losango de uma saída = passagem pura no motor). */
  const reencontrar = (saidas: Pendente[], id: string): Pendente[] => {
    if (saidas.length <= 1) return saidas
    nodes.push({ id, type: 'exclusiveGateway' })
    saidas.forEach((p) => ligar(p, id))
    return [{ from: id }]
  }

  const sequencia = (itens: ItemFluxo[], entrada: Pendente[]): Pendente[] =>
    itens.reduce((pend, it, i) => {
      const saida = item(it, pend)
      /* desenho livre: escolha em que todos os caminhos encerram ou voltam, com itens depois
         (pendência "trecho-inalcancavel"): o losango que junta fica, sem chegada, à frente
         deles — é por ele que o conversor acha o que vem depois da escolha */
      if (opcoes.juncaoSempre && !saida.length && it.kind === 'escolha' && i < itens.length - 1) {
        const junta = it.id + SUFIXO_REENCONTRO
        nodes.push({
          id: junta,
          type: modoDaEscolha(it) === 'todos' ? 'inclusiveGateway' : 'exclusiveGateway',
        })
        return [{ from: junta }]
      }
      return saida
    }, entrada)

  const item = (it: ItemFluxo, pend: Pendente[]): Pendente[] => {
    if (it.kind === 'atividade') {
      nodes.push({ id: it.id, type: it.tipo, name: it.nome })
      pend.forEach((p) => ligar(p, it.id))
      return [{ from: it.id }]
    }

    if (it.kind === 'escolha') {
      const todos = modoDaEscolha(it) === 'todos'
      nodes.push({
        id: it.id,
        type: todos ? 'inclusiveGateway' : 'exclusiveGateway',
        name: it.pergunta,
      })
      escolhas.push(it.id)
      pend.forEach((p) => ligar(p, it.id))
      const seguem: Pendente[] = []
      const caminho = (itens: ItemFluxo[], fim: FimCaminho, props: PropsSeta) => {
        ordemDoCaminho.set(props, ordemDoCaminho.size)
        const saida = sequencia(itens, [{ from: it.id, props }])
        if (fim.tipo === 'segue') seguem.push(...saida)
        else if (fim.tipo === 'encerra') saida.forEach((p) => ligar(p, f.fimId))
        else if (fim.tipo === 'volta') saida.forEach((p) => ligar(p, fim.alvoId))
      }
      for (const c of it.caminhos) {
        caminho(c.itens, c.fim, {
          condition: c.condition,
          conditionSpec: c.conditionSpec,
          label: c.rotulo,
        })
      }
      /* O "Se nenhum servir" foi EXCLUÍDO (PO, 04/10/2026): sem caminho que sirva, o processo
         para e avisa. Só um Senão ANTIGO com conteúdo ainda vira seta — e a ativação o recusa
         (senao-descontinuado), então ele não chega a executar num workflow novo. */
      if (temSenaoAntigo(it))
        caminho(it.casoContrario.itens, it.casoContrario.fim, {
          isDefault: true,
          label: ROTULO_CASO_CONTRARIO,
        })
      if (todos) {
        /* o reencontro do inclusivo existe SEMPRE e conta chegadas: é ele que espera os
           caminhos ativados (o motor acha o par pelo id da saída + sufixo) */
        if (!seguem.length) return []
        const reencontro = it.juntaId ?? it.id + SUFIXO_REENCONTRO
        nodes.push({ id: reencontro, type: 'inclusiveGateway' })
        seguem.forEach((p) => ligar(p, reencontro))
        return [{ from: reencontro }]
      }
      const junta = it.juntaId ?? it.id + SUFIXO_REENCONTRO
      if (opcoes.juncaoSempre && seguem.length === 1) {
        nodes.push({ id: junta, type: 'exclusiveGateway' })
        ligar(seguem[0], junta)
        return [{ from: junta }]
      }
      return reencontrar(seguem, junta)
    }

    // paralelo
    nodes.push({ id: it.id, type: 'parallelGateway', name: it.nome })
    pend.forEach((p) => ligar(p, it.id))
    const chegadas: Pendente[] = []
    for (const c of it.caminhos) {
      /* armadilha 1: um caminho entrega UMA chegada à junção, mesmo com escolhas dentro */
      const props: PropsSeta = {}
      ordemDoCaminho.set(props, ordemDoCaminho.size)
      const saida = sequencia(c.itens, [{ from: it.id, props }])
      if (c.fim?.tipo === 'encerra') saida.forEach((p) => ligar(p, f.fimId))
      else if (!c.fim) chegadas.push(...reencontrar(saida, c.id + SUFIXO_REENCONTRO))
    }
    escolhas.push(it.id) // as saídas também voltam à ordem dos caminhos (o caminho vazio nasce por último)
    if (!chegadas.length) return [] // nenhuma frente chega à junção: não há o que juntar
    const juncao = it.juntaId ?? it.id + SUFIXO_REENCONTRO
    nodes.push({ id: juncao, type: 'parallelGateway' })
    chegadas.forEach((p) => ligar(p, juncao))
    return [{ from: juncao }]
  }

  sequencia(f.itens, [{ from: f.inicioId }]).forEach((p) => ligar(p, f.fimId))
  nodes.push({ id: f.fimId, type: 'end' })

  // saídas de cada escolha voltam à ordem dos caminhos, nas mesmas posições da lista
  for (const gid of escolhas) {
    const posicoes = edges.flatMap((e, i) => (e.from === gid ? [i] : []))
    const ordenadas = posicoes
      .map((i) => edges[i])
      .sort((a, b) => (ordemDaSeta.get(a) ?? 0) - (ordemDaSeta.get(b) ?? 0))
    posicoes.forEach((pos, k) => {
      edges[pos] = ordenadas[k]
    })
  }
  return { nodes, edges }
}

/** Grafo do editor → grafo que o motor executa. */
export function grafoParaMotor(g: GrafoGerado): WfGraph {
  const start = g.nodes.find((n) => n.type === 'start')
  const nodes: WfGraph['nodes'] = {}
  for (const n of g.nodes)
    nodes[n.id] = { id: n.id, type: n.type, ...(n.name ? { name: n.name } : {}) }
  return {
    startId: start?.id ?? '',
    nodes,
    edges: g.edges.map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      ...(e.condition ? { condition: e.condition } : {}),
      ...(e.isDefault ? { isDefault: true } : {}),
    })),
  }
}

/* ─── grafo → blocos (só o que é linear) ─────────────────────────────────────── */

/** Lê um grafo LINEAR (início → atividades → fim) como blocos. Qualquer outra forma
 *  devolve `null`: estruturar um desenho livre arbitrário exigiria adivinhar a intenção
 *  de quem desenhou, e errar em silêncio seria pior do que dizer que não dá. */
export function grafoParaBlocos(
  nodes: Array<{ id: string; type: string; name?: string }>,
  edges: Array<{ from: string; to: string }>,
): FluxoBlocos | null {
  const starts = nodes.filter((n) => n.type === 'start')
  const ends = nodes.filter((n) => n.type === 'end')
  if (starts.length !== 1 || ends.length !== 1) return null
  const porId = new Map(nodes.map((n) => [n.id, n]))
  const saidas = (id: string) => edges.filter((e) => e.from === id)
  const entradas = (id: string) => edges.filter((e) => e.to === id)
  const itens: ItemFluxo[] = []
  let atual = starts[0].id
  const visto = new Set<string>([atual])
  for (;;) {
    const s = saidas(atual)
    if (s.length !== 1) return null
    const prox = porId.get(s[0].to)
    if (!prox || visto.has(prox.id) || entradas(prox.id).length !== 1) return null
    if (prox.type === 'end') break
    if (prox.type !== 'userTask' && prox.type !== 'serviceTask') return null
    itens.push({ kind: 'atividade', id: prox.id, tipo: prox.type, nome: prox.name })
    visto.add(prox.id)
    atual = prox.id
  }
  if (visto.size + 1 !== nodes.length) return null // sobrou nó fora da linha
  return { versao: 1, inicioId: starts[0].id, fimId: ends[0].id, itens }
}

/* ─── percorrer ──────────────────────────────────────────────────────────────── */

/** Todas as listas de itens do fluxo, com o id que as endereça ('raiz' ou id do caminho). */
function listas(f: FluxoBlocos): Array<{ ref: string; itens: ItemFluxo[] }> {
  const out: Array<{ ref: string; itens: ItemFluxo[] }> = []
  const visitar = (ref: string, itens: ItemFluxo[]) => {
    out.push({ ref, itens })
    for (const it of itens) {
      if (it.kind === 'escolha') {
        it.caminhos.forEach((c) => visitar(c.id, c.itens))
        visitar(it.casoContrario.id, it.casoContrario.itens)
      } else if (it.kind === 'paralelo') {
        it.caminhos.forEach((c) => visitar(c.id, c.itens))
      }
    }
  }
  visitar('raiz', f.itens)
  return out
}

export function acharItem(f: FluxoBlocos, id: string): ItemFluxo | undefined {
  for (const l of listas(f)) {
    const it = l.itens.find((x) => x.id === id)
    if (it) return it
  }
  return undefined
}

export function listarAtividades(f: FluxoBlocos): ItemAtividade[] {
  return listas(f).flatMap((l) => l.itens.filter((x): x is ItemAtividade => x.kind === 'atividade'))
}

/** Todas as escolhas do fluxo, inclusive as aninhadas em caminhos. */
export function listarEscolhas(f: FluxoBlocos): BlocoEscolha[] {
  return listas(f).flatMap((l) => l.itens.filter((x): x is BlocoEscolha => x.kind === 'escolha'))
}

/** Atividades que podem ser DESTINO de uma volta a partir da escolha `escolhaId`: as que
 *  vêm antes dela no fluxo e não moram dentro de um "ao mesmo tempo" (armadilha 3). Se a
 *  escolha mora numa frente, só as anteriores da própria frente: cada frente recomeça a lista. */
export function destinosDeVolta(f: FluxoBlocos, escolhaId: string): ItemAtividade[] {
  let resultado: ItemAtividade[] | null = null
  const ativs = (itens: ItemFluxo[]): ItemAtividade[] =>
    itens.flatMap((it) =>
      it.kind === 'atividade'
        ? [it]
        : it.kind === 'escolha'
          ? [...it.caminhos.flatMap((c) => ativs(c.itens)), ...ativs(it.casoContrario.itens)]
          : [],
    ) // paralelo: nada de dentro dele
  const buscar = (itens: ItemFluxo[], antes: ItemAtividade[]) => {
    const acumulado = [...antes]
    for (const it of itens) {
      if (resultado) return
      if (it.id === escolhaId) {
        resultado = acumulado
        return
      }
      if (it.kind === 'escolha') {
        for (const c of [...it.caminhos, it.casoContrario]) buscar(c.itens, acumulado)
      } else if (it.kind === 'paralelo') {
        for (const c of it.caminhos) buscar(c.itens, [])
      }
      acumulado.push(...ativs([it]))
    }
  }
  buscar(f.itens, [])
  return resultado ?? []
}

/* ─── linhas paralelas ───────────────────────────────────────────────────────── */

const ultimaAtividade = (itens: ItemFluxo[]): string[] => {
  const u = itens[itens.length - 1]
  return u?.kind === 'atividade' ? [u.id] : []
}

/** Como uma sequência termina: `segue` (ainda há por onde continuar depois dela), se algum
 *  caminho chega ao Fim e quais atividades encerram a linha sem sucessora. */
function saidasDe(itens: ItemFluxo[]): { segue: boolean; encerra: boolean; terminam: string[] } {
  const out = { segue: true, encerra: false, terminam: [] as string[] }
  for (const it of itens) {
    if (!out.segue || it.kind === 'atividade') continue
    if (it.kind === 'paralelo') {
      let junta = false
      for (const c of it.caminhos) {
        const r = saidasDe(c.itens)
        if (r.encerra || (r.segue && c.fim?.tipo === 'encerra')) out.encerra = true
        if (r.segue && !c.fim) junta = true
      }
      out.segue = junta
      continue
    }
    let algum = false
    for (const c of temSenaoAntigo(it) ? [...it.caminhos, it.casoContrario] : it.caminhos) {
      const r = saidasDe(c.itens)
      out.encerra ||= r.encerra
      out.terminam.push(...r.terminam)
      if (!r.segue) continue
      if (c.fim.tipo === 'segue') algum = true
      else if (c.fim.tipo === 'encerra') out.encerra = true
      else if (c.fim.tipo === 'termina') out.terminam.push(...ultimaAtividade(c.itens))
    }
    out.segue = algum
  }
  return out
}

/** Uma frente de "ao mesmo tempo": as atividades em que ela termina sem sucessora e se ela
 *  chega ao Fim. Ter as duas coisas é seta esquecida: quem chega ao Fim chega por todos os
 *  caminhos (PO, 08/11/2026). */
export function analisarFrente(c: CaminhoParalelo): { terminam: string[]; chegaAoFim: boolean } {
  const r = saidasDe(c.itens)
  return {
    terminam: [
      ...r.terminam,
      ...(r.segue && c.fim?.tipo === 'termina' ? ultimaAtividade(c.itens) : []),
    ],
    chegaAoFim: r.encerra || (r.segue && c.fim?.tipo !== 'termina'),
  }
}

/** Atividades que encerram uma linha paralela (a marca no desenho). */
export function atividadesFimDeLinha(f: FluxoBlocos): string[] {
  return listas(f).flatMap((l) =>
    l.itens.flatMap((it) => {
      if (it.kind === 'paralelo')
        return it.caminhos.flatMap((c) =>
          c.fim?.tipo === 'termina' ? ultimaAtividade(c.itens) : [],
        )
      if (it.kind === 'escolha')
        return [...it.caminhos, it.casoContrario].flatMap((c) =>
          c.fim.tipo === 'termina' ? ultimaAtividade(c.itens) : [],
        )
      return []
    }),
  )
}

/* ─── validar ────────────────────────────────────────────────────────────────── */

export interface ProblemaBloco {
  tipo:
    | 'escolha-sem-caminho'
    | 'caminho-sem-condicao'
    | 'paralelo-com-um-caminho'
    | 'saida-dentro-de-paralelo'
    | 'volta-invalida'
    | 'trecho-inalcancavel'
    | 'todos-com-saida'
    | 'senao-descontinuado'
  severidade: 'erro' | 'aviso'
  itemId: string
  mensagem: string
}

const nomeEscolha = (b: BlocoEscolha) =>
  b.pergunta?.trim() ? `A escolha “${b.pergunta.trim()}”` : 'Uma escolha sem pergunta'
const nomeParalelo = (b: BlocoParalelo) =>
  b.nome?.trim() ? `O bloco “${b.nome.trim()}”` : 'Um bloco “ao mesmo tempo” sem nome'

export function validarBlocos(f: FluxoBlocos): ProblemaBloco[] {
  const problemas: ProblemaBloco[] = []
  const atividadeIds = new Set(listarAtividades(f).map((a) => a.id))

  const conferirSequencia = (itens: ItemFluxo[], dentroParalelo: boolean) => {
    itens.forEach((it, i) => {
      if (it.kind === 'escolha') {
        const nome = nomeEscolha(it)
        if (it.caminhos.length === 0) {
          problemas.push({
            tipo: 'escolha-sem-caminho',
            severidade: 'erro',
            itemId: it.id,
            mensagem: `${nome} não tem nenhum caminho. Acrescente ao menos um caminho com condição.`,
          })
        }
        it.caminhos.forEach((c, n) => {
          if (!c.condition?.trim()) {
            problemas.push({
              tipo: 'caminho-sem-condicao',
              severidade: 'erro',
              itemId: it.id,
              mensagem: `${nome}: o ${n + 1}º caminho ainda não tem condição. Sem ela, ele seria escolhido sempre.`,
            })
          }
        })
        if (modoDaEscolha(it) === 'todos') {
          it.caminhos.forEach((c, n) => {
            if (c.fim.tipo !== 'segue' && c.fim.tipo !== 'termina') {
              problemas.push({
                tipo: 'todos-com-saida',
                severidade: 'erro',
                itemId: it.id,
                mensagem: `${nome} segue “todos os que servirem”, e o ${n + 1}º caminho ${c.fim.tipo === 'encerra' ? 'encerra o processo' : 'volta para outra atividade'} — ele poderia acontecer junto com outro caminho. Deixe-o seguir, mude a escolha para “o primeiro que servir”, ou use o “Senão”.`,
              })
            }
          })
        }
        if (temSenaoAntigo(it)) {
          problemas.push({
            tipo: 'senao-descontinuado',
            severidade: 'erro',
            itemId: it.id,
            mensagem: `${nome} ainda tem um “Senão” antigo. Ele foi descontinuado: quando nenhum filtro servir, o processo para e avisa. Transforme o Senão em um caminho com filtro (botão no próprio bloco).`,
          })
        }
        const todos = temSenaoAntigo(it) ? [...it.caminhos, it.casoContrario] : [...it.caminhos]
        for (const c of todos) {
          if (c.fim.tipo === 'volta') {
            const alvo = c.fim.alvoId
            const validos = new Set(destinosDeVolta(f, it.id).map((a) => a.id))
            if (dentroParalelo && atividadeIds.has(alvo) && !validos.has(alvo)) {
              problemas.push({
                tipo: 'saida-dentro-de-paralelo',
                severidade: 'erro',
                itemId: it.id,
                mensagem: `${nome} está dentro de um bloco “ao mesmo tempo”: ali um caminho só pode voltar para uma atividade anterior da mesma frente, porque os caminhos irmãos continuariam rodando.`,
              })
            } else if (!validos.has(alvo)) {
              problemas.push({
                tipo: 'volta-invalida',
                severidade: 'erro',
                itemId: it.id,
                mensagem: `${nome}: um caminho volta para uma atividade que não vem antes desta escolha (ou que foi removida). Escolha outra atividade.`,
              })
            }
          }
          conferirSequencia(c.itens, dentroParalelo)
        }
        if (
          todos.length > 0 &&
          todos.every((c) => c.fim.tipo !== 'segue') &&
          i < itens.length - 1
        ) {
          problemas.push({
            tipo: 'trecho-inalcancavel',
            severidade: 'erro',
            itemId: it.id,
            mensagem: `${nome}: todos os caminhos encerram o processo ou voltam, então o que vem depois dela nunca será executado.`,
          })
        }
      } else if (it.kind === 'paralelo') {
        if (it.caminhos.length < 2) {
          problemas.push({
            tipo: 'paralelo-com-um-caminho',
            severidade: 'aviso',
            itemId: it.id,
            mensagem: `${nomeParalelo(it)} tem só ${it.caminhos.length === 1 ? 'um caminho' : 'nenhum caminho'}: nada acontece ao mesmo tempo.`,
          })
        }
        it.caminhos.forEach((c) => conferirSequencia(c.itens, true))
      }
    })
  }
  conferirSequencia(f.itens, false)
  return problemas
}

/** Os problemas dos blocos na forma das pendências de ativação (editor e API). */
export function pendenciasDosBlocos(f: FluxoBlocos): ProblemaAtivacao[] {
  return validarBlocos(f).map((p) => ({
    tipo: p.tipo,
    severidade: p.severidade,
    nodeId: p.itemId,
    mensagem: p.mensagem,
  }))
}

/* ─── ler o que veio de fora ─────────────────────────────────────────────────── */

/** Id que também serve de id de elemento no BPMN (NCName simples). */
export const ID_VALIDO = /^[A-Za-z_][A-Za-z0-9_.-]{0,120}$/

/** Confere a FORMA de um fluxo em blocos recebido de fora (JSON gravado, corpo de
 *  requisição). Devolve o fluxo tipado, ou `null` se algo não bate — id faltando ou
 *  repetido, tipo desconhecido, volta sem destino. A API usa isto antes de gerar o
 *  grafo: um JSON adulterado não pode virar grafo executável. */
export function lerFluxoBlocos(bruto: unknown): FluxoBlocos | null {
  const ids = new Set<string>()
  const obj = (x: unknown): x is Record<string, unknown> =>
    !!x && typeof x === 'object' && !Array.isArray(x)
  const texto = (x: unknown) => x === undefined || typeof x === 'string'
  const idNovo = (x: unknown): boolean => {
    if (typeof x !== 'string' || !ID_VALIDO.test(x) || x.endsWith(SUFIXO_REENCONTRO) || ids.has(x))
      return false
    ids.add(x)
    return true
  }
  const fimOk = (x: unknown): boolean =>
    obj(x) &&
    (x.tipo === 'segue' ||
      x.tipo === 'encerra' ||
      x.tipo === 'termina' ||
      (x.tipo === 'volta' && typeof x.alvoId === 'string'))
  const fimFrenteOk = (x: unknown): boolean =>
    x === undefined || (obj(x) && (x.tipo === 'encerra' || x.tipo === 'termina'))
  const condicaoOk = (x: unknown): boolean =>
    x === undefined ||
    (obj(x) &&
      (x.logic === 'AND' || x.logic === 'OR') &&
      Array.isArray(x.rules) &&
      x.rules.every(
        (r) =>
          obj(r) &&
          typeof r.campo === 'string' &&
          typeof r.op === 'string' &&
          typeof r.valor === 'string',
      ))
  const itensOk = (x: unknown): boolean => Array.isArray(x) && x.every(itemOk)
  const itemOk = (it: unknown): boolean => {
    if (!obj(it) || !idNovo(it.id)) return false
    if (it.kind === 'atividade')
      return (
        (it.tipo === 'userTask' || it.tipo === 'serviceTask') &&
        texto(it.nome) &&
        texto(it.vinculoDe)
      )
    if (it.kind === 'escolha') {
      return (
        texto(it.pergunta) &&
        texto(it.juntaId) &&
        (it.modo === undefined || it.modo === 'primeiro' || it.modo === 'todos') &&
        Array.isArray(it.caminhos) &&
        it.caminhos.every(
          (c) =>
            obj(c) &&
            idNovo(c.id) &&
            texto(c.rotulo) &&
            texto(c.condition) &&
            condicaoOk(c.conditionSpec) &&
            fimOk(c.fim) &&
            itensOk(c.itens),
        ) &&
        obj(it.casoContrario) &&
        idNovo(it.casoContrario.id) &&
        fimOk(it.casoContrario.fim) &&
        itensOk(it.casoContrario.itens)
      )
    }
    if (it.kind === 'paralelo') {
      return (
        texto(it.nome) &&
        texto(it.juntaId) &&
        Array.isArray(it.caminhos) &&
        it.caminhos.every((c) => obj(c) && idNovo(c.id) && fimFrenteOk(c.fim) && itensOk(c.itens))
      )
    }
    return false
  }
  if (
    !obj(bruto) ||
    bruto.versao !== 1 ||
    !idNovo(bruto.inicioId) ||
    !idNovo(bruto.fimId) ||
    !itensOk(bruto.itens)
  )
    return null
  return bruto as unknown as FluxoBlocos
}

/* ─── editar (sempre devolve um fluxo NOVO) ───────────────────────────────────── */

const clonar = (f: FluxoBlocos): FluxoBlocos => JSON.parse(JSON.stringify(f)) as FluxoBlocos

function listaPorRef(f: FluxoBlocos, ref: string): ItemFluxo[] | undefined {
  return listas(f).find((l) => l.ref === ref)?.itens
}

/** Onde mora o item: a lista e a posição. */
function localDe(f: FluxoBlocos, id: string): { itens: ItemFluxo[]; indice: number } | undefined {
  for (const l of listas(f)) {
    const indice = l.itens.findIndex((x) => x.id === id)
    if (indice >= 0) return { itens: l.itens, indice }
  }
  return undefined
}

export function inserirItem(
  f: FluxoBlocos,
  ref: string,
  indice: number,
  novo: ItemFluxo,
): FluxoBlocos {
  const g = clonar(f)
  const lista = listaPorRef(g, ref)
  if (!lista) return f
  lista.splice(Math.max(0, Math.min(indice, lista.length)), 0, novo)
  return g
}

/** Ids de tudo que mora dentro do item (inclusive ele e seus caminhos). */
function idsInternos(it: ItemFluxo): Set<string> {
  const ids = new Set<string>([it.id])
  const visitar = (x: ItemFluxo) => {
    ids.add(x.id)
    if (x.kind === 'escolha') {
      for (const c of [...x.caminhos, x.casoContrario]) {
        ids.add(c.id)
        c.itens.forEach(visitar)
      }
    } else if (x.kind === 'paralelo') {
      for (const c of x.caminhos) {
        ids.add(c.id)
        c.itens.forEach(visitar)
      }
    }
  }
  visitar(it)
  return ids
}

/** Caminhos que voltavam para uma atividade que deixou de existir passam a seguir. */
function soltarVoltasOrfas(g: FluxoBlocos): void {
  const existentes = new Set(listarAtividades(g).map((a) => a.id))
  for (const l of listas(g)) {
    for (const it of l.itens) {
      if (it.kind !== 'escolha') continue
      for (const c of [...it.caminhos, it.casoContrario]) {
        if (c.fim.tipo === 'volta' && !existentes.has(c.fim.alvoId)) c.fim = { tipo: 'segue' }
      }
    }
  }
}

export function removerItem(f: FluxoBlocos, id: string): FluxoBlocos {
  const g = clonar(f)
  const local = localDe(g, id)
  if (!local) return f
  local.itens.splice(local.indice, 1)
  soltarVoltasOrfas(g)
  return g
}

export function moverItem(f: FluxoBlocos, id: string, ref: string, indice: number): FluxoBlocos {
  const item = acharItem(f, id)
  if (!item || idsInternos(item).has(ref)) return f // bloco não entra em si mesmo
  const g = clonar(f)
  const origem = localDe(g, id)
  const destino = listaPorRef(g, ref)
  if (!origem || !destino) return f
  const [movido] = origem.itens.splice(origem.indice, 1)
  const ajuste = origem.itens === destino && origem.indice < indice ? indice - 1 : indice
  destino.splice(Math.max(0, Math.min(ajuste, destino.length)), 0, movido)
  return g
}

export function atualizarItem(f: FluxoBlocos, id: string, patch: Partial<ItemFluxo>): FluxoBlocos {
  const g = clonar(f)
  const local = localDe(g, id)
  if (!local) return f
  local.itens[local.indice] = {
    ...local.itens[local.indice],
    ...patch,
    id,
    kind: local.itens[local.indice].kind,
  } as ItemFluxo
  return g
}

export function adicionarCaminho(f: FluxoBlocos, blocoId: string, caminhoId: string): FluxoBlocos {
  const g = clonar(f)
  const b = acharItem(g, blocoId)
  if (!b || b.kind === 'atividade') return f
  if (b.kind === 'escolha') b.caminhos.push({ id: caminhoId, itens: [], fim: { tipo: 'segue' } })
  else b.caminhos.push({ id: caminhoId, itens: [] })
  return g
}

/** Remove um caminho. O "caso contrário" não sai: ele é o que torna a escolha segura. */
export function removerCaminho(f: FluxoBlocos, blocoId: string, caminhoId: string): FluxoBlocos {
  const g = clonar(f)
  const b = acharItem(g, blocoId)
  if (!b || b.kind === 'atividade') return f
  const antes = b.caminhos.length
  if (b.kind === 'escolha') b.caminhos = b.caminhos.filter((c) => c.id !== caminhoId)
  else b.caminhos = b.caminhos.filter((c) => c.id !== caminhoId)
  if (b.caminhos.length === antes) return f
  soltarVoltasOrfas(g)
  return g
}

/** Sobe (-1) ou desce (+1) um caminho condicional. A ORDEM importa: o motor segue pelo
 *  primeiro caminho cuja condição for verdadeira. O caso contrário fica sempre por último. */
export function moverCaminho(
  f: FluxoBlocos,
  blocoId: string,
  caminhoId: string,
  delta: -1 | 1,
): FluxoBlocos {
  const g = clonar(f)
  const b = acharItem(g, blocoId)
  if (!b || b.kind === 'atividade') return f
  const lista: Array<{ id: string }> = b.caminhos
  const de = lista.findIndex((c) => c.id === caminhoId)
  const para = de + delta
  if (de < 0 || para < 0 || para >= lista.length) return f
  const [c] = lista.splice(de, 1)
  lista.splice(para, 0, c)
  return g
}

type PatchCaminho = Partial<Omit<CaminhoCondicional, 'id' | 'itens'>>
export function atualizarCaminho(
  f: FluxoBlocos,
  caminhoId: string,
  patch: PatchCaminho,
): FluxoBlocos {
  const g = clonar(f)
  for (const l of listas(g)) {
    for (const it of l.itens) {
      if (it.kind === 'escolha') {
        const c = it.caminhos.find((x) => x.id === caminhoId)
        if (c) {
          Object.assign(c, patch)
          return g
        }
        if (it.casoContrario.id === caminhoId) {
          if (patch.fim) it.casoContrario.fim = patch.fim
          return g
        }
      }
    }
  }
  return f
}

/* ─── atividade VINCULADA e Senão descontinuado (PO, 04/10/2026) ─────────────── */

/** Atividades que compartilham configuração, por raiz: raiz → ids vinculados a ela. */
export function gruposDeVinculo(f: FluxoBlocos): Map<string, string[]> {
  const grupos = new Map<string, string[]>()
  for (const a of listarAtividades(f))
    if (a.vinculoDe) grupos.set(a.vinculoDe, [...(grupos.get(a.vinculoDe) ?? []), a.id])
  return grupos
}

/** Depois de remover algo: vínculo cuja RAIZ sumiu não pode ficar órfão (perderia a
 *  configuração). A primeira atividade do grupo vira a nova raiz e as demais passam a
 *  apontar para ela. Devolve as promoções para o editor copiar a configuração. */
export function religarVinculos(f: FluxoBlocos): {
  fluxo: FluxoBlocos
  promovidas: Array<{ de: string; para: string }>
} {
  const vivos = new Set(listarAtividades(f).map((a) => a.id))
  const orfaos = [...gruposDeVinculo(f).entries()].filter(([raiz]) => !vivos.has(raiz))
  if (!orfaos.length) return { fluxo: f, promovidas: [] }
  const g = clonar(f)
  const promovidas: Array<{ de: string; para: string }> = []
  const porId = new Map(listarAtividades(g).map((a) => [a.id, a]))
  for (const [raiz, ids] of orfaos) {
    const [nova, ...resto] = ids
    delete porId.get(nova)!.vinculoDe
    for (const id of resto) porId.get(id)!.vinculoDe = nova
    promovidas.push({ de: raiz, para: nova })
  }
  return { fluxo: g, promovidas }
}

/** Senão antigo → caminho comum (ainda SEM filtro — a ativação pede a condição). */
export function senaoParaCaminho(f: FluxoBlocos, blocoId: string, caminhoId: string): FluxoBlocos {
  const g = clonar(f)
  const b = acharItem(g, blocoId)
  if (!b || b.kind !== 'escolha' || !temSenaoAntigo(b)) return f
  b.caminhos.push({ id: caminhoId, itens: b.casoContrario.itens, fim: b.casoContrario.fim })
  b.casoContrario = { ...b.casoContrario, itens: [], fim: { tipo: 'segue' } }
  return g
}
