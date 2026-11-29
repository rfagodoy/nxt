/* Guardas de ATIVAÇÃO do workflow — mensagens na língua do usuário (2026-08-23).
 *
 * Validam o grafo do EDITOR (que tem os NOMES das atividades) e devolvem TODOS os
 * problemas de uma vez, ESTRUTURADOS: `tipo` + `nodeId` permitem ao editor listar
 * pendências clicáveis (clicou → centraliza o nó), e `mensagem` é a frase
 * autossuficiente para o diálogo. A API usa as MESMAS funções na ativação — uma
 * regra só, sem deriva entre cliente e servidor. O compileBpmn continua validando
 * depois, como rede de segurança técnica. */

import type { ProblemaBloco } from './blocos'

export interface ProblemaAtivacao {
  tipo:
    | 'inicio-desligado'
    | 'fim-inalcancavel'
    | 'sem-saida'
    | 'nao-alcanca-fim'
    | 'gateway-sem-saida'
    | 'solto'
    | 'sem-chegada'
    | 'inalcancavel-do-inicio'
    | 'juncao-travada'
    /** aviso: atividade sem sucessora dentro de um "ao mesmo tempo" (fim de linha paralela) */
    | 'linha-paralela'
    | 'decisao-sem-padrao'
    | 'decisao-multipadrao'
    | 'atividade-incompleta'
    | 'tela-so-consulta'
    | 'registro-sem-origem'
    /** campo testado no filtro de uma escolha que nenhuma atividade antes dela exige */
    | 'filtro-sem-obrigatorio'
    | 'executor-sem-stakeholder'
    | 'executor-incompativel'
    | 'executor-sem-contrato'
    | 'executor-sem-entidade'
    | 'executor-vago'
    | 'quem-inicia-vazio'
    | 'quem-inicia-invalido'
    | 'iniciador-sem-regra'
    /** forma que o motor ainda não executa (desenho livre: só rascunho) */
    | 'ainda-nao-executa'
    | ProblemaBloco['tipo']
  /** `erro` impede a ativação; `aviso` é informação — o desenho é legítimo, mas o
   *  desenhista precisa saber o que ele significa em execução. Ausente = erro
   *  (compatibilidade com quem consome o tipo sem tratar severidade). */
  severidade?: 'erro' | 'aviso'
  /** Nó culpado — o editor centraliza/seleciona por ele. Ausente nos problemas de evento. */
  nodeId?: string
  /** Frase completa e autossuficiente: o que está errado, onde e como resolver. */
  mensagem: string
  /** Rótulo curto para a forma AGREGADA (`"Aprovar"` ou `"Aprovar" — sem prazo`). */
  rotulo?: string
}

/** Só o que IMPEDE a ativação. Avisos ficam de fora — eles informam, não barram. */
export const bloqueantes = (ps: ProblemaAtivacao[]): ProblemaAtivacao[] =>
  ps.filter((p) => p.severidade !== 'aviso')

/** Só o que INFORMA (não impede a ativação). */
export const avisos = (ps: ProblemaAtivacao[]): ProblemaAtivacao[] =>
  ps.filter((p) => p.severidade === 'aviso')

interface NodeLike {
  id: string
  type: string
  name?: string
}
interface EdgeLike {
  from: string
  to?: string
  condition?: string
  isDefault?: boolean
}

/** Sujeito da frase, com artigo e tipo na língua do Storyboard. */
function rotuloLongo(n: NodeLike): string {
  const nome = n.name?.trim()
  const tipo =
    n.type === 'serviceTask'
      ? 'A ação automática'
      : n.type === 'exclusiveGateway' || n.type === 'inclusiveGateway'
        ? 'A decisão'
        : n.type === 'parallelGateway'
          ? 'A divisão em paralelo'
          : 'A atividade'
  return nome ? `${tipo} "${nome}"` : `${tipo.replace('A ', 'Uma ')} sem nome`
}

const nomeCurto = (n: NodeLike) => (n.name?.trim() ? `"${n.name.trim()}"` : '(sem nome)')

/** Nós alcançáveis a partir de `origens`, andando no sentido das setas (ou contra,
 *  com `reverso`) — é a base de toda checagem de CAMINHO deste arquivo. */
function alcancaveis(origens: string[], edges: EdgeLike[], reverso = false): Set<string> {
  const vistos = new Set(origens)
  const fila = [...origens]
  while (fila.length) {
    const atual = fila.shift() as string
    for (const e of edges) {
      const de = reverso ? e.to : e.from
      const para = reverso ? e.from : e.to
      if (de !== atual || !para || vistos.has(para)) continue
      vistos.add(para)
      fila.push(para)
    }
  }
  return vistos
}

/**
 * Desenho executável. Duas perguntas, nesta ordem:
 *
 * 1. CONEXÃO (erro): o início liga em algo, nada fica solto, nada fica sem chegada,
 *    gateway tem saída — e, agora, o início ALCANÇA de fato o que desenhou. Grau de
 *    entrada/saída não bastava: um punhado de atividades ligadas entre si, mas longe
 *    do início, passava na checagem antiga e nunca executaria.
 * 2. CAMINHO ATÉ O FIM: toda atividade alcançada precisa levar ao evento de fim
 *    (PO, 30/10/2026 — antes, de 27/08, era só aviso). No desenho livre, uma etapa que
 *    não leva ao Fim costuma ser uma seta esquecida: impede ativar, nomeando a etapa.
 */
export function validarDesenho(nodes: NodeLike[], edges: EdgeLike[]): ProblemaAtivacao[] {
  const problemas: ProblemaAtivacao[] = []
  const starts = nodes.filter((n) => n.type === 'start')
  const ends = nodes.filter((n) => n.type === 'end')
  // Sem nó de início no recorte recebido (fragmento de teste; o editor sempre tem um),
  // "alcançável" é desconhecido — tratamos tudo como alcançável em vez de acusar o
  // desenho inteiro de inalcançável.
  const doInicio = starts.length
    ? alcancaveis(
        starts.map((n) => n.id),
        edges,
      )
    : new Set(nodes.map((n) => n.id))
  const chegamAoFim = alcancaveis(
    ends.map((n) => n.id),
    edges,
    true,
  )
  /** Nós já culpados por conexão — não repetimos o mesmo nó com outra frase. */
  const jaCulpado = new Set<string>()

  for (const n of nodes) {
    const tem = {
      saida: edges.some((e) => e.from === n.id),
      chegada: edges.some((e) => e.to === n.id),
    }
    if (n.type === 'start') {
      if (!tem.saida)
        problemas.push({
          tipo: 'inicio-desligado',
          nodeId: n.id,
          mensagem:
            'O evento de início não está ligado a nada. Arraste uma seta dele até a primeira atividade.',
        })
      continue
    }
    if (n.type === 'end') continue // o fim é avaliado por CAMINHO, logo abaixo
    if (!tem.saida && !tem.chegada) {
      jaCulpado.add(n.id)
      problemas.push({
        tipo: 'solto',
        nodeId: n.id,
        rotulo: nomeCurto(n),
        mensagem: `${rotuloLongo(n)} está solta no desenho — nenhuma seta chega ou sai dela. Ligue-a ao fluxo ou exclua-a.`,
      })
      continue
    }
    if (!tem.chegada) {
      jaCulpado.add(n.id)
      problemas.push({
        tipo: 'sem-chegada',
        nodeId: n.id,
        rotulo: nomeCurto(n),
        mensagem: `${rotuloLongo(n)} está desconectada do fluxo — nenhuma seta chega até ela. Ligue uma etapa anterior a ela ou exclua-a.`,
      })
    } else if (!doInicio.has(n.id)) {
      // Tem seta chegando, mas vinda de outro pedaço que o início também não alcança:
      // um bloco inteiro desenhado longe do fluxo. Nunca executa.
      jaCulpado.add(n.id)
      problemas.push({
        tipo: 'inalcancavel-do-inicio',
        nodeId: n.id,
        rotulo: nomeCurto(n),
        mensagem: `${rotuloLongo(n)} nunca será executada: não existe caminho do início até ela. Ligue-a ao fluxo que sai do início ou exclua-a.`,
      })
    }
    if (
      !tem.saida &&
      (n.type === 'exclusiveGateway' ||
        n.type === 'parallelGateway' ||
        n.type === 'inclusiveGateway')
    ) {
      jaCulpado.add(n.id)
      problemas.push({
        tipo: 'gateway-sem-saida',
        nodeId: n.id,
        rotulo: nomeCurto(n),
        mensagem: `${rotuloLongo(n)} não tem nenhuma saída. Ligue-a aos caminhos que ela deve abrir.`,
      })
    }
  }

  // Executa, mas não termina o processo: IMPEDE ativar (PO, 30/10/2026 — desenho livre:
  // no desenho, uma etapa que não leva ao Fim costuma ser uma seta esquecida). Exceção (PO,
  // 08/11/2026): depois de um "ao mesmo tempo" que chega ao Fim, é uma linha paralela. Fica
  // como aviso, para a seta esquecida continuar visível.
  const aberturas = nodes.filter(
    (n) =>
      n.type === 'parallelGateway' &&
      chegamAoFim.has(n.id) &&
      edges.filter((e) => e.from === n.id).length >= 2,
  )
  const depoisDeAbertura = alcancaveis(
    aberturas.map((n) => n.id),
    edges,
  )
  for (const n of nodes) {
    if (n.type === 'start' || n.type === 'end') continue
    if (jaCulpado.has(n.id) || !doInicio.has(n.id) || chegamAoFim.has(n.id)) continue
    const semSaida = !edges.some((e) => e.from === n.id)
    if (depoisDeAbertura.has(n.id)) {
      if (semSaida)
        problemas.push({
          tipo: 'linha-paralela',
          severidade: 'aviso',
          nodeId: n.id,
          rotulo: nomeCurto(n),
          mensagem: `${rotuloLongo(n)} é o fim de uma linha paralela: quando ela terminar, só essa linha acaba, e o processo espera por ela antes de encerrar. Se faltou uma seta, ligue-a ao próximo passo.`,
        })
      continue
    }
    problemas.push(
      semSaida
        ? {
            tipo: 'sem-saida',
            nodeId: n.id,
            rotulo: nomeCurto(n),
            mensagem: `${rotuloLongo(n)} será executada, mas o processo não termina por ela: ela não leva a lugar nenhum. Se ela deve encerrar o processo, ligue-a ao evento de fim.`,
          }
        : {
            tipo: 'nao-alcanca-fim',
            nodeId: n.id,
            rotulo: nomeCurto(n),
            mensagem: `${rotuloLongo(n)} será executada, mas nenhum caminho a partir dela chega ao evento de fim — o processo não termina por esse lado.`,
          },
    )
  }

  // ── junção paralela que nunca sincroniza ────────────────────────────────────
  // A junção só dispara quando TODOS os ramos que entram nela chegam. Se um deles
  // vem de um trecho que o início não alcança, ela espera para sempre: o processo
  // trava ali, sem tarefa em aberto e sem ninguém para agir.
  for (const n of nodes) {
    if (n.type !== 'parallelGateway') continue
    const entradas = edges.filter((e) => e.to === n.id)
    if (entradas.length < 2 || !doInicio.has(n.id)) continue
    const mortos = entradas.filter((e) => !doInicio.has(e.from))
    if (!mortos.length) continue
    problemas.push({
      tipo: 'juncao-travada',
      nodeId: n.id,
      rotulo: nomeCurto(n),
      mensagem: `${rotuloLongo(n)} espera ${entradas.length} caminhos, mas ${mortos.length === 1 ? 'um deles vem' : `${mortos.length} deles vêm`} de um trecho que o início nunca alcança — o processo travaria aí para sempre. Ligue esse trecho ao fluxo ou remova a seta que entra na junção.`,
    })
  }

  // ── caminho até o fim ───────────────────────────────────────────────────────
  // Por último de propósito: é um problema do DESENHO INTEIRO, não de um nó. Vindo
  // depois, a lista abre pelos nós culpados — que é onde a pessoa vai clicar.
  if (!ends.some((e) => doInicio.has(e.id))) {
    problemas.push({
      tipo: 'fim-inalcancavel',
      nodeId: ends[0]?.id,
      mensagem:
        ends.length === 0
          ? 'O desenho não tem evento de fim — o processo nunca terminaria. Adicione um fim e ligue a última atividade a ele.'
          : 'Nenhum caminho do início chega ao evento de fim — o processo nunca terminaria. Ligue ao fim pelo menos um dos caminhos que saem do início.',
    })
  }

  return problemas
}

/**
 * Decisões completas: um losango com 2+ saídas precisa de exatamente UM caminho
 * "caso contrário" (sem filtros) e de filtros em todos os outros — sem isso o motor
 * escolheria um caminho por acidente de ordem.
 */
export function validarDecisoes(nodes: NodeLike[], edges: EdgeLike[]): ProblemaAtivacao[] {
  const problemas: ProblemaAtivacao[] = []
  for (const n of nodes) {
    if (n.type !== 'exclusiveGateway') continue
    const saidas = edges.filter((e) => e.from === n.id)
    if (saidas.length < 2) continue
    const nome = n.name?.trim() ? `"${n.name.trim()}"` : 'sem nome'
    // O "caso contrário" é DERIVADO: é a saída SEM FILTROS. Não se olha a marca
    // `isDefault` — ela é consequência, não causa. Olhar a marca fazia a ativação
    // recusar desenho certo (losango que o usuário nunca abriu no modal nasce sem
    // marca) com uma frase que mandava fazer o que já estava feito.
    const semFiltro = saidas.filter((s) => !s.condition?.trim())
    if (semFiltro.length === 0) {
      problemas.push({
        tipo: 'decisao-sem-padrao',
        nodeId: n.id,
        rotulo: nomeCurto(n),
        mensagem: `A decisão ${nome} não tem o caminho "caso contrário": deixe exatamente uma saída sem filtros — é por ela que o processo segue quando nenhum filtro casa.`,
      })
      continue
    }
    if (semFiltro.length > 1) {
      problemas.push({
        tipo: 'decisao-multipadrao',
        nodeId: n.id,
        rotulo: nomeCurto(n),
        mensagem: `A decisão ${nome} tem ${semFiltro.length} caminhos sem filtros — o processo não saberia por qual seguir. Monte os filtros de todos menos um: o que ficar sem filtros é o "caso contrário".`,
      })
    }
  }
  return problemas
}

/**
 * A tela da atividade tem que servir ao que a atividade FAZ. Uma etapa que cria ou
 * edita apontando para uma tela em SOMENTE CONSULTA é um beco: o executor abre o
 * formulário, não consegue mexer em nada e a etapa nunca sai do lugar. Consultar
 * (entityMode VIEW) numa tela dessas é legítimo — é exatamente o par certo.
 *
 * A trava campo a campo NÃO entra aqui de propósito: travar alguns campos numa etapa
 * é o uso normal do recurso. Só o "tudo travado" impede o trabalho.
 */
export function validarTelasDasAtividades(
  steps: Array<{
    stepId?: string
    stepName?: string
    screenRef?: string
    entityMode?: string
    extraScreens?: Array<{ screenRef: string; mode?: string }>
  }>,
  telas: Array<{ id: string; name?: string; readOnly?: boolean }>,
): ProblemaAtivacao[] {
  const porId = new Map(telas.map((t) => [t.id, t]))
  const problemas: ProblemaAtivacao[] = []
  for (const s of steps) {
    if (!s.screenRef) continue
    const modo = s.entityMode ?? 'CREATE'
    if (modo === 'VIEW') continue
    const quem = s.stepName?.trim() ? `A atividade "${s.stepName.trim()}"` : 'Uma atividade'
    const rotulo = s.stepName?.trim() ? `"${s.stepName.trim()}"` : '(sem nome)'
    const tela = porId.get(s.screenRef)
    if (tela?.readOnly) {
      const verbo = modo === 'CREATE' ? 'criar' : 'editar'
      const nomeTela = tela.name?.trim() ? `"${tela.name.trim()}"` : 'escolhida'
      problemas.push({
        tipo: 'tela-so-consulta',
        nodeId: s.stepId,
        rotulo,
        mensagem: `${quem} precisa ${verbo} o registro, mas a tela ${nomeTela} é somente consulta — ninguém conseguiria preencher. Escolha outra tela na atividade, ou tire o "somente consulta" dela em Personalização de Telas.`,
      })
    }
    /* Aba ADICIONAL marcada para editar numa tela somente consulta: a mesma armadilha,
       só que dentro de uma aba — a pessoa abriria a aba para alterar e nada mexeria. */
    for (const extra of s.extraScreens ?? []) {
      if ((extra.mode ?? 'EDIT') !== 'EDIT') continue
      const t = porId.get(extra.screenRef)
      if (!t?.readOnly) continue
      const nome = t.name?.trim() ? `"${t.name.trim()}"` : 'adicional'
      problemas.push({
        tipo: 'tela-so-consulta',
        nodeId: s.stepId,
        rotulo,
        mensagem: `${quem} tem a aba ${nome} marcada para editar, mas essa tela é somente consulta — nada nela poderia ser alterado. Marque a aba como "Consultar", ou tire o "somente consulta" da tela em Personalização de Telas.`,
      })
    }
  }
  return problemas
}

/**
 * A etapa que EDITA ou CONSULTA trabalha sobre o registro do PROCESSO — o contrato (ou o
 * parceiro) que uma etapa anterior criou. O editor não pergunta mais "qual" (pedido do PO,
 * 13/09/2026), então precisa existir ANTES dela no fluxo quem produza esse registro: uma
 * atividade que o cria por tela, ou uma ação automática cujo conector devolve o id.
 * Sem isso, em execução a etapa abre sem nada para mostrar.
 *
 * AVISO, não erro: o registro pode chegar por um caminho que o desenho não mostra (uma
 * variável preenchida na partida, por exemplo). O desenhista fica sabendo; a ativação segue.
 */
export function validarOrigemDoRegistro(
  edges: EdgeLike[],
  steps: Array<{
    stepId?: string
    stepName?: string
    screenRef?: string
    screenSubject?: string
    entityMode?: string
    produz?: string[]
    /** 'escolha': uma decisão que testa campos do registro (id = id do bloco/losango) */
    tipoItem?: 'atividade' | 'escolha'
  }>,
  /** variáveis que o processo já tem na PARTIDA (Aditivo/Encerramento nascem com `contratoId`) */
  iniciais: readonly string[] = [],
): ProblemaAtivacao[] {
  const varDoAssunto = (assunto?: string) => (assunto === 'CONTRATO' ? 'contratoId' : 'partnerId')
  const entrada = new Map<string, string[]>()
  for (const e of edges) {
    if (!e.to) continue
    entrada.set(e.to, [...(entrada.get(e.to) ?? []), e.from])
  }
  const antesDe = (id: string): Set<string> => {
    const vistos = new Set<string>()
    const fila = [...(entrada.get(id) ?? [])]
    while (fila.length) {
      const n = fila.pop() as string
      if (vistos.has(n)) continue
      vistos.add(n)
      fila.push(...(entrada.get(n) ?? []))
    }
    vistos.delete(id) // num laço a etapa alcança a si mesma — ela não é a própria origem
    return vistos
  }
  const porId = new Map(steps.filter((s) => s.stepId).map((s) => [s.stepId as string, s]))
  const produz = (s: (typeof steps)[number]): Set<string> => {
    const out = new Set(s.produz ?? [])
    if (s.screenRef && (s.entityMode ?? 'CREATE') === 'CREATE')
      out.add(varDoAssunto(s.screenSubject))
    return out
  }

  const problemas: ProblemaAtivacao[] = []
  for (const s of steps) {
    const escolha = s.tipoItem === 'escolha'
    if (!s.stepId || (!s.screenRef && !escolha)) continue
    const modo = escolha ? 'VIEW' : (s.entityMode ?? 'CREATE')
    if (modo === 'CREATE') continue
    const alvo = varDoAssunto(s.screenSubject)
    if (iniciais.includes(alvo)) continue
    const temOrigem = [...antesDe(s.stepId)].some((id) => {
      const p = porId.get(id)
      return !!p && produz(p).has(alvo)
    })
    if (temOrigem) continue
    const ent = s.screenSubject === 'CONTRATO' ? 'contrato' : 'parceiro'
    const nome = s.stepName?.trim()
    /* A escolha testa o valor do registro NO MOMENTO da decisão: sem quem o crie antes, os
       campos chegam vazios e nenhuma condição casa — o processo seguiria sempre pelo caso
       contrário, sem erro nenhum que avise. */
    const mensagem = escolha
      ? `${nome ? `A escolha "${nome}"` : 'Uma escolha sem pergunta'} testa campos do ${ent}, mas nenhuma atividade antes dela cria um ${ent} — em execução ela seguiria sempre pelo caso contrário. Coloque antes uma atividade que crie o ${ent}.`
      : `${nome ? `A atividade "${nome}"` : 'Uma atividade'} ${modo === 'VIEW' ? 'consulta' : 'edita'} o ${ent} do processo, mas nenhuma atividade antes dela cria um ${ent} — em execução ela abriria sem ${ent}. Coloque antes uma atividade que crie o ${ent}.`
    problemas.push({
      tipo: 'registro-sem-origem',
      severidade: 'aviso',
      nodeId: s.stepId,
      rotulo: nome ? `"${nome}"` : '(sem nome)',
      mensagem,
    })
  }
  return problemas
}

/** Papel do catálogo, no formato que a guarda do executor precisa. */
export interface PapelDoCatalogo {
  id: string
  label: string
  origem?: string
  referencia?: string
  active?: boolean
}

/** Sentinela do executor "Da variável" = o próprio contrato do processo (espelha @nxt/types). */
const CONTRATO_DO_PROCESSO = '@contrato'

/** O stakeholder (papel de ENTIDADE das partes do contrato) serve ao papel de PESSOA do
 *  executor? Unidade com Unidade; Empresa (e Parceiro) com "Empresas do grupo + Parceiros";
 *  Contrato só com o próprio contrato do processo. */
export function stakeholderCombina(
  entityType: string,
  stakeholder: string,
  papeis: readonly PapelDoCatalogo[],
): boolean {
  if (stakeholder === CONTRATO_DO_PROCESSO) return entityType === 'CONTRATO'
  const st = papeis.find((p) => p.id === stakeholder)
  if (!st || (st.referencia ?? 'ENTIDADE') !== 'ENTIDADE') return false
  const origem = st.origem ?? 'EMPRESA_PARCEIRO'
  if (origem === 'UNIDADE') return entityType === 'UNIDADE'
  return entityType === 'EMPRESA' || entityType === 'PARCEIRO'
}

/**
 * Executor "Da variável" pelo CONTRATO do processo (pedido do PO, 04/10/2026): a tarefa vai
 * para quem ocupa o papel de pessoa na entidade que está no contrato como o stakeholder
 * escolhido (ex.: Solicitante da Unidade contratante). Três coisas impedem a ativação:
 *  - "da variável" sem dizer qual stakeholder;
 *  - stakeholder que não combina com o papel (nunca acharia ninguém);
 *  - nenhum contrato no processo até ali (nem na partida, nem criado por etapa anterior).
 * Variável técnica antiga (`entityVar`) segue valendo como antes — não é acusada.
 */
export function validarExecutores(
  edges: EdgeLike[],
  steps: Array<{
    stepId?: string
    stepName?: string
    executor?: {
      papelId?: string
      entityType?: string
      mode?: string
      entityVar?: string
      stakeholder?: string
    } | null
    screenRef?: string
    screenSubject?: string
    entityMode?: string
    produz?: string[]
  }>,
  papeis: readonly PapelDoCatalogo[],
  iniciais: readonly string[] = [],
): ProblemaAtivacao[] {
  const entrada = new Map<string, string[]>()
  for (const e of edges) if (e.to) entrada.set(e.to, [...(entrada.get(e.to) ?? []), e.from])
  const antesDe = (id: string): Set<string> => {
    const vistos = new Set<string>()
    const fila = [...(entrada.get(id) ?? [])]
    while (fila.length) {
      const n = fila.pop() as string
      if (vistos.has(n)) continue
      vistos.add(n)
      fila.push(...(entrada.get(n) ?? []))
    }
    vistos.delete(id)
    return vistos
  }
  const porId = new Map(steps.filter((s) => s.stepId).map((s) => [s.stepId as string, s]))
  const criaContrato = (s: (typeof steps)[number]) =>
    (s.produz ?? []).includes('contratoId') ||
    (!!s.screenRef && (s.entityMode ?? 'CREATE') === 'CREATE' && s.screenSubject === 'CONTRATO')

  const problemas: ProblemaAtivacao[] = []
  for (const s of steps) {
    const ex = s.executor
    if (
      !s.stepId ||
      !ex?.papelId ||
      ex.mode !== 'VARIAVEL' ||
      ex.entityType === 'ORG' ||
      ex.entityVar
    )
      continue
    const nome = s.stepName?.trim()
    const quem = nome ? `A atividade "${nome}"` : 'Uma atividade'
    const rotulo = nome ? `"${nome}"` : '(sem nome)'
    const papel = papeis.find((p) => p.id === ex.papelId)?.label ?? 'o papel'
    if (!ex.stakeholder) {
      problemas.push({
        tipo: 'executor-sem-stakeholder',
        nodeId: s.stepId,
        rotulo,
        mensagem: `${quem} busca o executor "da variável", mas não diz de qual parte do contrato. Escolha o stakeholder em Quem executa.`,
      })
      continue
    }
    if (!stakeholderCombina(ex.entityType ?? '', ex.stakeholder, papeis)) {
      const st = papeis.find((p) => p.id === ex.stakeholder)?.label
      problemas.push({
        tipo: 'executor-incompativel',
        nodeId: s.stepId,
        rotulo,
        mensagem: st
          ? `${quem} procura "${papel}" na parte "${st}" do contrato, mas os dois não combinam — nunca acharia ninguém. Escolha outro stakeholder em Quem executa.`
          : `${quem} aponta para um stakeholder que não existe mais no catálogo de papéis. Escolha outro em Quem executa.`,
      })
      continue
    }
    const temContrato =
      iniciais.includes('contratoId') ||
      [...antesDe(s.stepId)].some((id) => {
        const p = porId.get(id)
        return !!p && criaContrato(p)
      })
    if (!temContrato)
      problemas.push({
        tipo: 'executor-sem-contrato',
        nodeId: s.stepId,
        rotulo,
        mensagem: `${quem} procura o executor no contrato do processo, mas nesse ponto o processo ainda não tem contrato: nenhuma atividade antes dela o cria. Coloque antes uma atividade que crie o contrato — ou use um workflow de Aditivo ou Encerramento, que nasce de um contrato.`,
      })
  }
  return problemas
}

/** Executor "Quem iniciou o processo" (espelha @nxt/types). */
const QUEM_INICIOU = '@iniciador'

/**
 * Quem pode INICIAR o workflow (PO, 04/10/2026). Erros: restringir sem nenhuma regra; regra com
 * papel que não é de pessoa, que sumiu, ou stakeholder que não combina com o papel; stakeholder num
 * workflow que não trabalha com contrato. AVISO: a 1ª atividade é de "Quem iniciou" e qualquer
 * usuário pode iniciar — aí qualquer um a executaria.
 */
export function validarQuemInicia(
  cfg:
    | {
        modo: 'TODOS' | 'PAPEIS'
        regras: Array<{
          papelId: string
          entityType: string
          entityId?: string
          stakeholder?: string
        }>
      }
    | null
    | undefined,
  papeis: readonly PapelDoCatalogo[],
  opts: {
    kind?: string | null
    primeiraAtividade?: {
      stepId?: string
      stepName?: string
      executor?: { papelId?: string } | null
    } | null
  } = {},
): ProblemaAtivacao[] {
  const problemas: ProblemaAtivacao[] = []
  const restrito = cfg?.modo === 'PAPEIS'
  if (restrito && !cfg!.regras.length) {
    problemas.push({
      tipo: 'quem-inicia-vazio',
      mensagem:
        '“Quem inicia” está restrito a papéis, mas nenhum papel foi escolhido — ninguém conseguiria iniciar. Escolha ao menos um papel ou volte para “qualquer usuário”.',
    })
  }
  const comContrato = ['CONTRATO', 'ADITIVO', 'DISTRATO'].includes(opts.kind ?? '')
  if (restrito)
    for (const r of cfg!.regras) {
      const p = papeis.find((x) => x.id === r.papelId)
      const nome = p?.label ? `“${p.label}”` : 'Uma regra'
      if (!p || (p.referencia ?? 'ENTIDADE') !== 'PESSOA') {
        problemas.push({
          tipo: 'quem-inicia-invalido',
          mensagem: `${nome} em “Quem inicia” não é um papel de pessoa (ou foi removido do catálogo). Escolha outro.`,
        })
      } else if (r.stakeholder && !comContrato) {
        problemas.push({
          tipo: 'quem-inicia-invalido',
          mensagem: `${nome} em “Quem inicia” depende de uma parte do contrato, mas este workflow não trabalha com contrato. Use “em qualquer” ou uma entidade fixa.`,
        })
      } else if (r.stakeholder === CONTRATO_DO_PROCESSO && opts.kind === 'CONTRATO') {
        problemas.push({
          tipo: 'quem-inicia-invalido',
          mensagem: `${nome} “do contrato” em “Quem inicia” só serve a Aditivo e Encerramento: num contrato novo ninguém ocupa esse papel ainda. Use “em qualquer” ou uma entidade fixa.`,
        })
      } else if (r.stakeholder && !stakeholderCombina(r.entityType, r.stakeholder, papeis)) {
        problemas.push({
          tipo: 'quem-inicia-invalido',
          mensagem: `${nome} em “Quem inicia” aponta para uma parte do contrato que não combina com o papel — ninguém conseguiria iniciar.`,
        })
      }
    }
  const pa = opts.primeiraAtividade
  if (pa?.executor?.papelId === QUEM_INICIOU && !restrito) {
    const nome = pa.stepName?.trim()
    problemas.push({
      tipo: 'iniciador-sem-regra',
      severidade: 'aviso',
      nodeId: pa.stepId,
      rotulo: nome ? `"${nome}"` : '(sem nome)',
      mensagem: `${nome ? `A atividade "${nome}"` : 'A primeira atividade'} é de “Quem iniciou o processo”, e qualquer usuário pode iniciar este workflow — então qualquer um a executaria. Se não é isso, restrinja “Quem inicia”.`,
    })
  }
  return problemas
}

/**
 * Atividades completas (política do produto): toda tarefa do usuário precisa de
 * nome, executor (papel) e prazo. Um problema POR atividade, dizendo o que falta.
 */
export type FaltaDaAtividade = 'nome' | 'quem faz' | 'prazo'
type PassoComFaltas = {
  stepName?: string
  executor?: { papelId?: string } | null
  slaBusinessDays?: number
  slaBusinessHours?: number
  slaBusinessMinutes?: number
}

/** O que falta a uma tarefa do usuário para ativar (fonte única: a ativação e o Roteiro). */
export function faltasDaAtividade(s: PassoComFaltas): FaltaDaAtividade[] {
  const faltas: FaltaDaAtividade[] = []
  if (!s.stepName?.trim()) faltas.push('nome')
  if (!s.executor?.papelId) faltas.push('quem faz')
  const temPrazo =
    (s.slaBusinessDays ?? 0) > 0 || (s.slaBusinessHours ?? 0) > 0 || (s.slaBusinessMinutes ?? 0) > 0
  if (!temPrazo) faltas.push('prazo')
  return faltas
}

export function validarAtividades(
  steps: Array<PassoComFaltas & { stepId?: string }>,
): ProblemaAtivacao[] {
  const problemas: ProblemaAtivacao[] = []
  for (const s of steps) {
    const faltas = faltasDaAtividade(s).map((f) => (f === 'quem faz' ? 'executor (papel)' : f))
    if (!faltas.length) continue
    const lista =
      faltas.length === 1
        ? faltas[0]
        : `${faltas.slice(0, -1).join(', ')} e ${faltas[faltas.length - 1]}`
    const quem = s.stepName?.trim() ? `A atividade "${s.stepName.trim()}"` : 'Uma atividade'
    problemas.push({
      tipo: 'atividade-incompleta',
      nodeId: s.stepId,
      rotulo: `${s.stepName?.trim() ? `"${s.stepName.trim()}"` : '(sem nome)'} — sem ${lista}`,
      mensagem: `${quem} está sem ${lista}. Clique nela e complete a configuração.`,
    })
  }
  return problemas
}

/* ── Agregação: muitos problemas viram POUCOS blocos escaneáveis ───────────── */

/** Cabeçalho agregado por tipo: prefixo com contagem + instrução dita UMA vez.
 *  `null` = problema singular por natureza (usa a própria mensagem). */
const AGREGADO: Record<ProblemaAtivacao['tipo'], { plural: string; instrucao: string } | null> = {
  'inicio-desligado': null,
  'fim-inalcancavel': null,
  'sem-saida': {
    plural: 'atividades serão executadas sem terminar o processo',
    instrucao:
      'Elas não levam a lugar nenhum — ligue-as ao evento de fim se devem encerrar o processo.',
  },
  'gateway-sem-saida': {
    plural: 'decisões não têm nenhuma saída',
    instrucao: 'Ligue cada uma aos caminhos que ela deve abrir.',
  },
  solto: {
    plural: 'atividades estão soltas no desenho',
    instrucao: 'Ligue-as ao fluxo ou exclua-as.',
  },
  'sem-chegada': {
    plural: 'atividades estão desconectadas do fluxo (nenhuma seta chega até elas)',
    instrucao: 'Ligue uma etapa anterior a cada uma ou exclua-as.',
  },
  'decisao-sem-padrao': {
    plural: 'decisões estão sem o caminho "caso contrário"',
    instrucao:
      'Em cada uma, deixe exatamente uma saída sem filtros — é por ela que o processo segue quando nenhum filtro casa.',
  },
  'decisao-multipadrao': {
    plural: 'decisões têm mais de um caminho sem filtros',
    instrucao:
      'Em cada uma, monte os filtros de todos menos um — o que ficar sem filtros é o "caso contrário".',
  },
  'atividade-incompleta': {
    plural: 'atividades com configuração incompleta',
    instrucao: 'Clique em cada uma e complete.',
  },
  'tela-so-consulta': {
    plural: 'atividades preenchem uma tela que é somente consulta',
    instrucao:
      'Em cada uma, escolha outra tela — ou tire o "somente consulta" da tela, em Personalização de Telas.',
  },
  'nao-alcanca-fim': {
    plural: 'atividades serão executadas sem terminar o processo',
    instrucao:
      'Nenhum caminho a partir delas chega ao evento de fim — ligue-as ao fim se elas devem encerrar o processo.',
  },
  'inalcancavel-do-inicio': {
    plural: 'atividades nunca serão executadas (o início não chega até elas)',
    instrucao: 'Ligue-as ao fluxo que sai do início ou exclua-as.',
  },
  // aviso: nunca entra na mensagem de recusa
  'linha-paralela': null,
  'juncao-travada': {
    plural: 'junções esperam por caminhos que o início nunca alcança',
    instrucao:
      'O processo travaria nelas: ligue esses trechos ao fluxo ou remova as setas que entram na junção.',
  },
  // blocos: cada frase já nomeia o bloco e o caminho — agrupar apagaria o "qual"
  'escolha-sem-caminho': null,
  'todos-com-saida': null,
  'senao-descontinuado': null,
  'caminho-sem-condicao': null,
  'paralelo-com-um-caminho': null,
  'saida-dentro-de-paralelo': null,
  'volta-invalida': null,
  'trecho-inalcancavel': null,
  'executor-sem-stakeholder': {
    plural: 'atividades buscam o executor "da variável" sem dizer o stakeholder',
    instrucao: 'Em cada uma, escolha a parte do contrato em Quem executa.',
  },
  'executor-incompativel': {
    plural: 'atividades combinam papel e stakeholder que nunca achariam ninguém',
    instrucao: 'Em cada uma, escolha outro stakeholder em Quem executa.',
  },
  'executor-sem-contrato': {
    plural: 'atividades procuram o executor num contrato que o processo ainda não tem',
    instrucao:
      'Coloque antes delas uma atividade que crie o contrato — ou use um workflow de Aditivo ou Encerramento.',
  },
  'executor-sem-entidade': {
    plural: 'atividades têm papel de unidade/empresa sem dizer qual',
    instrucao: 'Em cada uma, escolha a unidade (ou empresa) em Quem executa.',
  },
  // cada frase diz papel E lugar — agrupar apagaria onde atribuir
  'executor-vago': null,
  'quem-inicia-vazio': null,
  'quem-inicia-invalido': null,
  // aviso: nunca entra na mensagem de recusa
  'registro-sem-origem': null,
  'iniciador-sem-regra': null,
  // cada frase nomeia a forma e o que ela é
  'ainda-nao-executa': null,
  // cada frase diz o campo E a escolha — agrupar apagaria qual campo marcar
  'filtro-sem-obrigatorio': null,
}

/** `"A", "B" (3) e "C"` — repetições ganham contagem em vez de repetir a linha. */
function listarNomes(rotulos: string[]): string {
  const contagem = new Map<string, number>()
  for (const r of rotulos) contagem.set(r, (contagem.get(r) ?? 0) + 1)
  const itens = [...contagem.entries()].map(([r, n]) => (n > 1 ? `${r} (${n})` : r))
  return itens.length === 1
    ? itens[0]
    : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`
}

/**
 * Mensagem única para o diálogo: 1 problema vai direto; vários são AGRUPADOS por
 * tipo — um bloco por tipo, com os nomes juntos e a instrução dita uma vez.
 * Só entra o que IMPEDE a ativação: aviso não vira recusa.
 */
export function formatarProblemas(entrada: ProblemaAtivacao[]): string {
  const problemas = bloqueantes(entrada)
  if (problemas.length === 0) return ''
  if (problemas.length === 1) return problemas[0].mensagem
  const porTipo = new Map<ProblemaAtivacao['tipo'], ProblemaAtivacao[]>()
  for (const p of problemas) porTipo.set(p.tipo, [...(porTipo.get(p.tipo) ?? []), p])
  const blocos: string[] = []
  for (const [tipo, grupo] of porTipo) {
    const agg = AGREGADO[tipo]
    if (!agg || grupo.length === 1) {
      blocos.push(...grupo.map((p) => p.mensagem))
      continue
    }
    blocos.push(
      `${grupo.length} ${agg.plural}: ${listarNomes(grupo.map((p) => p.rotulo ?? '(sem nome)'))}. ${agg.instrucao}`,
    )
  }
  return `O workflow ainda não pode ser ativado. Ajuste os pontos abaixo e tente de novo:\n${blocos.map((b) => `• ${b}`).join('\n')}`
}

/**
 * Executor FIXO precisa de alguém de verdade (PO, 11/10/2026). Antes, papel de unidade sem a
 * unidade escolhida, ou papel que ninguém ocupa ali, fazia a tarefa nascer ABERTA — qualquer
 * usuário concluía. Agora a ativação recusa e diz onde atribuir. `ocupacao` vem da API (quem
 * ocupa o papel naquela entidade hoje); passo sem entrada nela não é conferido.
 * Executor "Da variável", "Quem iniciou" e papel da organização inteira ficam fora: os dois
 * primeiros têm regra própria, e o último é conferido pela mesma `ocupacao` com `onde`.
 */
export function validarExecutoresFixos(
  steps: Array<{
    stepId?: string
    stepName?: string
    executor?: { papelId?: string; entityType?: string; mode?: string; entityId?: string } | null
  }>,
  papeis: readonly PapelDoCatalogo[],
  ocupacao: ReadonlyMap<string, { pessoas: number; onde: string }>,
): ProblemaAtivacao[] {
  const problemas: ProblemaAtivacao[] = []
  for (const s of steps) {
    const ex = s.executor
    if (!s.stepId || !ex?.papelId || ex.papelId.startsWith('@') || ex.mode === 'VARIAVEL') continue
    const nome = s.stepName?.trim()
    const quem = nome ? `A atividade "${nome}"` : 'Uma atividade'
    const rotulo = nome ? `"${nome}"` : '(sem nome)'
    const papel = papeis.find((p) => p.id === ex.papelId)?.label ?? 'o papel escolhido'
    if (ex.entityType !== 'ORG' && !ex.entityId) {
      problemas.push({
        tipo: 'executor-sem-entidade',
        nodeId: s.stepId,
        rotulo,
        mensagem: `${quem} é de ${papel}, mas não diz em qual ${ENTIDADE_PT[ex.entityType ?? ''] ?? 'entidade'}. Escolha em Quem executa.`,
      })
      continue
    }
    const o = ocupacao.get(s.stepId)
    if (o && o.pessoas === 0) {
      problemas.push({
        tipo: 'executor-vago',
        nodeId: s.stepId,
        rotulo,
        mensagem: `${quem} é de ${papel} em ${o.onde}, mas ninguém ocupa esse papel lá. Atribua alguém em Estrutura organizacional (ou no cadastro) antes de ativar.`,
      })
    }
  }
  return problemas
}

const ENTIDADE_PT: Record<string, string> = {
  UNIDADE: 'unidade',
  EMPRESA: 'empresa do grupo',
  PARCEIRO: 'parceiro',
  CONTRATO: 'contrato',
}
