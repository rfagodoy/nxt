// ─── Form Schema (define campos coletados em cada step do processo) ──────────

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'currency'
  | 'date'
  | 'select'
  | 'multiselect'
  | 'checkbox'
  | 'file'
  | 'email'
  | 'phone'

export interface FormField {
  id: string
  name: string
  label: string
  type: FieldType
  required: boolean
  placeholder?: string
  options?: Array<{ label: string; value: string }> // para select/multiselect
  validation?: {
    min?: number
    max?: number
    pattern?: string
  }
}

export interface StepFormSchema {
  stepId: string
  stepName: string
  fields: FormField[]
  /** Tipo do quadro no Storyboard: atividade humana ('userTask') ou ação automática
   *  ('serviceTask'). Define o elemento BPMN gerado. Ausente = userTask (retrocompat). */
  stepType?: 'userTask' | 'serviceTask'
  /** Executor da atividade (papel). Alternativa às raias do BPMN; definido no
   *  painel "Atividade" do designer. Mesclado ao grafo na ativação. */
  role?: string
  /** Prazo/SLA da atividade em MINUTOS. LEGADO: designer BPMN coletava em horas.
   *  Mantido para retrocompat. Novos processos usam slaBusinessDays/Hours. */
  slaMinutes?: number
  /** Prazo em DIAS ÚTEIS (storyboard). Contado no calendário comercial da
   *  organização (expediente + feriados). Combinável com slaBusinessHours. */
  slaBusinessDays?: number
  /** Prazo em HORAS ÚTEIS (storyboard). Contado dentro do expediente. */
  slaBusinessHours?: number
  /** Prazo em MINUTOS ÚTEIS (storyboard). Contado dentro do expediente.
   *  O editor grava APENAS um dos três (dias|horas|minutos) — "prazo único + unidade". */
  slaBusinessMinutes?: number
  /** Instruções livres exibidas ao executor ao abrir a tarefa (storyboard). */
  instructions?: string
  /** Conector de domínio de uma atividade de serviço (ação automática). Ex.:
   *  'contracts.create', 'contracts.aditivo', 'contracts.distrato',
   *  'partners.create', 'partners.activate'. Mesclado ao grafo na ativação
   *  (vira node.connector, executado pelo motor no serviceTask). */
  connector?: string
  /** Mapa entrada-do-conector → variável-do-processo (nome de um campo coletado
   *  numa atividade anterior, ou saída de um conector anterior). Definido no
   *  designer; mesclado ao grafo na ativação (vira node.connectorInputs). Quando
   *  uma entrada não é mapeada, o backend usa a convenção de nome. */
  connectorInputs?: Record<string, string>
  /** Política de RETORNO da ação automática: o que acontece se o processo for
   *  devolvido atravessando este passo. BLOCK (padrão) impede; IDEMPOTENT libera;
   *  COMPENSATE libera e o backend roda a inversa (só p/ conectores compensáveis).
   *  Mesclado ao grafo na ativação (vira node.onReturn). */
  onReturn?: 'BLOCK' | 'IDEMPOTENT' | 'COMPENSATE'

  /** PARA ONDE esta atividade pode DEVOLVER (tarefa do usuário). Sem isto o motor
   *  oferece toda predecessora humana — num fluxo longo é oferecer dez destinos onde
   *  o desenho previa dois. 'NONE' tira o botão Retroceder desta etapa.
   *  ⚠️ Só ESTREITA: alvo bloqueado por ação automática segue bloqueado mesmo se
   *  escolhido aqui. Mesclado ao grafo na ativação (vira node.returnPolicy). */
  returnPolicy?: { mode: 'ANY' | 'SELECTED' | 'NONE'; nodeIds?: string[] }

  /** Executor por PAPEL (referência PESSOA) + ENTIDADE. Alternativa ao `role` de
   *  texto livre: o motor resolve papel+entidade → usuário(s) responsável(is) e
   *  roteia a tarefa. Mesclado ao grafo na ativação (vira node.executor). */
  executor?: {
    papelId: string
    entityType: string // EMPRESA | PARCEIRO | UNIDADE | CONTRATO | ORG
    mode: 'FIXA' | 'VARIAVEL'
    entityId?: string
    /** VARIAVEL técnica (legado): nome da variável do processo com o id da entidade. */
    entityVar?: string
    /** VARIAVEL pelo CONTRATO do processo (pedido do PO, 04/10/2026): id do papel de
     *  STAKEHOLDER (papel de entidade das Partes do contrato — ex.: "Unidade contratante").
     *  Em execução: a entidade que ocupa esse papel no contrato, já com as cessões dos
     *  aditivos ativos. `EXECUTOR_CONTRATO_DO_PROCESSO` = o próprio contrato do processo
     *  (papel de pessoa com origem Contrato). */
    stakeholder?: string
  }
  /** A etapa usa o executor da raia em que está desenhada (editor Bizagi). */
  executorDaRaia?: boolean

  /** Tela (Personalização de Telas) que serve de FORMULÁRIO desta atividade. Em vez de
   *  campos avulsos, o usuário preenche o cadastro completo DIRIGIDO por esta tela e a
   *  atividade CRIA ou EDITA a entidade real (Contrato/Parceiro). id de uma Screen.
   *  Mesclado ao grafo na ativação (vira node.formRef). */
  screenRef?: string
  /** Assunto da tela escolhida — deriva a entidade que a atividade cria/edita. */
  screenSubject?: 'CONTRATO' | 'FORNECEDOR'
  /** O que a atividade faz com a entidade:
   *  - CREATE: cria uma NOVA (o id vira variável do processo);
   *  - EDIT:   edita uma EXISTENTE (alvo por variável);
   *  - VIEW:   apenas CONSULTA uma existente — a tela abre em leitura, nada é gravado.
   *  VIEW existe para as etapas de análise/conferência/ciência, em que a pessoa
   *  precisa ver o cadastro inteiro para decidir, mas não deve alterá-lo. Sem ele, a
   *  única forma de mostrar o contrato numa aprovação era abrir em edição e confiar. */
  entityMode?: 'CREATE' | 'EDIT' | 'VIEW'
  /** @deprecated Ignorado desde 13/09/2026: EDIT e VIEW usam sempre o registro do processo
   *  (`contratoId`/`partnerId`, produzido por uma atividade anterior). Fica no tipo só
   *  porque desenhos antigos o gravaram. */
  entityVar?: string
  /** Campos da tela que ESTA atividade trava (ids de ScreenField). A trava da atividade
   *  só APERTA: o que a Tela já travou continua travado mesmo fora desta lista, e um id
   *  daqui nunca destrava nada. É como o solicitante edita o valor e o aprovador só o vê,
   *  sem duplicar a tela (a mesma tela = os mesmos valores gravados). */
  lockedFields?: string[]
  /** Telas ADICIONAIS do mesmo registro, mostradas na execução da tarefa junto com a
   *  principal (`screenRef`), uma embaixo da outra (PO, 22/11/2026). Mesmo assunto da
   *  principal; cada uma edita ou só consulta. Numa atividade de CONSULTA (entityMode VIEW)
   *  todas abrem em leitura. Os `lockedFields` valem para todas (são chaves de campo do tipo).
   *  `fechada`: a tela começa recolhida na execução (uma linha com o título). */
  extraScreens?: Array<{ screenRef: string; mode: 'EDIT' | 'VIEW'; fechada?: boolean }>
  /** Posição da tela principal entre as telas da tarefa (0 = primeira, o padrão). As
   *  adicionais seguem a ordem de `extraScreens` ao redor dela. */
  posicaoDaPrincipal?: number
  /** A tela principal começa recolhida na execução. */
  principalFechada?: boolean
  /** Ao concluir a tarefa, o contrato do processo é ATIVADO (vai para Vigente), depois de
   *  conferidos os obrigatórios de ativação (PO, 22/11/2026). Só vale em etapa que cria ou
   *  edita contrato. Sem a marca, o contrato segue como está. */
  ativaContratoAoConcluir?: boolean
}

// ─── Manifesto dos conectores de domínio (F5) ────────────────────────────────
// Fonte ÚNICA (front renderiza o mapeamento no designer; o backend resolve as
// entradas). A `key` de cada entrada é EXATAMENTE o nome de variável que o
// conector já lê por convenção — assim mapear é só re-ligar (retrocompatível).

export type ConnectorInputKind = 'ref' | 'money' | 'date' | 'text'

export interface ConnectorInput {
  /** Nome de variável que o conector espera (chave de convenção). */
  key: string
  label: string
  required?: boolean
  /** Dica de tipo (informativa, para a UI). `ref` = id de uma entidade. */
  kind?: ConnectorInputKind
  hint?: string
}

export interface ConnectorManifest {
  value: string
  label: string
  /** Entidade que a ação toca — só p/ agrupar/ilustrar no designer. */
  domain: 'contract' | 'partner'
  inputs: ConnectorInput[]
  /** Variáveis que o conector PRODUZ (viram disponíveis para conectores seguintes). */
  outputs: string[]
  /** Tem INVERSA definida no backend → pode receber onReturn=COMPENSATE (desfazer na
   *  devolução). Sem isto, só BLOCK/IDEMPOTENT fazem sentido para este conector. */
  compensable?: boolean
}

/* Catálogo de AÇÕES AUTOMÁTICAS oferecidas ao desenhista.
 *
 * ⚠️ `contracts.create` e `partners.create` NÃO estão aqui de propósito (decisão do PO,
 * 2026-08-01). Criar contrato/parceiro já é feito pela TELA numa tarefa de usuário
 * (`screenRef` + `entityMode: CREATE`), que valida, respeita campos personalizados e
 * mostra o cadastro inteiro. Ter as duas portas para o mesmo resultado confundia quem
 * desenha e criava duas regras diferentes de devolução para a mesma coisa.
 *
 * O que sobra aqui é o que NENHUM formulário faz: transições de estado sobre uma
 * entidade que já existe. Os dois conectores de criação seguem implementados no backend
 * (`instances.service.ts`) e declarados em `RETIRED_CONNECTORS` abaixo, para não quebrar
 * processos desenhados antes desta mudança — saíram da VITRINE, não do motor. */
export const CONNECTORS: ConnectorManifest[] = [
  {
    value: 'contracts.aditivo',
    label: 'Registrar aditivo',
    domain: 'contract',
    inputs: [
      {
        key: 'contratoId',
        label: 'Contrato-alvo',
        required: true,
        kind: 'ref',
        hint: 'id do contrato a aditar',
      },
      {
        key: 'aditivoAcrescimoValor',
        label: 'Acréscimo ao valor total',
        kind: 'money',
        hint: 'somado ao valor vigente',
      },
      { key: 'aditivoNovoTermino', label: 'Novo término (prorrogação)', kind: 'date' },
      { key: 'aditivoNovaParcela', label: 'Nova parcela (valor absoluto)', kind: 'money' },
      { key: 'aditivoNumero', label: 'Número do aditivo', kind: 'text' },
    ],
    outputs: ['aditivoId', 'contratoSituacao'],
    compensable: true, // inversa: remove o aditivo pelo id
  },
  {
    value: 'contracts.distrato',
    label: 'Registrar distrato (rescisão)',
    domain: 'contract',
    inputs: [
      { key: 'contratoId', label: 'Contrato-alvo', required: true, kind: 'ref' },
      { key: 'motivo', label: 'Motivo da rescisão', kind: 'text' },
    ],
    outputs: ['contratoSituacao'],
    compensable: true, // inversa: restaura a situação anterior
  },
]

/** APOSENTADOS: não aparecem mais para escolher, mas continuam válidos em processos
 *  desenhados antes. Ficam declarados para que o designer siga sabendo o RÓTULO e as
 *  SAÍDAS deles — sem isto, um processo legado perderia `contratoId` da lista de
 *  variáveis disponíveis e a etapa seguinte ficaria sem como apontar o alvo. */
export const RETIRED_CONNECTORS: ConnectorManifest[] = [
  {
    value: 'contracts.create',
    label: 'Criar contrato (aposentado — use uma tela)',
    domain: 'contract',
    inputs: [
      { key: 'titulo', label: 'Título', required: true, kind: 'text' },
      { key: 'tipo', label: 'Tipo (id da tabela)', kind: 'text' },
      { key: 'numero', label: 'Número (vazio = automático)', kind: 'text' },
      { key: 'natureza', label: 'Natureza', kind: 'text' },
      { key: 'descricao', label: 'Descrição', kind: 'text' },
      { key: 'valor', label: 'Valor total', kind: 'money' },
      { key: 'moeda', label: 'Moeda', kind: 'text' },
      { key: 'inicioVigencia', label: 'Início da vigência', kind: 'date' },
      { key: 'terminoVigencia', label: 'Término da vigência', kind: 'date' },
    ],
    outputs: ['contratoId', 'contratoNumero'],
  },
  {
    value: 'partners.create',
    label: 'Criar parceiro (aposentado — use uma tela)',
    domain: 'partner',
    inputs: [
      { key: 'razaoSocial', label: 'Razão social', required: true, kind: 'text' },
      { key: 'categoria', label: 'Categoria (PJ_BR/PF_BR/…)', kind: 'text' },
      { key: 'documento', label: 'Documento (CNPJ/CPF)', kind: 'text' },
      { key: 'nomeFantasia', label: 'Nome fantasia', kind: 'text' },
      { key: 'email', label: 'E-mail', kind: 'text' },
    ],
    outputs: ['partnerId', 'partnerStatus'],
  },
  /* Workflow não trata mais de parceiro (decisão do PO, 07/11/2026): ativar parceiro
     saiu da vitrine junto com as Telas de parceiro nas atividades. */
  {
    value: 'partners.activate',
    label: 'Ativar parceiro (aposentado)',
    domain: 'partner',
    inputs: [
      { key: 'partnerId', label: 'Parceiro-alvo', required: true, kind: 'ref' },
      { key: 'motivo', label: 'Motivo/observação', kind: 'text' },
    ],
    outputs: ['partnerStatus'],
    compensable: true, // inversa: restaura o status anterior
  },
]

/** Manifesto de um conector por valor — inclui os aposentados. Use SEMPRE isto para
 *  LER (rótulo, saídas, inversa); `CONNECTORS` é só o que se OFERECE para escolher. */
export const findConnector = (value?: string): ConnectorManifest | undefined =>
  CONNECTORS.find((c) => c.value === value) ?? RETIRED_CONNECTORS.find((c) => c.value === value)

/** Conector está aposentado? (o designer marca a escolha herdada em vez de escondê-la) */
export const isRetiredConnector = (value?: string): boolean =>
  RETIRED_CONNECTORS.some((c) => c.value === value)

/** Conector tem inversa? (fonte única p/ o designer oferecer COMPENSATE e o backend validar) */
export const isCompensable = (connector?: string): boolean =>
  !!findConnector(connector)?.compensable

/* ─── Condição ESTRUTURADA de uma saída de decisão (construtor do Storyboard) ───
   O motor continua lendo APENAS a string `condition` (expressão) — o spec é a fonte
   de autoria: o construtor gera a expressão a partir dele. Editar a expressão no
   modo avançado apaga o spec (texto livre vira a verdade). Campos de Tela de
   contrato são referenciados como `contrato.<fieldId>` (id estável; rótulo resolve
   ao vivo no editor — renomear o campo não quebra o workflow). */
export type CondOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte'
export interface EdgeConditionRule {
  campo: string
  op: CondOp
  valor: string
}
export interface EdgeConditionSpec {
  logic: 'AND' | 'OR'
  rules: EdgeConditionRule[]
}

/** Uma regra de QUEM PODE INICIAR o workflow (PO, 04/10/2026): papel de PESSOA e onde a
 *  pessoa o ocupa —
 *  - em QUALQUER entidade do tipo do papel (nem `entityId` nem `stakeholder`);
 *  - numa entidade FIXA (`entityId`);
 *  - na entidade que está no contrato como o `stakeholder` (papel de entidade, ex.: Unidade
 *    contratante). Em Aditivo/Encerramento confere no contrato escolhido; no Contrato novo basta
 *    ocupar o papel em alguma entidade — e a parte do contrato criado fica restrita a elas. */
export interface RegraDeInicio {
  papelId: string
  entityType: string
  entityId?: string
  stakeholder?: string
}

/** Quem pode iniciar: TODOS (padrão, como sempre foi) ou só quem atender a alguma regra.
 *  Administrador sempre pode (socorro). */
export interface QuemInicia {
  modo: 'TODOS' | 'PAPEIS'
  regras: RegraDeInicio[]
}

/** Executor "Quem iniciou o processo": a tarefa vai para quem clicou em "+ Novo processo". */
export const EXECUTOR_QUEM_INICIOU = '@iniciador'
/** Variável do processo com o id de quem o iniciou (gravada na partida). */
export const VAR_INICIADO_POR = '__iniciadoPor'

/** Raia do desenho BPMN: faixa horizontal nomeada, só visual. */
export interface RaiaDesenho {
  id: string
  nome: string
  altura: number
  executor?: StepFormSchema['executor']
}
/** Desenho BPMN do workflow (posição dos nós e raias). Só visual: não afeta o motor. */
export interface DesenhoBpmn {
  versao: 1
  posicoes: Record<string, { x: number; y: number }>
  raias: RaiaDesenho[]
}

/* ─── Desenho livre (v2, PO 30/10/2026) ─────────────────────────────────────────
   O DESENHO é a fonte da verdade: formas e setas como a pessoa desenhou. Os blocos
   (`FluxoBlocos`) são derivados dele por `desenhoParaBlocos` (workflow-core). */
export type TipoForma =
  | 'start'
  | 'end'
  | 'userTask'
  | 'serviceTask'
  | 'exclusiveGateway'
  | 'parallelGateway'
  | 'intermediateEvent'
  | 'subProcess'
  | 'eventGateway'
export type VarianteForma =
  | 'simples'
  | 'agendado'
  | 'evento'
  | 'usuario'
  | 'envio'
  | 'recebimento'
  | 'chamada'
  | 'embutido'
  | 'temporizador'
  | 'recebe'
  | 'envia'
  | 'erro'
  | 'cancela'
  | 'terminar'
export interface ConfigTemporizador {
  espera: 'prazo' | 'data'
  n: number
  unidade: 'diasUteis' | 'diasCorridos' | 'horasUteis'
  campoData?: 'vencimento' | 'assinatura' | 'inicioVigencia'
  sentido?: 'antes' | 'depois'
}
export interface ConfigSubprocesso {
  processId?: string
  versao: 'ativa' | 'fixa'
  versaoFixa?: number
  levarContrato: boolean
  campos: string[]
  esperar: boolean
}
export interface ConfigFim {
  motivo?: string
  codigo?: string
  avisarQuemIniciou?: boolean
}
export type ConfigForma =
  ConfigTemporizador | ConfigSubprocesso | ConfigFim | Record<string, string | number | boolean>
export interface FormaDesenho {
  id: string
  tipo: TipoForma
  nome?: string
  /** losango de Escolha que divide: "o primeiro que servir" / "todos os que servirem" */
  modo?: 'primeiro' | 'todos'
  pergunta?: string
  /** etapa vinculada: usa a configuração da etapa `vinculoDe` */
  vinculoDe?: string
  /** losango que JUNTA caminhos (marcado por `blocosParaDesenho`). Sem a marca, um losango de
   *  uma saída e uma entrada DIVIDE: é uma Escolha/Ao mesmo tempo de um caminho só. */
  junta?: true
  /** variação da forma (início agendado, envio de mensagem, fim com erro…) */
  variante?: VarianteForma
  config?: ConfigForma
}
export interface SetaDesenho {
  id: string
  de: string
  para: string
  /** só nas setas que saem de um losango de Escolha */
  condition?: string
  conditionSpec?: EdgeConditionSpec
  rotulo?: string
  /** o "Senão" antigo (caminho padrão) */
  padrao?: true
  /** Ponta livre (só visual): onde a seta sai da forma de origem. Ausente = automática. */
  saida?: PontaDaSeta
  /** Ponta livre (só visual): onde a seta chega na forma de destino. Ausente = automática. */
  entrada?: PontaDaSeta
}
/** Ponto do contorno de uma forma onde a seta encosta, na coordenada LÓGICA (horizontal; a
 *  vertical transpõe na tela). `t` vai de 0 a 1 ao longo do lado, a partir do topo/esquerda.
 *  No losango e no círculo, o ponto do lado da caixa é projetado no contorno a partir do centro. */
export interface PontaDaSeta {
  lado: 'cima' | 'direita' | 'baixo' | 'esquerda'
  t: number
}
export interface DesenhoV2 {
  versao: 2
  formas: FormaDesenho[]
  setas: SetaDesenho[]
  posicoes: Record<string, { x: number; y: number }>
  raias: RaiaDesenho[]
  /** orientação, fases, piscinas externas e fluxos de mensagem. Ausente = horizontal, sem nada disso. */
  layout?: LayoutDesenho
}
export interface LayoutDesenho {
  orientacao: 'horizontal' | 'vertical'
  larguraPiscina?: number
  fases: FaseDesenho[]
  piscinasExternas: PiscinaExterna[]
  fluxosMensagem: FluxoMensagem[]
  tamanhos: Record<string, { largura: number; altura: number }>
}
export interface FaseDesenho {
  id: string
  nome: string
  largura: number
  prazoDiasUteis?: number
}
export interface PiscinaExterna {
  id: string
  nome: string
  altura: number
  quem: 'contratada' | 'fixo' | 'orgao'
  canal: 'portal' | 'email'
}
/** `de`/`para`: id de forma ou de piscina externa */
export interface FluxoMensagem {
  id: string
  de: string
  para: string
  rotulo?: string
  /** pontas livres na forma (lógicas; ausente = automática). Na piscina externa não valem. */
  saida?: PontaDaSeta
  entrada?: PontaDaSeta
}

export interface ProcessFormSchema {
  steps: StepFormSchema[]
  /** Desenho BPMN do editor por blocos (posições e raias). Ausente = layout automático. */
  desenho?: DesenhoBpmn | DesenhoV2
  /** Quem pode iniciar este workflow. Ausente = qualquer usuário. */
  quemInicia?: QuemInicia
  /** Posições MANUAIS por id de nó (editor Storyboard). Quando presente para um nó,
   *  sobrepõe o auto-layout. Ausente/vazio = totalmente automático. Não afeta o motor
   *  (é só visual); persiste no formSchema. */
  positions?: Record<string, { x: number; y: number }>
  /** Posições manuais do modo VER POR RAIA. Separadas de `positions` porque os dois
   *  modos têm eixos diferentes — com raia o y é relativo à banda e o x começa depois
   *  da coluna de rótulos. Um mapa só faria o desenho pular ao alternar o modo. */
  positionsRaia?: Record<string, { x: number; y: number }>
  /** Ordem das RAIAS escolhida pelo usuário (rótulo do papel, de cima para baixo).
   *  Vence a ordem automática de aparição no fluxo. Chaves que deixaram de existir são
   *  ignoradas na leitura, e raias novas entram no fim. */
  laneOrder?: string[]
  /** Grafo do EDITOR (nós + arestas) preservado para reabrir sem depender do
   *  compileBpmn (que é estrito e quebra em rascunhos incompletos). É a fonte de
   *  verdade da AUTORIA; o bpmnXml é derivado dele para o motor. */
  graph?: {
    nodes: Array<{ id: string; type: string; name?: string }>
    edges: Array<{
      id: string
      from: string
      to: string
      condition?: string
      isDefault?: boolean
      label?: string
      conditionSpec?: EdgeConditionSpec
    }>
  }
  /** Fluxo em BLOCOS (editor desde 09/2026) — a fonte da autoria. `graph` e o bpmnXml
   *  são GERADOS dele a cada gravação. A forma completa (FluxoBlocos) mora em
   *  @nxt/workflow-core; aqui fica só o contorno, para este pacote não depender do motor. */
  blocos?: { versao: 1; inicioId: string; fimId: string; itens: unknown[] }
}

// ─── Module Schema (estrutura do módulo gerado) ──────────────────────────────

export interface ModuleColumn {
  id: string
  name: string
  label: string
  type: FieldType
  stepId: string
  showInList: boolean
  searchable: boolean
  sortable: boolean
}

export interface ModuleSchema {
  columns: ModuleColumn[]
}

// ─── API Response types ───────────────────────────────────────────────────────

export interface ApiResponse<T> {
  data: T
  message?: string
}

export interface PaginatedResponse<T> {
  data: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface ApiError {
  message: string
  statusCode: number
  errors?: Record<string, string[]>
}

// ─── Process types ────────────────────────────────────────────────────────────

export type ProcessStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED'
export type InstanceStatus = 'RUNNING' | 'COMPLETED' | 'CANCELLED' | 'ERROR'

/** Executor "Da variável" que aponta para o PRÓPRIO contrato do processo (papel de pessoa
 *  com origem Contrato, ex.: Gestor do contrato). */
export const EXECUTOR_CONTRATO_DO_PROCESSO = '@contrato'

/** Tipos de workflow aceitos. Todo workflow TEM tipo (decisão do PO, 07/11/2026): o
 *  "sem tipo" saiu, e o legado PARCEIRO não é mais oferecido — workflow não trata de
 *  parceiro. DISTRATO aparece na tela como "Encerramento". */
export const TIPOS_DE_WORKFLOW = ['CONTRATO', 'ADITIVO', 'DISTRATO'] as const
export type TipoDeWorkflowValor = (typeof TIPOS_DE_WORKFLOW)[number]
/** Tipo de um workflow novo, e o que um workflow antigo sem tipo passa a ter. */
export const TIPO_DE_WORKFLOW_PADRAO: TipoDeWorkflowValor = 'CONTRATO'
export const tipoDeWorkflowValido = (kind?: string | null): kind is TipoDeWorkflowValor =>
  (TIPOS_DE_WORKFLOW as readonly string[]).includes(kind ?? '')

/** Tipos de workflow que nascem DE um contrato existente: o contrato é escolhido ao
 *  iniciar e vira a variável `contratoId` desde a partida. */
export const KINDS_QUE_NASCEM_DE_CONTRATO = ['ADITIVO', 'DISTRATO'] as const
export const nasceDeContrato = (kind?: string | null): boolean =>
  (KINDS_QUE_NASCEM_DE_CONTRATO as readonly string[]).includes(kind ?? '')
