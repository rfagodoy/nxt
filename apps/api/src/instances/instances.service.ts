import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common'
import { randomUUID } from 'crypto'
import { PrismaService } from '../prisma.service'
import { WorkflowRolesService } from '../workflow-roles/workflow-roles.service'
import { canActOnTask } from './task-access'
import { formSchemaDaInstancia } from '../processes/definicao-congelada'
import { ResolvedorDeExecutor, type ExecutorResolvido } from './executor-resolver'
import { nasceDeContrato, VAR_INICIADO_POR, type StepFormSchema } from '@nxt/types'
import { fraseDosFaltantes, screenIdVar } from '@nxt/screens-core'
import { ativacaoAoConcluir, faltantesAoConcluir } from './obrigatorios-da-tarefa'

/** `WorkflowTask.data` é JSON numa coluna texto (SQL Server): o PrismaService já devolve
 *  objeto, mas o tipo gerado diz string — aceita os dois. */
function dadosDaTarefa(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>
  if (typeof raw === 'string' && raw) {
    try {
      const o = JSON.parse(raw)
      if (o && typeof o === 'object') return o
    } catch {
      /* texto solto */
    }
  }
  return {}
}
import { RegrasDeInicio, parteForaDaRestricao, restricaoDaInstancia } from './regras-de-inicio'
import { montarVariavelContrato, type ContratoParaVars } from './contract-vars'
import {
  resolveContractId,
  resolvePartnerId,
  aditivoFromVars,
  applyInputMap,
} from './connector-helpers'
import {
  startProcess,
  completeToken,
  returnToken,
  returnTargets,
  nodesReachableFrom,
  cancelProcess,
  WfError,
  WfSemCaminho,
  type WfGraph,
  type WfState,
  type WfEffect,
  type WfNode,
  type WfRunResult,
  type WfRuntime,
} from '@nxt/workflow-core'
import { valorVigente } from '@nxt/contracts-core'
import { StartInstanceDto } from './dto/start-instance.dto'
import { CompleteTaskDto } from './dto/complete-task.dto'
import { ReturnTaskDto } from './dto/return-task.dto'
import { AssignTaskDto } from './dto/assign-task.dto'
import { CancelInstanceDto } from './dto/cancel-instance.dto'
import { TransferTasksDto } from './dto/transfer-tasks.dto'
import type { CurrentUserData } from '../auth/current-user.decorator'
import { ContractsService } from '../contracts/contracts.service'
import { PartnersService } from '../partners/partners.service'
import { RoleAssignmentsService } from '../role-assignments/role-assignments.service'
import { SettingsService } from '../settings/settings.service'
import { WorkflowCalendarService, type StoredCalendar } from './workflow-calendar.service'
import {
  WorkflowNotifierService,
  type TaskNotice,
  type ProcessNotice,
} from '../notifications/workflow-notifier.service'
import { recipientsOf } from '../notifications/notification-rules'
import { canCancelInstance, isCancelable } from './instance-access'
import {
  planContractCreate,
  describeRevert,
  isRevertible,
  isUntouched,
  type ContractSnapshot,
  type EffectPlanItem,
  type EffectKind,
  type EntityType,
} from './process-effects'
import { NOTIF_PARAMS_KEY, tarefasParams } from '../notifications/notification-params'
import { consultaDaListagem, type OpcoesDaListagem } from './consulta-da-listagem'

/** Ids de token únicos para o motor (viram WorkflowTask.tokenId). */
const runtime: WfRuntime = { genId: () => randomUUID() }

/** Resultado do motor (o que `settle` devolve) reduzido ao que decide a situação. */
type ResultadoDoMotor = {
  errored?: string
  completed: boolean
  endedIncomplete?: 'sem-fim' | 'juncao-travada'
}

/** Situação da instância no banco a partir do que o motor apurou.
 *  ENDED_INCOMPLETE = acabaram as atividades sem que nenhum caminho passasse pelo
 *  evento de fim (ou junção paralela travada): não é conclusão nem cancelamento, e
 *  não pode ficar como RUNNING — não sobrou nada para ninguém fazer. */
export const situacaoDaInstancia = (s: ResultadoDoMotor): string =>
  s.errored
    ? 'ERROR'
    : s.completed
      ? 'COMPLETED'
      : s.endedIncomplete
        ? 'ENDED_INCOMPLETE'
        : 'RUNNING'

/** A instância ENCERROU agora (concluída ou sem conclusão)? Carimba `completedAt`
 *  nos dois casos — é a data em que ela parou de correr, e é dela que a duração e
 *  os relatórios vivem. */
export const encerrouAgora = (s: ResultadoDoMotor): boolean =>
  !s.errored && (s.completed || !!s.endedIncomplete)

/** A linha principal já passou pelo Fim e o processo segue em andamento por causa das linhas
 *  paralelas abertas (PO, 08/11/2026): quais atividades ele está aguardando. */
export const aguardandoLinhas = (
  status: string,
  state: Pick<WfState, 'reachedEnd'> | null | undefined,
  abertas: string[],
): string[] => (status === 'RUNNING' && state?.reachedEnd ? [...new Set(abertas)] : [])

/** O que uma ação automática PRODUZIU no domínio. Guardado sempre (não só quando
 *  compensável): é o vínculo entre o processo e o contrato/parceiro que ele criou ou
 *  alterou, e a base do que o cancelamento precisa desfazer. */
export interface ProcessEffect {
  connector: string
  entityType: 'CONTRACT' | 'PARTNER'
  entityId: string
  kind: 'CREATE' | 'ADITIVO' | 'DISTRATO' | 'ACTIVATE'
  /** dados da inversa (ids e estados anteriores) */
  undoData: Record<string, unknown>
}

/** Contexto passado aos conectores de domínio (quem e qual org). */
interface ConnectorCtx {
  organizationId: string
  actor?: CurrentUserData
}

/** Linha de tarefa (com o processo junto) → o que o sininho precisa saber. */
const toNotice = (t: {
  id: string
  name: string | null
  assignees: string[] | string | null
  assignee?: string | null
  dueAt: Date | null
  instance: { id: string; numero: number | null; processDefinition: { name: string } }
}): TaskNotice => ({
  id: t.id,
  name: t.name,
  instanceId: t.instance.id,
  assignees: recipientsOf(t),
  dueAt: t.dueAt,
  process: { name: t.instance.processDefinition.name, numero: t.instance.numero },
})

const str = (v: unknown): string | undefined => (v == null || v === '' ? undefined : String(v))
const numOr = (v: unknown): number | undefined => {
  // Campo vazio/nulo NÃO é zero — deixa o valor por definir (senão um "Valor"
  // em branco criaria contrato com valorTotal 0). Number('') === 0 é a armadilha.
  if (v == null || v === '') return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

/** Sobre o que a tarefa É — o que a fila precisa mostrar além do nome da etapa. */
export interface AssuntoTarefa {
  tipo: 'CONTRATO' | 'PARCEIRO'
  titulo: string
  valor?: number
  moeda?: string
  contraparte?: string
}

/** JSON que pode estar malformado no banco não pode derrubar a lista de tarefas. */
function safeJson(txt: string): Record<string, unknown> | null {
  try {
    return JSON.parse(txt) as Record<string, unknown>
  } catch {
    return null
  }
}

@Injectable()
export class InstancesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly roles: WorkflowRolesService,
    private readonly contracts: ContractsService,
    private readonly partners: PartnersService,
    private readonly roleAssignments: RoleAssignmentsService,
    private readonly calendar: WorkflowCalendarService,
    private readonly notifier: WorkflowNotifierService,
    private readonly settings: SettingsService,
  ) {
    this.executores = new ResolvedorDeExecutor(prisma, roleAssignments)
    this.regrasDeInicio = new RegrasDeInicio(prisma, roleAssignments)
  }

  /** Quem pode iniciar cada workflow — ver regras-de-inicio.ts. */
  readonly regrasDeInicio: RegrasDeInicio

  /** Executor de cada atividade: fixo, variável técnica (legado) ou pelo stakeholder do
   *  contrato do processo — ver executor-resolver.ts. */
  private readonly executores: ResolvedorDeExecutor

  /** "Testar com um contrato" do editor: para quem a atividade iria HOJE, sem gravar nada. */
  async preverExecutor(
    organizationId: string,
    executor: NonNullable<WfNode['executor']>,
    contratoId: string,
  ) {
    return this.executores.prever(executor, organizationId, contratoId)
  }

  async pessoasDoExecutor(organizationId: string, executor: NonNullable<WfNode['executor']>) {
    return { pessoas: await this.executores.pessoasHoje(executor, organizationId) }
  }

  /** Prazo (dueAt) de uma atividade: dias/horas ÚTEIS no calendário comercial da org
   *  (precede o slaMinutes legado). Sem prazo configurado → null. */
  private dueAtFor(node: WfNode, cal: StoredCalendar): Date | null {
    const days = node.slaBusinessDays ?? 0
    // minutos úteis entram como fração de hora (addBusinessTime acumula em minutos).
    const hours = (node.slaBusinessHours ?? 0) + (node.slaBusinessMinutes ?? 0) / 60
    if (days > 0 || hours > 0) return this.calendar.computeDue(new Date(), days, hours, cal)
    if (node.slaMinutes && node.slaMinutes > 0)
      return new Date(Date.now() + node.slaMinutes * 60_000)
    return null
  }

  /** Retrato do contrato do processo → variável `contrato` (ver comentário no
   *  completeTask). Devolve os dados originais intocados quando não há contrato. */
  private async hidratarContratoVars(
    data: Record<string, unknown>,
    prevState: WfState,
    organizationId: string,
  ): Promise<Record<string, unknown>> {
    const contratoId =
      (data as { contratoId?: unknown }).contratoId ?? prevState.variables?.contratoId
    if (typeof contratoId !== 'string' || !contratoId) return data
    try {
      const [contrato, valores] = await Promise.all([
        this.prisma.contract.findFirst({ where: { id: contratoId, organizationId } }),
        this.prisma.screenFieldValue.findMany({
          where: { organizationId, subjectType: 'CONTRACT', subjectId: contratoId },
          select: { fieldId: true, value: true },
        }),
      ])
      if (!contrato) return data
      return {
        ...data,
        contrato: montarVariavelContrato(contrato as unknown as ContratoParaVars, valores),
      }
    } catch {
      return data // condição sem `contrato` avalia false → saída padrão
    }
  }

  private isAdmin(actor?: CurrentUserData): boolean {
    return !!actor?.roles?.includes('admin')
  }

  // ── Início da instância ──────────────────────────────────────────────────────
  async start(dto: StartInstanceDto, organizationId: string, actor?: CurrentUserData) {
    const process = await this.prisma.processDefinition.findFirst({
      where: { id: dto.processDefinitionId, organizationId, status: 'ACTIVE' },
    })
    if (!process) throw new NotFoundException('Processo não encontrado ou inativo')

    const graph = process.compiledGraph as unknown as WfGraph | null
    if (!graph || !graph.nodes) {
      throw new BadRequestException('Processo sem grafo compilado — reative o processo')
    }

    /* Aditivo e Encerramento nascem DE um contrato (decisão do PO, 04/10/2026): ele é
       escolhido ao iniciar e vira `contratoId` desde a partida. O id que o cliente manda é
       conferido aqui — contrato desta organização — e nunca aceito às cegas. */
    const contratoId =
      typeof dto.variables?.contratoId === 'string' ? dto.variables.contratoId.trim() : ''
    if (nasceDeContrato(process.kind) && !contratoId) {
      throw new BadRequestException(
        `Escolha o contrato: um workflow de ${process.kind === 'ADITIVO' ? 'aditivo' : 'encerramento'} nasce de um contrato existente.`,
      )
    }
    if (contratoId) {
      const existe = await this.prisma.contract.findFirst({
        where: { id: contratoId, organizationId },
        select: { id: true },
      })
      if (!existe) throw new NotFoundException('Contrato não encontrado')
    }

    /* QUEM PODE INICIAR (PO, 04/10/2026): a regra do workflow vale aqui, não só na lista do
       "Novo processo". Administrador sempre pode. */
    const pode = await this.regrasDeInicio.avaliar(
      organizationId,
      actor,
      process,
      contratoId || null,
    )
    if (!pode.pode) throw new ForbiddenException(pode.motivo)

    /* Quem iniciou vai nas variáveis pelo SERVIDOR (o cliente não escolhe): é dele a tarefa
       "Quem iniciou o processo" e a restrição da parte no contrato novo. */
    const variaveis: Record<string, unknown> = { ...(dto.variables ?? {}) }
    delete variaveis[VAR_INICIADO_POR]
    if (actor?.sub) variaveis[VAR_INICIADO_POR] = actor.sub

    // Roda o motor a partir do start e resolve os efeitos (cria tarefas, executa
    // service-tasks: conectores de domínio) até parar nos pontos de espera humanos.
    // Um erro do MOTOR (gateway sem saída casada, laço, nó inexistente) não vira 500:
    // o `settle` o captura e a instância nasce em ERRO (fallbackState = estado inicial).
    const baseState: WfState = {
      status: 'running',
      tokens: [],
      variables: { ...variaveis },
      joinCounts: {},
    }
    const settled = await this.settle(
      graph,
      () => startProcess(graph, variaveis, runtime),
      {
        organizationId,
        actor,
      },
      baseState,
    )
    const status = situacaoDaInstancia(settled)

    // Instância + tarefas criadas ATOMICAMENTE (se a criação de tarefas falhar, a
    // instância não fica órfã sem tarefa pendente). Numa instância em ERRO não se
    // criam tarefas — o fluxo está parado no serviceTask que falhou.
    let createdTasks: TaskNotice[] = []
    const instance = await this.prisma.$transaction(async (tx) => {
      // Número SEQUENCIAL do processo por organização (protocolo, começa em 1). Lê o
      // maior número existente na org e soma 1 dentro da transação. ⚠️ dois inícios
      // exatamente simultâneos poderiam ler o mesmo máximo (escala baixa, aceitável).
      const last = await tx.processInstance.findFirst({
        where: { processDefinition: { organizationId }, numero: { not: null } },
        orderBy: { numero: 'desc' },
        select: { numero: true },
      })
      const numero = (last?.numero ?? 0) + 1
      const created = await tx.processInstance.create({
        data: {
          processDefinitionId: process.id,
          numero,
          definitionVersion: process.version,
          // Congela o grafo com que esta instância roda: reativar/editar o processo
          // depois NÃO afeta instâncias já em andamento (elas seguem no snapshot).
          graphSnapshot: graph as never,
          status,
          state: settled.state as never,
          startedBy: actor?.name ?? null,
          startedById: actor?.sub ?? null,
          completedAt: encerrouAgora(settled) ? new Date() : null,
        },
      })
      if (!settled.errored)
        createdTasks = await this.persistTasks(
          tx,
          created.id,
          settled.tasksToCreate,
          organizationId,
          settled.state.variables,
        )
      await this.persistCompensations(tx, created.id, settled.compensations)
      return created
    })

    await this.notifier.taskAssigned(organizationId, createdTasks, {
      name: process.name,
      numero: instance.numero,
    })

    return {
      instance,
      tasks: await this.pendingTasks(instance.id),
      completed: settled.completed,
      endedIncomplete: settled.endedIncomplete ?? null,
      errored: settled.errored ?? null,
    }
  }

  /** Contrato NOVO criado nesta tarefa: as entidades permitidas por parte (PO, 04/10/2026).
   *  A tela só usa para filtrar a busca; quem decide é a conferência na gravação. */
  async restricaoDePartes(taskId: string, organizationId: string) {
    const task = await this.prisma.workflowTask.findFirst({
      where: { id: taskId, instance: { processDefinition: { organizationId } } },
      include: { instance: { include: { processDefinition: true } } },
    })
    if (!task) throw new NotFoundException('Tarefa não encontrada')
    if (nasceDeContrato(task.instance.processDefinition.kind)) return []
    const fsInst = await formSchemaDaInstancia(this.prisma, task.instance)
    const vars =
      (task.instance.state as { variables?: Record<string, unknown> } | null)?.variables ?? {}
    const r = await restricaoDaInstancia(
      this.prisma,
      this.roleAssignments,
      organizationId,
      fsInst as never,
      vars,
    )
    return (r?.restricoes ?? []).map((x) => ({
      ...x,
      papel: r!.rotulo(x.papelId),
      parte: r!.rotulo(x.stakeholder),
    }))
  }

  // ── Vínculo da entidade gravada pela Tela, ANTES de concluir ──────────────────
  /** A atividade de Tela grava o contrato/parceiro e só manda o id ao CONCLUIR. Até lá o
   *  id vivia só na memória da aba: fechar a aba (ou ter a conclusão recusada por escolha
   *  sem caminho) e reabrir mostrava o formulário vazio, e o novo "Salvar" criava um
   *  contrato DUPLICADO. Aqui o id vai para `task.data`, que a tela relê ao abrir. */
  async linkTaskEntity(
    taskId: string,
    entityId: string,
    organizationId: string,
    actor?: CurrentUserData,
  ) {
    const task = await this.prisma.workflowTask.findFirst({
      where: { id: taskId, instance: { processDefinition: { organizationId } } },
      include: { instance: { include: { processDefinition: true } } },
    })
    if (!task) throw new NotFoundException('Tarefa não encontrada')
    if (task.status !== 'PENDING') throw new BadRequestException('Tarefa já concluída ou cancelada')
    const roleKeys = await this.roles.roleKeysForUser(organizationId, actor?.sub ?? '')
    if (!canActOnTask(task, actor?.sub ?? '', roleKeys, this.isAdmin(actor))) {
      throw new ForbiddenException('Você não é o executor desta tarefa')
    }
    const fs = await formSchemaDaInstancia(this.prisma, task.instance)
    const step = (fs?.steps ?? []).find((s) => s.stepId === task.nodeId)
    if (!step?.screenRef)
      throw new BadRequestException('Esta atividade não é dirigida por uma Tela')
    const idVar = screenIdVar(step)
    const existe =
      idVar === 'contratoId'
        ? await this.prisma.contract.findFirst({
            where: { id: entityId, organizationId },
            select: { id: true },
          })
        : await this.prisma.partner.findFirst({
            where: { id: entityId, organizationId },
            select: { id: true },
          })
    if (!existe)
      throw new NotFoundException(
        idVar === 'contratoId' ? 'Contrato não encontrado' : 'Parceiro não encontrado',
      )
    const data = { ...dadosDaTarefa(task.data), [idVar]: entityId }
    await this.prisma.workflowTask.updateMany({
      where: { id: task.id, status: 'PENDING' },
      data: { data: data as never },
    })
    return { ok: true, [idVar]: entityId }
  }

  // ── Conclusão de uma tarefa (userTask) ───────────────────────────────────────
  async completeTask(
    taskId: string,
    dto: CompleteTaskDto,
    organizationId: string,
    actor?: CurrentUserData,
  ) {
    const task = await this.prisma.workflowTask.findFirst({
      where: { id: taskId, instance: { processDefinition: { organizationId } } },
      include: { instance: { include: { processDefinition: true } } },
    })
    if (!task) throw new NotFoundException('Tarefa não encontrada')
    if (task.status !== 'PENDING') throw new BadRequestException('Tarefa já concluída ou cancelada')
    if (task.instance.status !== 'RUNNING')
      throw new BadRequestException('Instância não está em execução')

    // RBAC: só o executor (responsável direto ou participante do papel), ou admin,
    // conclui a tarefa. Tarefa aberta (sem papel/responsável) qualquer um conclui.
    const roleKeys = await this.roles.roleKeysForUser(organizationId, actor?.sub ?? '')
    if (!canActOnTask(task, actor?.sub ?? '', roleKeys, this.isAdmin(actor))) {
      throw new ForbiddenException('Você não é o executor desta tarefa')
    }

    // Grafo CONGELADO da instância (imune a reativação/edição do processo depois do
    // start). Fallback para o grafo vivo cobre instâncias criadas antes do snapshot.
    const graph =
      (task.instance.graphSnapshot as unknown as WfGraph | null) ??
      (task.instance.processDefinition.compiledGraph as unknown as WfGraph | null)
    if (!graph || !graph.nodes) throw new BadRequestException('Processo sem grafo compilado')

    const prevState = task.instance.state as unknown as WfState
    const prevRevision = task.instance.revision
    /* `__iniciadoPor` é do servidor: a conclusão nunca troca quem iniciou o processo. */
    const data: Record<string, unknown> = { ...(dto.data ?? {}) }
    delete data[VAR_INICIADO_POR]

    /* Contrato NOVO ligado ao processo agora: a parte restrita a quem iniciou (PO, 04/10/2026)
       vale também aqui — um contrato criado fora da tarefa não fura a regra. */
    const novoContrato =
      typeof data.contratoId === 'string' &&
      data.contratoId &&
      data.contratoId !== prevState.variables?.contratoId
        ? data.contratoId
        : null
    if (novoContrato && !nasceDeContrato(task.instance.processDefinition.kind)) {
      const fsInst = await formSchemaDaInstancia(this.prisma, task.instance)
      const r = await restricaoDaInstancia(
        this.prisma,
        this.roleAssignments,
        organizationId,
        fsInst as never,
        prevState.variables ?? {},
      )
      if (r) {
        const c = await this.prisma.contract.findFirst({
          where: { id: novoContrato, organizationId },
          select: { partes: true },
        })
        const frase = c && parteForaDaRestricao(r.restricoes, c.partes, r.rotulo)
        if (frase)
          throw new UnprocessableEntityException({
            statusCode: 422,
            error: 'Unprocessable Entity',
            code: 'PARTE_RESTRITA',
            message: frase,
          })
      }
    }

    /* ── Obrigatórios da tela da atividade (PO, 09/11/2026). O contrato costuma estar em
       rascunho aqui, e o rascunho só exige Número e Título: sem esta conferência, a escolha
       logo à frente decidiria o caminho com o campo em branco. A tarefa fica com a pessoa
       e o vínculo com o contrato já gravado não se perde com a recusa. */
    const fsDaTarefa = await formSchemaDaInstancia(this.prisma, task.instance)
    const stepDaTarefa = (fsDaTarefa?.steps ?? []).find((s) => s.stepId === task.nodeId) as
      StepFormSchema | undefined
    const faltantes = await faltantesAoConcluir(this.prisma, organizationId, stepDaTarefa, {
      ...prevState.variables,
      ...data,
    })
    if (faltantes.length) {
      await this.prisma.workflowTask.updateMany({
        where: { id: task.id, status: 'PENDING' },
        data: { data: { ...dadosDaTarefa(task.data), ...data } as never },
      })
      throw new UnprocessableEntityException({
        statusCode: 422,
        error: 'Unprocessable Entity',
        code: 'CAMPOS_OBRIGATORIOS',
        message: fraseDosFaltantes(faltantes, 'concluir'),
        campos: faltantes,
      })
    }

    /* ── Variável `contrato` para as CONDIÇÕES dos losangos (construtor, 2026-08-23).
       As atividades de Tela concluem só com o id — os campos do contrato nunca viravam
       variáveis, e uma condição "contrato.<campo> == 'Sim'" não tinha o que ler. Aqui,
       a CADA conclusão de tarefa humana com um contrato no processo, o retrato atual
       (nativos + personalizados por fieldId) entra nas variáveis ANTES de o motor
       avaliar o gateway. Falha na carga não derruba a conclusão: sem `contrato`, a
       condição avalia false. */
    const dadosComContrato = await this.hidratarContratoVars(data, prevState, organizationId)

    /* ── Escolha SEM caminho (PO, 04/10/2026): o "Se nenhum servir" foi excluído. Se,
       com os dados de agora, a escolha logo à frente não tiver caminho que sirva, o
       CONCLUIR É RECUSADO — a tarefa fica com a pessoa, o motivo vai para o histórico
       (o acompanhamento mostra o processo parado) e a tela abre o aviso. O motor é puro:
       simular aqui não grava nada. Qualquer OUTRO erro do motor segue o caminho de
       sempre (a instância vai para ERRO em `settle`). */
    try {
      completeToken(graph, prevState, task.tokenId, dadosComContrato, runtime)
    } catch (e) {
      if (e instanceof WfSemCaminho) {
        /* A tarefa fica com a pessoa, mas o que ela já gravou (o id do contrato) não pode
           se perder com a recusa: reabrir a tarefa tem que mostrar o mesmo registro. */
        await this.prisma.workflowTask.updateMany({
          where: { id: task.id, status: 'PENDING' },
          data: { data: { ...dadosDaTarefa(task.data), ...data } as never },
        })
        await this.prisma.workflowEvent.create({
          data: {
            instanceId: task.instanceId,
            taskId: task.id,
            event: 'SEM_CAMINHO',
            detail: e.pergunta?.trim() || task.name || null,
            reason: e.message,
            user: actor?.name ?? 'Usuário do sistema',
            userId: actor?.sub ?? null,
          },
        })
        throw new UnprocessableEntityException({
          statusCode: 422,
          error: 'Unprocessable Entity',
          code: 'SEM_CAMINHO',
          message: e.message,
          escolha: e.pergunta ?? null,
        })
      }
    }

    /* ── Ativar o contrato ao concluir (PO, 22/11/2026): a etapa marcada leva o contrato a
       Vigente, com os obrigatórios de ativação conferidos. Fica DEPOIS da simulação do motor
       (uma escolha sem caminho não deixa o contrato ativado com a tarefa ainda aberta) e
       ANTES da reivindicação (faltou campo, a tarefa continua com a pessoa). */
    const ativacao = await ativacaoAoConcluir(this.prisma, organizationId, stepDaTarefa, {
      ...prevState.variables,
      ...data,
    })
    if (ativacao?.faltantes.length) {
      await this.prisma.workflowTask.updateMany({
        where: { id: task.id, status: 'PENDING' },
        data: { data: { ...dadosDaTarefa(task.data), ...data } as never },
      })
      throw new UnprocessableEntityException({
        statusCode: 422,
        error: 'Unprocessable Entity',
        code: 'CAMPOS_OBRIGATORIOS',
        message: fraseDosFaltantes(ativacao.faltantes, 'ativar'),
        campos: ativacao.faltantes,
      })
    }
    if (ativacao)
      await this.contracts.update(
        ativacao.contratoId,
        { situacao: 'VIGENTE' } as never,
        organizationId,
        actor?.name,
        actor?.sub,
      )

    // ── Anti-corrida (1/2): REIVINDICA a tarefa por CAS ANTES de rodar o motor. ──
    // Só um request troca PENDING→DONE; um duplo-submit (2 abas, duplo-clique) perde
    // a corrida aqui e não chega a executar o conector — sem contrato/parceiro duplicado.
    const claim = await this.prisma.workflowTask.updateMany({
      where: { id: task.id, status: 'PENDING' },
      data: {
        status: 'DONE',
        data: data as never,
        completedBy: actor?.name ?? 'Usuário do sistema',
        completedById: actor?.sub ?? null,
        completedAt: new Date(),
      },
    })
    if (claim.count === 0) throw new BadRequestException('Tarefa já concluída ou cancelada')

    // Avança o motor a partir do token desta tarefa (executando conectores). Erro do
    // MOTOR não vira 500: `settle` captura e a instância vai para ERRO.
    const settled = await this.settle(
      graph,
      () => completeToken(graph, prevState, task.tokenId, dadosComContrato, runtime),
      { organizationId, actor },
      { ...prevState, variables: { ...prevState.variables, ...dadosComContrato } },
    )
    const status = situacaoDaInstancia(settled)

    // ── Anti-corrida (2/2): avança o estado da instância com LOCK OTIMÍSTICO. ──
    // Em ramos paralelos, duas conclusões simultâneas partiriam do mesmo estado e uma
    // sobrescreveria a outra (token perdido / join travado). A guarda por `revision`
    // rejeita a perdedora (409) e devolve SUA tarefa a PENDING para refazer com estado
    // fresco. (Resíduo raro conhecido: se o ramo perdedor já disparou um conector, o
    // reprocesso pode reexecutá-lo — coincidência tripla, aceitável nesta escala.)
    let createdTasks: TaskNotice[] = []
    try {
      await this.prisma.$transaction(async (tx) => {
        const upd = await tx.processInstance.updateMany({
          where: { id: task.instanceId, revision: prevRevision },
          data: {
            state: settled.state as never,
            status,
            revision: { increment: 1 },
            completedAt: encerrouAgora(settled) ? new Date() : null,
          },
        })
        if (upd.count === 0) {
          throw new ConflictException(
            'A instância foi alterada por outra ação simultânea. Recarregue e tente novamente.',
          )
        }
        // Em ERRO não se criam novas tarefas: o fluxo parou no serviceTask que falhou.
        if (!settled.errored)
          createdTasks = await this.persistTasks(
            tx,
            task.instanceId,
            settled.tasksToCreate,
            organizationId,
            settled.state.variables,
          )
        await this.persistCompensations(tx, task.instanceId, settled.compensations)
      })
    } catch (e) {
      if (e instanceof ConflictException) {
        // desfaz a reivindicação: a tarefa volta a PENDING para ser refeita.
        await this.prisma.workflowTask.updateMany({
          where: { id: task.id, status: 'DONE' },
          data: { status: 'PENDING', completedBy: null, completedById: null, completedAt: null },
        })
      }
      throw e
    }

    // O aviso desta tarefa não pede mais ação; o das próximas nasce agora.
    await this.notifier.clearForTasks([task.id])
    // Encerrou (com ou sem conclusão): não há mais o que avisar nesta instância.
    if (encerrouAgora(settled)) await this.notifier.clearForInstance(task.instanceId)
    await this.notifier.taskAssigned(
      organizationId,
      createdTasks,
      this.processNotice(task.instance),
    )

    return {
      instanceId: task.instanceId,
      completed: settled.completed,
      endedIncomplete: settled.endedIncomplete ?? null,
      errored: settled.errored ?? null,
      tasks: await this.pendingTasks(task.instanceId),
    }
  }

  /** Identificação do processo para as mensagens do sininho. */
  private processNotice(instance: {
    numero: number | null
    processDefinition: { name: string }
  }): ProcessNotice {
    return { name: instance.processDefinition.name, numero: instance.numero }
  }

  // ── Devolver (retroceder para uma etapa anterior) ────────────────────────────

  /** Carrega a tarefa + grafo congelado e confere quem pode agir. Compartilhado
   *  por tudo que age sobre uma tarefa pendente: devolver, consultar alvos, delegar. */
  private async loadActionableTask(
    taskId: string,
    organizationId: string,
    actor?: CurrentUserData,
  ) {
    const task = await this.prisma.workflowTask.findFirst({
      where: { id: taskId, instance: { processDefinition: { organizationId } } },
      include: { instance: { include: { processDefinition: true } } },
    })
    if (!task) throw new NotFoundException('Tarefa não encontrada')
    if (task.status !== 'PENDING') throw new BadRequestException('Tarefa já concluída ou cancelada')
    if (task.instance.status !== 'RUNNING')
      throw new BadRequestException('Instância não está em execução')

    const roleKeys = await this.roles.roleKeysForUser(organizationId, actor?.sub ?? '')
    if (!canActOnTask(task, actor?.sub ?? '', roleKeys, this.isAdmin(actor))) {
      throw new ForbiddenException('Você não é o executor desta tarefa')
    }

    const graph =
      (task.instance.graphSnapshot as unknown as WfGraph | null) ??
      (task.instance.processDefinition.compiledGraph as unknown as WfGraph | null)
    if (!graph || !graph.nodes) throw new BadRequestException('Processo sem grafo compilado')

    return { task, graph, state: task.instance.state as unknown as WfState }
  }

  /** Etapas para onde esta tarefa pode ser devolvida. Traz também as BLOQUEADAS
   *  (com o motivo) — some-las sem explicação faria o usuário achar que o sistema
   *  esqueceu a etapa. */
  async returnTargetsFor(taskId: string, organizationId: string, actor?: CurrentUserData) {
    const { task, graph, state } = await this.loadActionableTask(taskId, organizationId, actor)
    try {
      return returnTargets(graph, state, task.tokenId)
    } catch (e) {
      /* Só o erro do motor é esperado (a tarefa andou em outra aba); a frase dele traz o
         id do token, que não diz nada a quem usa. Qualquer outro é defeito: sobe para o
         filtro global, que responde a frase genérica com a referência (S-43). */
      if (e instanceof WfError) {
        throw new BadRequestException(
          'Esta tarefa não pode ser devolvida agora. Atualize a tela e tente de novo.',
        )
      }
      throw e
    }
  }

  /** Devolve o processo para uma etapa anterior: descarta o que estava em voo
   *  abaixo do alvo (inclusive ramos paralelos irmãos), recria a tarefa no alvo e
   *  registra a auditoria. Preserva as variáveis — a pessoa corrige o que já existe. */
  async returnTask(
    taskId: string,
    dto: ReturnTaskDto,
    organizationId: string,
    actor?: CurrentUserData,
  ) {
    const {
      task,
      graph,
      state: prevState,
    } = await this.loadActionableTask(taskId, organizationId, actor)
    const prevRevision = task.instance.revision
    const reason = (dto.reason ?? '').trim()
    if (!reason) throw new BadRequestException('Informe o motivo da devolução')

    // Roda o motor ANTES de reivindicar a tarefa: alvo inválido / bloqueado por
    // conector é erro de VALIDAÇÃO (400), não pode marcar a tarefa nem levar a
    // instância a ERRO (por isso não passa pelo `settle`). Devolver nunca executa
    // conector — o alvo é sempre atividade humana, onde a propagação para.
    let result: WfRunResult
    try {
      result = returnToken(graph, prevState, task.tokenId, dto.targetNodeId, runtime)
    } catch (e) {
      if (e instanceof WfError) throw new BadRequestException(e.message)
      throw e
    }

    const tasksToCreate: Array<{ token: { id: string; nodeId: string }; node: WfNode }> = []
    const tokensToCancel: string[] = []
    for (const e of result.effects) {
      if (e.kind === 'createTask') tasksToCreate.push({ token: e.token, node: e.node })
      // o token DESTA tarefa também é descartado, mas ela fica RETURNED (não CANCELED):
      // é o registro de que houve devolução, não de que a tarefa sumiu.
      else if (e.kind === 'cancelTask' && e.token.id !== task.tokenId)
        tokensToCancel.push(e.token.id)
    }

    // Anti-corrida (1/2): reivindica a tarefa por CAS antes de mexer na instância.
    const claim = await this.prisma.workflowTask.updateMany({
      where: { id: task.id, status: 'PENDING' },
      data: {
        status: 'RETURNED',
        completedBy: actor?.name ?? 'Usuário do sistema',
        completedById: actor?.sub ?? null,
        completedAt: new Date(),
      },
    })
    if (claim.count === 0) throw new BadRequestException('Tarefa já concluída ou cancelada')

    const fromName = graph.nodes[task.nodeId]?.name ?? task.name ?? null
    const toName = graph.nodes[dto.targetNodeId]?.name ?? null
    let reopened: TaskNotice[] = []

    // COMPENSAÇÃO (F5): as ações automáticas COMPENSATE que rodaram DENTRO do sub-grafo
    // descartado precisam ser DESFEITAS antes de reabrir a etapa — senão seguir de novo
    // lançaria o aditivo/ativação em dobro. Rodo as inversas AGORA (com a tarefa já
    // reivindicada); se uma falhar, reverto a reivindicação e recuso (400). Os
    // compensadores são idempotentes, então uma repetição rara (lock otimístico abaixo)
    // não causa dano.
    const discarded = new Set(nodesReachableFrom(graph, dto.targetNodeId))
    const comps = (
      await this.prisma.workflowCompensation.findMany({
        // `compensable`: a DEVOLUÇÃO desfaz só o que o desenhista marcou (onReturn=
        // COMPENSATE). O cancelamento é outra história — lá o processo inteiro é
        // abortado e tudo que tem inversa é desfeito.
        where: { instanceId: task.instanceId, undoneAt: null, compensable: true },
        orderBy: { createdAt: 'desc' }, // desfaz o mais recente primeiro
      })
    ).filter((c) => discarded.has(c.nodeId))

    try {
      for (const c of comps) {
        await this.runCompensator(c.undoData as unknown as Record<string, unknown>, {
          organizationId,
          actor,
        })
      }
    } catch (e) {
      // inversa falhou → devolve a tarefa a PENDING e recusa (nada foi devolvido)
      await this.prisma.workflowTask.updateMany({
        where: { id: task.id, status: 'RETURNED' },
        data: { status: 'PENDING', completedBy: null, completedById: null, completedAt: null },
      })
      throw new BadRequestException(
        `Não foi possível desfazer uma ação automática: ${e instanceof Error ? e.message : String(e)}`,
      )
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        // Anti-corrida (2/2): mesmo lock otimístico da conclusão. Se um ramo
        // paralelo concluiu no meio do caminho, o estado mudou e esta devolução
        // partiria de uma foto velha — melhor recusar e recarregar.
        const upd = await tx.processInstance.updateMany({
          where: { id: task.instanceId, revision: prevRevision },
          data: {
            state: result.state as never,
            status: 'RUNNING',
            revision: { increment: 1 },
            completedAt: null,
          },
        })
        if (upd.count === 0) {
          throw new ConflictException(
            'A instância foi alterada por outra ação simultânea. Recarregue e tente novamente.',
          )
        }
        // ramos irmãos descartados saem da caixa de quem os tinha
        if (tokensToCancel.length > 0) {
          await tx.workflowTask.updateMany({
            where: {
              instanceId: task.instanceId,
              tokenId: { in: tokensToCancel },
              status: 'PENDING',
            },
            data: { status: 'CANCELED' },
          })
        }
        reopened = await this.persistTasks(
          tx,
          task.instanceId,
          tasksToCreate,
          organizationId,
          result.state.variables,
        )
        // marca as compensações que rodaram como desfeitas (some da lista de ativas)
        if (comps.length > 0) {
          await tx.workflowCompensation.updateMany({
            where: { id: { in: comps.map((c) => c.id) } },
            data: { undoneAt: new Date() },
          })
        }
        await tx.workflowReturn.create({
          data: {
            instanceId: task.instanceId,
            fromNodeId: task.nodeId,
            fromName,
            toNodeId: dto.targetNodeId,
            toName,
            reason,
            user: actor?.name ?? 'Usuário do sistema',
            userId: actor?.sub ?? null,
          },
        })
      })
    } catch (e) {
      if (e instanceof ConflictException) {
        // desfaz a reivindicação: a tarefa volta a PENDING para ser refeita
        await this.prisma.workflowTask.updateMany({
          where: { id: task.id, status: 'RETURNED' },
          data: { status: 'PENDING', completedBy: null, completedById: null, completedAt: null },
        })
      }
      throw e
    }

    // Limpa os avisos das tarefas que a devolução encerrou (esta e os ramos
    // descartados) e avisa quem recebeu a etapa de volta — com o motivo, que é a
    // única informação que evita refazer o mesmo trabalho do mesmo jeito.
    await this.notifier.clearSettledTasks(task.instanceId)
    await this.notifier.taskReturned(organizationId, reopened, this.processNotice(task.instance), {
      fromName,
      reason,
      by: actor?.name ?? 'Usuário do sistema',
    })

    return {
      instanceId: task.instanceId,
      returnedTo: dto.targetNodeId,
      returnedToName: toName,
      canceled: tokensToCancel.length,
      tasks: await this.pendingTasks(task.instanceId),
    }
  }

  // ── Delegar (passar a tarefa para outra pessoa) ──────────────────────────────

  /** Quem PODE receber esta tarefa por delegação.
   *
   *  A regra é a do desenho: a atividade define executor = papel + entidade, e delegar
   *  para fora disso furaria a própria configuração do workflow — a tarefa cairia na
   *  caixa de alguém que o processo nunca previu como executor.
   *
   *  Devolve também o CONTEXTO (papel, entidade, se o pool está vazio) porque uma lista
   *  vazia sem explicação é indistinguível de erro de carregamento. E devolve
   *  `podeVerTodos` para o administrador: o motivo de existir do "Delegar" é destravar
   *  processo por férias/desligamento, e num papel de uma pessoa só a regra estrita
   *  deixaria a tarefa parada justamente no caso que ela existe para resolver. */
  async delegateCandidates(taskId: string, organizationId: string, actor?: CurrentUserData) {
    const { task, graph } = await this.loadActionableTask(taskId, organizationId, actor)
    const node = graph.nodes[task.nodeId]
    const ex = node?.executor

    const atuais = new Set(Array.isArray(task.assignees) ? (task.assignees as string[]) : [])
    if (task.assignee) atuais.add(task.assignee)

    const ativos = async (ids: string[]) =>
      ids.length
        ? this.prisma.user.findMany({
            where: { id: { in: ids }, organizationId, status: 'ATIVO' },
            select: { id: true, name: true, email: true },
            orderBy: { name: 'asc' },
          })
        : []

    const todos = () =>
      this.prisma.user.findMany({
        where: { organizationId, status: 'ATIVO' },
        select: { id: true, name: true, email: true },
        orderBy: { name: 'asc' },
      })

    /* Atividade sem executor por papel (desenho antigo, com `role` de texto livre, ou
       tarefa aberta): não há papel para restringir — a lista é a organização inteira, e
       dizemos por quê em vez de mostrar um vazio inexplicável. */
    if (!ex?.papelId) {
      const lista = (await todos()).filter((u) => !atuais.has(u.id))
      return {
        restrito: false,
        motivo: 'Esta atividade não define executor por papel — qualquer usuário pode receber.',
        papelId: null as string | null,
        entityType: null as string | null,
        entityId: null as string | null,
        podeVerTodos: this.isAdmin(actor),
        candidatos: lista,
      }
    }

    const state = task.instance.state as unknown as WfState
    const pool = await this.resolveExecutor(node, organizationId, state?.variables ?? {})
    const candidatos = (await ativos(pool)).filter((u) => !atuais.has(u.id))

    return {
      restrito: true,
      motivo: null as string | null,
      papelId: ex.papelId,
      entityType: ex.entityType,
      entityId: ex.entityId ?? null,
      /* Só o admin pode furar a regra, e só quando ela não tem saída. */
      podeVerTodos: this.isAdmin(actor),
      candidatos,
    }
  }

  /** Lista completa da organização — o "ver todos" do administrador quando o papel
   *  não tem gente suficiente para a tarefa sair do lugar. */
  async delegateCandidatesAll(taskId: string, organizationId: string, actor?: CurrentUserData) {
    const { task } = await this.loadActionableTask(taskId, organizationId, actor)
    if (!this.isAdmin(actor))
      throw new ForbiddenException('Apenas administradores podem delegar fora do papel')
    const atuais = new Set(Array.isArray(task.assignees) ? (task.assignees as string[]) : [])
    if (task.assignee) atuais.add(task.assignee)
    const lista = await this.prisma.user.findMany({
      where: { organizationId, status: 'ATIVO' },
      select: { id: true, name: true, email: true },
      orderBy: { name: 'asc' },
    })
    return { candidatos: lista.filter((u) => !atuais.has(u.id)) }
  }

  /** Reatribui uma tarefa pendente a outro usuário. Existe porque processo parado
   *  por férias/desligamento é o modo mais banal de um workflow morrer: sem isto, a
   *  única saída seria um administrador editar o banco.
   *  Quem pode: o executor atual (repassa o que é seu) ou um administrador. */
  async assignTask(
    taskId: string,
    dto: AssignTaskDto,
    organizationId: string,
    actor?: CurrentUserData,
  ) {
    const { task, graph } = await this.loadActionableTask(taskId, organizationId, actor)
    const reason = (dto.reason ?? '').trim()
    if (!reason) throw new BadRequestException('Informe o motivo da delegação')

    const target = await this.prisma.user.findFirst({
      where: { id: dto.userId, organizationId },
      select: { id: true, name: true, status: true },
    })
    if (!target) throw new NotFoundException('Usuário não encontrado nesta organização')
    if (target.status !== 'ATIVO')
      throw new BadRequestException('Usuário inativo não pode receber tarefas')

    /* A restrição ao papel vale no BACKEND, não só na tela: a lista filtrada é
       conveniência, isto é a regra. Sem esta checagem, qualquer chamada direta à API
       colocaria a tarefa na mão de quem o workflow não elegeu.
       O administrador é a exceção deliberada (ver delegateCandidates). */
    const ex = graph.nodes[task.nodeId]?.executor
    if (ex?.papelId && !this.isAdmin(actor)) {
      const state = task.instance.state as unknown as WfState
      const pool = await this.resolveExecutor(
        graph.nodes[task.nodeId],
        organizationId,
        state?.variables ?? {},
      )
      if (!pool.includes(target.id)) {
        throw new BadRequestException(
          'Esta atividade só pode ser delegada a quem ocupa o papel previsto no workflow. ' +
            'Se a pessoa deveria estar na lista, cadastre-a no papel em Responsáveis.',
        )
      }
    }

    const pool = Array.isArray(task.assignees) ? (task.assignees as string[]) : []
    if (pool.length === 1 && pool[0] === target.id) {
      throw new BadRequestException('A tarefa já está com este usuário')
    }

    // Nome de quem estava com ela (snapshot para o histórico ler sem depender do
    // cadastro atual). Pool vazio = tarefa estava aberta, sem dono.
    const anteriores = pool.length
      ? (
          await this.prisma.user.findMany({ where: { id: { in: pool } }, select: { name: true } })
        ).map((u) => u.name)
      : []
    const fromUser = anteriores.length ? anteriores.join(', ') : null

    await this.prisma.$transaction([
      // o POOL é a fonte da verdade de quem pode atuar (canActOnTask): trocá-lo já
      // transfere a tarefa. `role` fica como estava — é o desenho do processo, não
      // a atribuição desta execução.
      this.prisma.workflowTask.update({
        where: { id: task.id },
        // delegada a alguém, deixa de estar "sem executor" (o aviso cumpriu o papel)
        data: { assignees: [target.id] as never, assignee: target.id, semExecutor: false },
      }),
      this.prisma.workflowEvent.create({
        data: {
          instanceId: task.instanceId,
          taskId: task.id,
          event: 'DELEGADO',
          detail: task.name,
          fromUser,
          toUser: target.name,
          toUserId: target.id,
          reason,
          user: actor?.name ?? 'Usuário do sistema',
          userId: actor?.sub ?? null,
        },
      }),
    ])

    // O aviso antigo é de quem não é mais responsável; o novo dono recebe o dele.
    await this.notifier.clearForTasks([task.id])
    await this.notifier.taskDelegated(
      organizationId,
      {
        id: task.id,
        name: task.name,
        instanceId: task.instanceId,
        assignees: [target.id],
        dueAt: task.dueAt,
      },
      this.processNotice(task.instance),
      { toUserId: target.id, reason, by: actor?.name ?? 'Usuário do sistema' },
    )

    return { taskId: task.id, assignedTo: target.id, assignedToName: target.name }
  }

  /** Tarefas PENDENTES que hoje pesam sobre um usuário — as que ele executaria.
   *  Base da transferência em massa e da pré-visualização que a antecede. */
  private async pendingTasksOf(organizationId: string, userId: string) {
    const rows = await this.prisma.workflowTask.findMany({
      where: {
        status: 'PENDING',
        instance: { processDefinition: { organizationId }, status: 'RUNNING' },
      },
      include: {
        instance: {
          select: { id: true, numero: true, processDefinition: { select: { name: true } } },
        },
      },
      orderBy: { dueAt: 'asc' },
    })
    return rows.filter((t) => recipientsOf(t).includes(userId))
  }

  /** O que a transferência vai mover, ANTES de mover. Uma ação que mexe no trabalho
   *  de duas pessoas de uma vez não pode ser um botão que só diz "pronto". */
  async previewTransfer(organizationId: string, fromUserId: string) {
    const tarefas = await this.pendingTasksOf(organizationId, fromUserId)
    return {
      total: tarefas.length,
      tasks: tarefas.map((t) => ({
        id: t.id,
        name: t.name ?? t.nodeId,
        dueAt: t.dueAt,
        instanceId: t.instance.id,
        numero: t.instance.numero,
        processName: t.instance.processDefinition.name,
      })),
    }
  }

  /** Transfere TODAS as tarefas pendentes de um usuário para outro. Existe para o
   *  caso banal que trava um workflow inteiro: férias, afastamento, desligamento.
   *  Só admin — é uma ação sobre o trabalho de terceiros, não sobre o próprio. */
  async transferTasks(dto: TransferTasksDto, organizationId: string, actor?: CurrentUserData) {
    if (!this.isAdmin(actor))
      throw new ForbiddenException('Só um administrador pode transferir tarefas em massa')
    const reason = (dto.reason ?? '').trim()
    if (!reason) throw new BadRequestException('Informe o motivo da transferência')
    if (dto.fromUserId === dto.toUserId)
      throw new BadRequestException('Escolha usuários diferentes')

    const [from, to] = await Promise.all([
      this.prisma.user.findFirst({
        where: { id: dto.fromUserId, organizationId },
        select: { id: true, name: true },
      }),
      this.prisma.user.findFirst({
        where: { id: dto.toUserId, organizationId },
        select: { id: true, name: true, status: true },
      }),
    ])
    if (!from) throw new NotFoundException('Usuário de origem não encontrado nesta organização')
    if (!to) throw new NotFoundException('Usuário de destino não encontrado nesta organização')
    if (to.status !== 'ATIVO')
      throw new BadRequestException('Usuário inativo não pode receber tarefas')

    const tarefas = await this.pendingTasksOf(organizationId, from.id)
    if (tarefas.length === 0) return { moved: 0, from: from.name, to: to.name }

    // Uma transação por tarefa seria mais lento e não daria garantia melhor: o que
    // importa é que cada tarefa mude junto com seu registro de histórico.
    for (const t of tarefas) {
      await this.prisma.$transaction([
        this.prisma.workflowTask.update({
          where: { id: t.id },
          data: { assignees: [to.id] as never, assignee: to.id },
        }),
        this.prisma.workflowEvent.create({
          data: {
            instanceId: t.instanceId,
            taskId: t.id,
            event: 'DELEGADO',
            detail: t.name,
            fromUser: from.name,
            toUser: to.name,
            toUserId: to.id,
            reason,
            user: actor?.name ?? 'Usuário do sistema',
            userId: actor?.sub ?? null,
          },
        }),
      ])
    }

    await this.notifier.clearForTasks(tarefas.map((t) => t.id))
    for (const t of tarefas) {
      await this.notifier.taskDelegated(
        organizationId,
        { id: t.id, name: t.name, instanceId: t.instanceId, assignees: [to.id], dueAt: t.dueAt },
        { name: t.instance.processDefinition.name, numero: t.instance.numero },
        { toUserId: to.id, reason, by: actor?.name ?? 'Usuário do sistema' },
      )
    }

    return { moved: tarefas.length, from: from.name, to: to.name }
  }

  // ── Consultas ────────────────────────────────────────────────────────────────
  /** Lista instâncias da org para MONITORAMENTO (visão gerencial — admin). Filtra por
   *  status quando informado (ex.: ERROR, para o painel de instâncias com erro). Deriva
   *  a causa do erro (`__connectorError`/`__engineError`) e a etapa automática parada. */
  async listInstances(organizationId: string, opts: OpcoesDaListagem = {}) {
    const { where, orderBy, take } = consultaDaListagem(organizationId, opts)

    const instances = await this.prisma.processInstance.findMany({
      where,
      orderBy,
      take,
      include: {
        processDefinition: { select: { name: true, kind: true } },
        tasks: { orderBy: { createdAt: 'asc' } },
        // último cancelamento e bloqueios de escolha: a lista precisa dizer POR QUE parou
        events: {
          where: { event: { in: ['CANCELADO', 'SEM_CAMINHO'] } },
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
        _count: { select: { returns: true } },
      },
    })

    const cal = await this.calendar.get(organizationId)
    const now = Date.now()
    const ms = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : null)

    /* "De qual contrato é" e "com quem está" (auditoria de UX, 22/11/2026): sem isto
       todas as linhas diziam só "Solicitação de contratos #N", e achar o processo de um
       contrato era abrir um por um. O assunto sai do mesmo resolvedor da caixa de tarefas;
       os nomes, de uma consulta só sobre quem responde pela etapa atual. */
    const assuntos = await this.comAssunto(
      instances.map((i) => ({ instance: { state: i.state } })),
      organizationId,
    )
    const idsDaEtapa = (t: { assignee: string | null; assignees: unknown }) => {
      const pool = Array.isArray(t.assignees) ? (t.assignees as string[]) : []
      return pool.length ? pool : t.assignee ? [t.assignee] : []
    }
    const idsAtuais = [
      ...new Set(
        instances.flatMap((i) => {
          const atual = (i.tasks ?? []).find((t) => t.status === 'PENDING')
          return atual ? idsDaEtapa(atual) : []
        }),
      ),
    ]
    const nomePorId = new Map(
      idsAtuais.length
        ? (
            await this.prisma.user.findMany({
              where: { id: { in: idsAtuais } },
              select: { id: true, name: true },
            })
          ).map((u) => [u.id, u.name])
        : [],
    )

    return instances.map((inst, indice) => {
      const state = inst.state as unknown as WfState | null
      const graph = inst.graphSnapshot as unknown as WfGraph | null
      const vars = state?.variables ?? {}
      const error = (vars.__connectorError ?? vars.__engineError) as string | undefined
      // Etapa parada = token de serviceTask (o conector automático que falhou).
      const stuck = state?.tokens
        ?.map((t) => graph?.nodes?.[t.nodeId])
        .find((n) => n?.type === 'serviceTask')

      const tasks = inst.tasks ?? []
      const pending = tasks.filter((t) => t.status === 'PENDING')
      const cancelamento = inst.events?.find((e) => e.event === 'CANCELADO')
      /* Parado numa escolha sem caminho: a tentativa de concluir foi recusada e a tarefa
         continua pendente. Some sozinho quando ela é concluída (dados corrigidos) ou sai. */
      const bloqueioEv =
        inst.status === 'RUNNING'
          ? inst.events?.find(
              (e) => e.event === 'SEM_CAMINHO' && pending.some((t) => t.id === e.taskId),
            )
          : undefined
      const bloqueio = bloqueioEv
        ? {
            mensagem: bloqueioEv.reason,
            escolha: bloqueioEv.detail ?? null,
            tarefa: pending.find((t) => t.id === bloqueioEv.taskId)?.name ?? null,
            por: bloqueioEv.user,
            em: bloqueioEv.createdAt,
          }
        : null
      const done = tasks.filter((t) => t.status === 'DONE')
      const current = pending[0] // etapa atual (1ª pendente)
      const currentDueMs = ms(current?.dueAt)
      const currentOverdue = currentDueMs != null && currentDueMs < now
      // pontualidade: nenhuma concluída fora do prazo e nenhuma pendente vencida
      const anyLate = done.some(
        (t) => t.dueAt && t.completedAt && ms(t.completedAt)! > ms(t.dueAt)!,
      )
      const hasSla = tasks.some((t) => t.dueAt)
      const startMs = ms(inst.startedAt)
      const endMs = ms(inst.completedAt)

      // SLA DE PROCESSO (derivado): soma dos SLAs das atividades (userTask) do grafo
      // congelado, aplicada em dias/horas ÚTEIS a partir do início. Ramificação exclusiva
      // super-estima (soma todos os ramos → prazo mais folgado); documentado como escolha.
      let slaDays = 0,
        slaHours = 0
      for (const n of Object.values(graph?.nodes ?? {})) {
        if (n?.type === 'userTask') {
          slaDays += n.slaBusinessDays ?? 0
          slaHours += (n.slaBusinessHours ?? 0) + (n.slaBusinessMinutes ?? 0) / 60
        }
      }
      const hasProcessSla = slaDays > 0 || slaHours > 0
      const processDueAt =
        hasProcessSla && startMs != null
          ? this.calendar.computeDue(new Date(startMs), slaDays, slaHours, cal)
          : null
      const processDueMs = ms(processDueAt)
      // Instância em ERRO ainda está VIVA (dá retry) e o prazo dela segue correndo —
      // por isso conta como em andamento aqui, e não como caso encerrado.
      const emCurso = inst.status === 'RUNNING' || inst.status === 'ERROR'
      const processOverdue = processDueMs != null && emCurso && processDueMs < now
      /* Pontualidade mede ENTREGA:
         - concluído → cumpriu ou não o prazo;
         - em curso  → está ou não atrasado agora;
         - CANCELADO → não se avalia (o front rotula "cancelado"): não houve entrega
           para julgar, e o prazo do processo não some por isso;
         - sem SLA configurado → não há o que medir. */
      const processOnTime = !hasProcessSla
        ? null
        : inst.status === 'COMPLETED'
          ? endMs == null || processDueMs == null || endMs <= processDueMs
          : emCurso
            ? !processOverdue
            : null

      return {
        id: inst.id,
        numero: inst.numero ?? null,
        processName: inst.processDefinition?.name ?? 'Processo',
        /** tipo do workflow (CONTRATO | ADITIVO | DISTRATO): o "Relativo a" da lista */
        kind: inst.processDefinition?.kind ?? null,
        version: inst.definitionVersion,
        status: inst.status,
        error: error ?? null,
        stepName: stuck?.name ?? stuck?.id ?? null,
        startedBy: inst.startedBy ?? null,
        startedAt: inst.startedAt,
        completedAt: inst.completedAt ?? null,
        updatedAt: inst.updatedAt,
        // acompanhamento
        currentStep: current?.name ?? current?.nodeId ?? null,
        aguardando: aguardandoLinhas(
          inst.status,
          state,
          pending.map((t) => t.name ?? t.nodeId),
        ),
        currentDueAt: current?.dueAt ?? null,
        currentOverdue,
        totalSteps: tasks.length,
        doneSteps: done.length,
        hasSla,
        onTime: !anyLate && !currentOverdue,
        durationMs: startMs != null && endMs != null ? endMs - startMs : null,
        // SLA de processo (derivado da soma das atividades)
        processDueAt,
        processOverdue,
        processOnTime,
        // devoluções: quantas vezes o processo foi retrocedido. O SLA acima é otimista
        // num processo devolvido (a soma não conta as reaberturas) → a UI usa isto para
        // ressalvar a Pontualidade.
        returnCount: inst._count?.returns ?? 0,
        // Cancelamento: motivo e autor. Só valem enquanto o processo ESTIVER cancelado —
        // o evento continua no histórico depois de reaberto, e exibi-lo na lista faria
        // um processo em andamento parecer cancelado.
        cancelReason: inst.status === 'CANCELLED' ? (cancelamento?.reason ?? null) : null,
        cancelledBy: inst.status === 'CANCELLED' ? (cancelamento?.user ?? null) : null,
        cancelledAt: inst.status === 'CANCELLED' ? (cancelamento?.createdAt ?? null) : null,
        // parado numa escolha sem caminho (ver completeTask)
        bloqueio,
        /** sobre o que é o processo: contrato (número — título) ou parceiro */
        assunto: assuntos[indice]?.assunto ?? null,
        /** quem responde pela etapa atual (vazio = papel, ninguém em particular) */
        currentWith: current
          ? idsDaEtapa(current)
              .map((id) => nomePorId.get(id))
              .filter((n): n is string => !!n)
          : [],
        currentRole: current?.role ?? null,
      }
    })
  }

  /** Gargalos (Fase 3): tempo MÉDIO por etapa (tarefa concluída → createdAt..completedAt),
   *  agrupado por nome de atividade. Devolve as mais lentas (top 5) para a tela de
   *  Acompanhamento destacar onde o processo mais demora. */
  async stepMetrics(organizationId: string) {
    const tasks = await this.prisma.workflowTask.findMany({
      where: {
        status: 'DONE',
        completedAt: { not: null },
        instance: { processDefinition: { organizationId } },
      },
      select: { name: true, nodeId: true, createdAt: true, completedAt: true },
    })
    const byStep = new Map<string, { name: string; totalMs: number; count: number }>()
    for (const t of tasks) {
      const dur = (t.completedAt as Date).getTime() - t.createdAt.getTime()
      if (dur < 0) continue
      const key = t.name || t.nodeId
      const cur = byStep.get(key) ?? { name: key, totalMs: 0, count: 0 }
      cur.totalMs += dur
      cur.count += 1
      byStep.set(key, cur)
    }
    const slowest = [...byStep.values()]
      .map((s) => ({ name: s.name, avgMs: Math.round(s.totalMs / s.count), count: s.count }))
      .sort((a, b) => b.avgMs - a.avgMs)
      .slice(0, 5)
    return { slowest }
  }

  async getInstanceWithContext(instanceId: string, organizationId: string) {
    const instance = await this.prisma.processInstance.findFirst({
      where: { id: instanceId, processDefinition: { organizationId } },
      include: {
        processDefinition: true,
        tasks: { orderBy: { createdAt: 'asc' } },
        returns: { orderBy: { createdAt: 'asc' } },
        events: { orderBy: { createdAt: 'asc' } },
      },
    })
    if (!instance) throw new NotFoundException('Instância não encontrada')

    // Grafo CONGELADO da instância (imune a edição do processo depois) para ler o SLA
    // configurado de cada atividade; fallback no grafo vivo para instâncias antigas.
    const snap =
      (instance.graphSnapshot as unknown as WfGraph | null) ??
      (instance.processDefinition.compiledGraph as unknown as WfGraph | null)
    const state = instance.state as unknown as WfState

    // Nomes dos responsáveis, RESOLVIDOS AO VIVO a partir dos ids (o banco guarda id;
    // o rótulo se resolve na leitura). Sem isto a tela mostraria o id cru de quem
    // recebeu a tarefa — visível assim que a delegação passou a gravar o usuário.
    const userIds = [
      ...new Set(
        instance.tasks.flatMap((t) => {
          const pool = Array.isArray(t.assignees) ? (t.assignees as string[]) : []
          return t.assignee ? [...pool, t.assignee] : pool
        }),
      ),
    ]
    const nameById = new Map(
      userIds.length
        ? (
            await this.prisma.user.findMany({
              where: { id: { in: userIds } },
              select: { id: true, name: true },
            })
          ).map((u) => [u.id, u.name])
        : [],
    )

    // Enriquece cada tarefa com o PRAZO configurado (dias/horas/minutos úteis) do nó —
    // a tela de consulta mostra numa coluna. `dueAt` (data prevista) já vem na tarefa.
    const tasks = instance.tasks.map((t) => {
      const node = snap?.nodes?.[t.nodeId]
      const pool = Array.isArray(t.assignees) ? (t.assignees as string[]) : []
      const ids = pool.length ? pool : t.assignee ? [t.assignee] : []
      return {
        ...t,
        slaBusinessDays: node?.slaBusinessDays ?? null,
        slaBusinessHours: node?.slaBusinessHours ?? null,
        slaBusinessMinutes: node?.slaBusinessMinutes ?? null,
        // nomes de quem pode executar (vazio = tarefa aberta)
        assigneeNames: ids.map((id) => nameById.get(id)).filter((n): n is string => !!n),
      }
    })

    /* A etapa (tela, abas, campos travados) COMO ESTAVA quando a instância nasceu — a
       mesma que a API usa para conferir o que a tarefa grava. Editar o processo depois não
       muda o que uma instância em andamento deixa alterar. */
    const formSchema = await formSchemaDaInstancia(this.prisma, instance)

    return {
      instance: {
        ...instance,
        tasks,
        processDefinition: { ...instance.processDefinition, formSchema },
      },
      state,
      graph: snap,
      pendingTasks: tasks.filter((t) => t.status === 'PENDING'),
      returns: instance.returns, // histórico de devoluções (F4) — de/para/motivo/autor/quando
      events: instance.events, // delegações e cancelamento — a outra metade do histórico
    }
  }

  /** Caixa de tarefas (inbox). `mine` (padrão) filtra para o worklist do usuário:
   *  tarefas atribuídas a ele, dos papéis de que participa, ou abertas. `mine=false`
   *  devolve todas as pendentes da org (visão gerencial). */
  async listTasks(
    organizationId: string,
    opts: { status?: string; mine?: boolean; actor?: CurrentUserData } = {},
  ) {
    const status = opts.status ?? 'PENDING'

    // Visão gerencial (todas as tarefas da org) é restrita a admin — um membro comum
    // só enxerga a SUA caixa. (Antes, mine=false vazava as tarefas de todos.)
    if (opts.mine === false && !this.isAdmin(opts.actor)) {
      throw new ForbiddenException('Visão de todas as tarefas restrita a administradores')
    }

    const tasks = await this.prisma.workflowTask.findMany({
      where: { status, instance: { processDefinition: { organizationId } } },
      include: {
        instance: { include: { processDefinition: { select: { name: true, kind: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    })

    if (opts.mine === false) return this.comAssunto(tasks, organizationId)

    // "minhas tarefas": lista pessoal (isAdmin=false de propósito — o admin também
    // tem a SUA caixa; a visão de tudo é o mine=false).
    const userId = opts.actor?.sub ?? ''
    const roleKeys = await this.roles.roleKeysForUser(organizationId, userId)
    return this.comAssunto(
      tasks.filter((t) => canActOnTask(t, userId, roleKeys, false)),
      organizationId,
    )
  }

  /** Anexa a cada tarefa o ASSUNTO: sobre o que ela é, com valor e contraparte.
   *
   *  Sem isto, a fila diz "Aprovar minuta" e nada mais — e duas tarefas com o mesmo
   *  prazo chegam com o mesmo peso, sendo que uma vale R$ 4 mil e outra R$ 400 mil.
   *  Quem prioriza precisa da consequência, não só do relógio.
   *
   *  Custa DUAS consultas por listagem (não por tarefa), sobre ids já conhecidos. */
  private async comAssunto<T extends { instance?: { state?: unknown } | null }>(
    tasks: T[],
    organizationId: string,
  ): Promise<Array<T & { assunto?: AssuntoTarefa }>> {
    if (tasks.length === 0) return []

    const varsDe = (t: T): Record<string, unknown> => {
      const st = t.instance?.state
      const obj = typeof st === 'string' ? safeJson(st) : (st as Record<string, unknown> | null)
      const vars =
        obj && typeof obj === 'object' ? (obj as { variables?: unknown }).variables : null
      return vars && typeof vars === 'object' ? (vars as Record<string, unknown>) : {}
    }

    const contratoIds = new Set<string>()
    const parceiroIds = new Set<string>()
    const porTarefa = tasks.map((t) => {
      const v = varsDe(t)
      const c = resolveContractId(v)
      const p = resolvePartnerId(v)
      if (c) contratoIds.add(c)
      if (p) parceiroIds.add(p)
      return { c, p }
    })

    const [contratos, parceiros] = await Promise.all([
      contratoIds.size
        ? this.prisma.contract.findMany({
            where: { organizationId, id: { in: [...contratoIds] } },
            select: {
              id: true,
              numero: true,
              titulo: true,
              valorTotal: true,
              moeda: true,
              partes: true,
              aditivos: true,
              renovacoes: true,
              reajustesRealizados: true,
              valorParcela: true,
              qtdParcelas: true,
              pagamentos: true,
              recebimentos: true,
              natureza: true,
            },
          })
        : Promise.resolve([]),
      parceiroIds.size
        ? this.prisma.partner.findMany({
            where: { organizationId, id: { in: [...parceiroIds] } },
            select: { id: true, razaoSocial: true },
          })
        : Promise.resolve([]),
    ])
    const porContrato = new Map(contratos.map((c) => [c.id, c]))
    const porParceiro = new Map(parceiros.map((p) => [p.id, p]))

    return tasks.map((t, i) => {
      const { c, p } = porTarefa[i]
      const contrato = c ? porContrato.get(c) : undefined
      if (contrato) {
        /* Contraparte = o lado EXTERNO (parte que é parceiro). A 1ª parte costuma ser a
           própria empresa ou uma unidade — mostrar isso no cartão não dizia nada. */
        const partes = (Array.isArray(contrato.partes) ? contrato.partes : []) as Array<{
          nome?: string
          ref_tipo?: string
        } | null>
        const externa = partes.find((x) => x?.ref_tipo === 'PARCEIRO' && x.nome)?.nome
        return {
          ...t,
          assunto: {
            tipo: 'CONTRATO' as const,
            titulo: `${contrato.numero} — ${contrato.titulo}`,
            /* valor VIGENTE (com aditivos e renovações), não o valor original: é o
               número que a pessoa reconhece no contrato de hoje. */
            valor: valorVigente(contrato as never),
            moeda: contrato.moeda ?? 'BRL',
            contraparte: externa ?? undefined,
          },
        }
      }
      const parceiro = p ? porParceiro.get(p) : undefined
      if (parceiro) {
        return {
          ...t,
          assunto: {
            tipo: 'PARCEIRO' as const,
            titulo: parceiro.razaoSocial,
            contraparte: parceiro.razaoSocial,
          },
        }
      }
      return t
    })
  }

  /** Tarefas pendentes com prazo, num recorte de tempo, com o processo junto — a
   *  base das duas varreduras (a preventiva e a de vencidas). */
  private async tasksWithDue(where: Record<string, unknown>) {
    return this.prisma.workflowTask.findMany({
      where,
      include: {
        instance: {
          select: {
            id: true,
            numero: true,
            processDefinition: { select: { name: true, organizationId: true } },
          },
        },
      },
    })
  }

  /** Agrupa por organização: as varreduras rodam globais (o agendador não tem
   *  tenant), mas notificação e parâmetros são por org. */
  private byOrg<T extends { instance: { processDefinition: { organizationId: string } } }>(
    rows: T[],
  ): Map<string, T[]> {
    const map = new Map<string, T[]>()
    for (const r of rows) {
      const org = r.instance.processDefinition.organizationId
      const list = map.get(org)
      if (list) list.push(r)
      else map.set(org, [r])
    }
    return map
  }

  /** Varre tarefas PENDING vencidas (dueAt < agora) ainda não escalonadas, marca
   *  (escalatedAt) e AVISA os executores. Chamada pelo WorkflowScheduler no boot e
   *  em intervalo. `organizationId` opcional escopa (disparo manual); sem ele, varre tudo. */
  async sweepOverdue(organizationId?: string): Promise<number> {
    const where: Record<string, unknown> = {
      status: 'PENDING',
      dueAt: { lt: new Date() },
      escalatedAt: null,
    }
    if (organizationId) where.instance = { processDefinition: { organizationId } }

    const overdue = await this.tasksWithDue(where)
    if (overdue.length === 0) return 0
    await this.prisma.workflowTask.updateMany({
      where: { id: { in: overdue.map((t) => t.id) } },
      data: { escalatedAt: new Date() },
    })

    for (const [org, rows] of this.byOrg(overdue)) {
      await this.notifier.taskOverdue(org, rows.map(toNotice))
    }
    return overdue.length
  }

  /** Varre tarefas PENDING cujo prazo está PERTO de estourar e avisa quem pode agir
   *  enquanto ainda dá tempo — o valor do prazo está em chegar antes dele, não em
   *  registrar o atraso depois. A antecedência é por organização (parâmetros de
   *  notificação); `enabled: false` desliga. */
  async sweepDueSoon(organizationId?: string): Promise<number> {
    const now = new Date()
    const where: Record<string, unknown> = {
      status: 'PENDING',
      dueAt: { gt: now },
      escalatedAt: null,
    }
    if (organizationId) where.instance = { processDefinition: { organizationId } }

    const upcoming = await this.tasksWithDue(where)
    if (upcoming.length === 0) return 0

    let avisadas = 0
    for (const [org, rows] of this.byOrg(upcoming)) {
      const params = tarefasParams((await this.settings.get(org, NOTIF_PARAMS_KEY)).value)
      if (!params.enabled) continue
      // Antecedência em tempo ÚTIL, no mesmo calendário que define o prazo: às 17h de
      // sexta, um prazo de segunda às 10h está a 2 horas de trabalho — avisar por horas
      // de relógio mandaria o alerta no sábado, quando ninguém pode agir.
      const cal = await this.calendar.get(org)
      const perto = rows.filter(
        (t) =>
          t.dueAt !== null &&
          this.calendar.businessMinutesUntil(now, t.dueAt, cal) <= params.antecedenciaHoras * 60,
      )
      if (perto.length === 0) continue
      await this.notifier.taskDueSoon(org, perto.map(toNotice))
      avisadas += perto.length
    }
    return avisadas
  }

  /** Reaviso das tarefas que continuam vencidas. O primeiro aviso sai na varredura que
   *  detecta o vencimento; depois disso o silêncio faria a tarefa sumir do radar de quem
   *  pode resolvê-la. Insiste com o RESPONSÁVEL (não escala para terceiros), no intervalo
   *  configurado — `reavisoDias: 0` desliga. */
  async sweepOverdueReminders(organizationId?: string): Promise<number> {
    const where: Record<string, unknown> = {
      status: 'PENDING',
      dueAt: { lt: new Date() },
      escalatedAt: { not: null }, // já escalonadas: o 1º aviso saiu
    }
    if (organizationId) where.instance = { processDefinition: { organizationId } }

    const vencidas = await this.tasksWithDue(where)
    if (vencidas.length === 0) return 0

    let reavisadas = 0
    for (const [org, rows] of this.byOrg(vencidas)) {
      const params = tarefasParams((await this.settings.get(org, NOTIF_PARAMS_KEY)).value)
      if (params.reavisoDias <= 0) continue
      const janela = params.reavisoDias * 86_400_000
      // reavisa quando o último aviso já tem mais de `reavisoDias`
      const alvo = rows.filter((t) => Date.now() - (t.escalatedAt as Date).getTime() >= janela)
      if (alvo.length === 0) continue
      await this.notifier.taskOverdue(org, alvo.map(toNotice), { reaviso: true })
      // o carimbo marca o ÚLTIMO aviso, não o primeiro — é ele que agenda o próximo
      await this.prisma.workflowTask.updateMany({
        where: { id: { in: alvo.map((t) => t.id) } },
        data: { escalatedAt: new Date() },
      })
      reavisadas += alvo.length
    }
    return reavisadas
  }

  /** Cancela a instância, com MOTIVO registrado no histórico e aviso a quem tinha
   *  tarefa pendente — o trabalho dessas pessoas para aqui, e elas não deveriam
   *  descobrir isso abrindo a caixa de tarefas e não achando mais nada.
   *  Quem pode: administrador ou quem iniciou o processo. */
  async cancel(
    instanceId: string,
    organizationId: string,
    dto: CancelInstanceDto,
    actor?: CurrentUserData,
  ) {
    const instance = await this.prisma.processInstance.findFirst({
      where: { id: instanceId, processDefinition: { organizationId } },
      include: { processDefinition: { select: { name: true } } },
    })
    if (!instance) throw new NotFoundException('Instância não encontrada')
    // Também cancela instâncias em ERRO (antes ficavam presas para sempre).
    if (!isCancelable(instance.status)) {
      throw new BadRequestException('Só é possível cancelar instâncias em execução ou com erro')
    }
    if (!canCancelInstance(instance, actor?.sub ?? '', this.isAdmin(actor))) {
      throw new ForbiddenException('Só um administrador ou quem iniciou o processo pode cancelá-lo')
    }
    const reason = (dto?.reason ?? '').trim()
    if (!reason) throw new BadRequestException('Informe o motivo do cancelamento')

    // Quem perde trabalho com o cancelamento (antes de as tarefas irem para CANCELED).
    const pendentes = await this.prisma.workflowTask.findMany({
      where: { instanceId, status: 'PENDING' },
      select: { id: true, assignees: true, assignee: true },
    })
    const atingidos = pendentes.flatMap(recipientsOf)

    /* DESFAZER O QUE O PROCESSO FEZ. Sem isto, cancelar um processo de contrato
       deixava o contrato ativo indevidamente — o processo morria e o efeito ficava.
       O que exige confirmação (contrato vigente ou com movimento) só passa com
       `confirmar: true`, e a recusa devolve a lista para a tela explicar. */
    const plano = await this.cancelPreview(instanceId, organizationId)
    if (plano.requerConfirmacao && !dto?.confirmar) {
      throw new ConflictException({
        message:
          plano.dependentes.length > 0
            ? 'Outros processos em andamento usam o que este produziu. Confirme para prosseguir.'
            : 'Este processo produziu efeitos que precisam de confirmação para serem desfeitos.',
        efeitos: plano.efeitos,
        dependentes: plano.dependentes,
      })
    }

    const efeitos = await this.prisma.workflowCompensation.findMany({
      where: { instanceId, undoneAt: null },
      orderBy: { createdAt: 'desc' }, // desfaz o mais recente primeiro
    })
    const revertidos: string[] = []
    try {
      for (const e of efeitos) {
        const r = await this.revertEffect(e, { organizationId, actor })
        if (!r) continue
        // guarda a foto: `revertedFrom` é o estado que a reabertura restaura,
        // `revertedTo` é o que ela confere para saber se ninguém mexeu no meio.
        await this.prisma.workflowCompensation.update({
          where: { id: e.id },
          data: {
            undoneAt: new Date(),
            undoData: {
              ...(e.undoData as unknown as Record<string, unknown>),
              revertedFrom: r.before,
              revertedTo: r.after,
            } as never,
          },
        })
        revertidos.push(e.id)
      }
    } catch (err) {
      // mesma regra da devolução: se não dá para desfazer, nada é feito. Processo
      // cancelado com efeito pela metade é pior do que cancelamento recusado.
      throw new BadRequestException(
        `Não foi possível desfazer um efeito deste processo: ${err instanceof Error ? err.message : String(err)}`,
      )
    }

    const state = cancelProcess(instance.state as unknown as WfState)

    const [updated] = await this.prisma.$transaction([
      this.prisma.processInstance.update({
        where: { id: instanceId },
        data: { status: 'CANCELLED', state: state as never, revision: { increment: 1 } },
      }),
      this.prisma.workflowTask.updateMany({
        where: { instanceId, status: 'PENDING' },
        data: { status: 'CANCELED' },
      }),
      this.prisma.workflowEvent.create({
        data: {
          instanceId,
          event: 'CANCELADO',
          detail: instance.processDefinition.name,
          reason,
          user: actor?.name ?? 'Usuário do sistema',
          userId: actor?.sub ?? null,
          // foto para o desfazer: `cancelProcess` zera os tokens, então sem guardar o
          // estado aqui o processo não teria como voltar de onde parou.
          payload: {
            state: instance.state,
            taskIds: pendentes.map((t) => t.id),
            status: instance.status,
            effectIds: revertidos,
          } as never,
        },
      }),
    ])

    await this.notifier.clearForInstance(instanceId)
    await this.notifier.processCancelled(
      organizationId,
      instanceId,
      atingidos.filter((id) => id !== actor?.sub), // quem cancelou não precisa se avisar
      this.processNotice(instance),
      { reason, by: actor?.name ?? 'Usuário do sistema' },
    )

    return updated
  }

  /** Desfaz o cancelamento: o processo volta de onde parou. Existe porque cancelar é
   *  irreversível demais para um clique — engano acontece, e sem isto a saída seria
   *  recomeçar o processo do zero, perdendo tudo o que já tinha sido feito.
   *
   *  Os prazos voltam COMO ERAM (decisão do PO): se o cancelamento durou dias, a
   *  tarefa reaparece atrasada — que é a verdade, o relógio do negócio não parou.
   *  Quem pode: a mesma regra do cancelamento (admin ou quem iniciou). */
  async uncancel(
    instanceId: string,
    dto: CancelInstanceDto,
    organizationId: string,
    actor?: CurrentUserData,
  ) {
    const instance = await this.prisma.processInstance.findFirst({
      where: { id: instanceId, processDefinition: { organizationId } },
      include: { processDefinition: { select: { name: true, status: true } } },
    })
    if (!instance) throw new NotFoundException('Instância não encontrada')
    if (instance.status !== 'CANCELLED')
      throw new BadRequestException('Só é possível reabrir um processo cancelado')
    if (!canCancelInstance(instance, actor?.sub ?? '', this.isAdmin(actor))) {
      throw new ForbiddenException('Só um administrador ou quem iniciou o processo pode reabri-lo')
    }
    const reason = (dto?.reason ?? '').trim()
    if (!reason) throw new BadRequestException('Informe o motivo da reabertura')

    const evento = await this.prisma.workflowEvent.findFirst({
      where: { instanceId, event: 'CANCELADO' },
      orderBy: { createdAt: 'desc' },
    })
    const snap = evento?.payload as unknown as {
      state?: WfState
      taskIds?: string[]
      status?: string
      effectIds?: string[]
    } | null
    if (!snap?.state) {
      // cancelamento anterior a esta feature: sem a foto, reabrir "adivinhando" o
      // estado colocaria o processo num ponto que ele nunca esteve.
      throw new BadRequestException(
        'Este cancelamento é anterior ao recurso de reabertura e não guardou o estado do processo.',
      )
    }

    const state: WfState = { ...snap.state, status: 'running' }
    const taskIds = Array.isArray(snap.taskIds) ? snap.taskIds : []

    /* RESTAURA O QUE O CANCELAMENTO DESFEZ. Simetria exata: o desfazer anula o
       cancelamento e nada mais — aditivo volta a valer, contrato volta à situação
       que tinha. Se alguém mexeu na entidade nesse meio-tempo, recusa: restaurar por
       cima apagaria uma decisão mais recente sem ninguém saber. */
    const effectIds = Array.isArray(snap.effectIds) ? snap.effectIds : []
    if (effectIds.length > 0) {
      const efeitos = await this.prisma.workflowCompensation.findMany({
        where: { id: { in: effectIds } },
        orderBy: { createdAt: 'asc' }, // refaz na ordem original
      })
      const conflitos: string[] = []
      for (const e of efeitos) {
        const r = await this.restoreEffect(e, { organizationId, actor })
        if (!r.ok) {
          conflitos.push(r.conflito ?? 'entidade alterada')
          continue
        }
        await this.prisma.workflowCompensation.update({
          where: { id: e.id },
          data: { undoneAt: null },
        })
      }
      if (conflitos.length > 0) {
        throw new ConflictException(
          `Não é possível reabrir: o que o cancelamento desfez mudou depois. ${conflitos.join(' ')}`,
        )
      }
    }

    const [updated] = await this.prisma.$transaction([
      this.prisma.processInstance.update({
        where: { id: instanceId },
        // volta ao status que tinha ANTES do cancelamento (RUNNING ou ERROR)
        data: {
          status: snap.status === 'ERROR' ? 'ERROR' : 'RUNNING',
          state: state as never,
          revision: { increment: 1 },
        },
      }),
      this.prisma.workflowTask.updateMany({
        where: { id: { in: taskIds }, status: 'CANCELED' },
        data: { status: 'PENDING', escalatedAt: null },
      }),
      this.prisma.workflowEvent.create({
        data: {
          instanceId,
          event: 'REATIVADO',
          detail: instance.processDefinition.name,
          reason,
          user: actor?.name ?? 'Usuário do sistema',
          userId: actor?.sub ?? null,
        },
      }),
    ])

    // o aviso de cancelamento não vale mais; quem tem tarefa de volta precisa saber
    await this.notifier.clearForInstance(instanceId)
    await this.prisma.notification
      .deleteMany({ where: { instanceId, tipo: 'PROCESSO_CANCELADO' } })
      .catch(() => undefined)

    const reabertas = await this.prisma.workflowTask.findMany({
      where: { id: { in: taskIds }, status: 'PENDING' },
      include: {
        instance: {
          select: { id: true, numero: true, processDefinition: { select: { name: true } } },
        },
      },
    })
    await this.notifier.taskResumed(organizationId, reabertas.map(toNotice), {
      reason,
      by: actor?.name ?? 'Usuário do sistema',
    })

    return { instanceId, status: updated.status, reabertas: reabertas.length }
  }

  /** Reprocessa a(s) etapa(s) automática(s) de uma instância em ERRO: reexecuta os
   *  conectores dos serviceTasks parados. Se agora passarem, a instância avança; se
   *  falharem de novo, permanece em ERRO (pode-se tentar outra vez após corrigir a causa). */
  async retry(instanceId: string, organizationId: string, actor?: CurrentUserData) {
    const instance = await this.prisma.processInstance.findFirst({
      where: { id: instanceId, processDefinition: { organizationId } },
      include: { processDefinition: true },
    })
    if (!instance) throw new NotFoundException('Instância não encontrada')
    if (instance.status !== 'ERROR') {
      throw new BadRequestException('Só é possível reprocessar instâncias com erro')
    }

    const graph =
      (instance.graphSnapshot as unknown as WfGraph | null) ??
      (instance.processDefinition.compiledGraph as unknown as WfGraph | null)
    if (!graph || !graph.nodes) throw new BadRequestException('Processo sem grafo compilado')

    const state = instance.state as unknown as WfState
    const prevRevision = instance.revision

    // Tokens de serviceTask parados = os conectores que falharam. Reemite o efeito
    // `runService` de cada um e deixa o `settle` executá-los novamente.
    const resting = state.tokens.filter((t) => graph.nodes[t.nodeId]?.type === 'serviceTask')
    if (resting.length === 0) {
      throw new BadRequestException('Não há etapa automática pendente para reprocessar')
    }

    const settled = await this.settle(
      graph,
      () => ({
        state,
        effects: resting.map((t) => ({
          kind: 'runService' as const,
          token: t,
          node: graph.nodes[t.nodeId],
        })),
      }),
      { organizationId, actor },
      state,
    )
    const status = situacaoDaInstancia(settled)

    await this.prisma.$transaction(async (tx) => {
      const upd = await tx.processInstance.updateMany({
        where: { id: instanceId, revision: prevRevision },
        data: {
          state: settled.state as never,
          status,
          revision: { increment: 1 },
          completedAt: encerrouAgora(settled) ? new Date() : null,
        },
      })
      if (upd.count === 0) {
        throw new ConflictException(
          'A instância foi alterada por outra ação simultânea. Recarregue e tente novamente.',
        )
      }
      if (!settled.errored)
        await this.persistTasks(
          tx,
          instanceId,
          settled.tasksToCreate,
          organizationId,
          settled.state.variables,
        )
      await this.persistCompensations(tx, instanceId, settled.compensations)
    })

    return {
      instanceId,
      completed: settled.completed,
      endedIncomplete: settled.endedIncomplete ?? null,
      errored: settled.errored ?? null,
      tasks: await this.pendingTasks(instanceId),
    }
  }

  // ── Motor: resolução de efeitos ──────────────────────────────────────────────
  /** Consome os efeitos de uma execução: acumula as userTasks a criar e executa
   *  os service-tasks automáticos (conectores na F5) até o motor descansar. */
  private async settle(
    graph: WfGraph,
    run: () => WfRunResult,
    ctx: ConnectorCtx,
    fallbackState: WfState,
  ): Promise<{
    state: WfState
    tasksToCreate: Array<{ token: { id: string; nodeId: string }; node: WfNode }>
    compensations: Array<{
      nodeId: string
      connector: string
      undoData: Record<string, unknown>
      entityType?: string
      entityId?: string
      kind?: string
      compensable?: boolean
    }>
    completed: boolean
    /** Parou sem concluir: acabaram os tokens sem que nenhum caminho passasse pelo
     *  fim (ou junção paralela travada). Vira ENDED_INCOMPLETE — nem viva, nem
     *  concluída. `undefined` quando não é o caso. */
    endedIncomplete?: 'sem-fim' | 'juncao-travada'
    errored?: string
  }> {
    let state: WfState = fallbackState
    const tasksToCreate: Array<{ token: { id: string; nodeId: string }; node: WfNode }> = []
    const compensations: Array<{
      nodeId: string
      connector: string
      undoData: Record<string, unknown>
      entityType?: string
      entityId?: string
      kind?: string
      compensable?: boolean
    }> = []
    const serviceQueue: Array<{ token: { id: string; nodeId: string }; node: WfNode }> = []
    let completed = false
    let endedIncomplete: 'sem-fim' | 'juncao-travada' | undefined

    const absorb = (effects: WfEffect[]) => {
      for (const e of effects) {
        if (e.kind === 'createTask') tasksToCreate.push({ token: e.token, node: e.node })
        else if (e.kind === 'runService') serviceQueue.push({ token: e.token, node: e.node })
        else if (e.kind === 'completed') completed = true
        else if (e.kind === 'endedIncomplete') endedIncomplete = e.reason
      }
    }
    const msgOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
    // Erro do MOTOR (gateway sem saída casada, laço infinito, nó inexistente) leva a
    // instância a ERRO (com a causa nas variáveis) em vez de escapar como HTTP 500.
    const engineErrored = (s: WfState, msg: string) => ({
      state: { ...s, variables: { ...s.variables, __engineError: msg } },
      tasksToCreate,
      compensations,
      completed: false,
      errored: msg,
    })

    // Execução inicial (start ou conclusão de tarefa): captura erros do motor.
    try {
      const result = run()
      state = result.state
      absorb(result.effects)
    } catch (e) {
      if (e instanceof WfError) return engineErrored(fallbackState, msgOf(e))
      throw e
    }

    while (serviceQueue.length > 0) {
      const svc = serviceQueue.shift() as { token: { id: string; nodeId: string }; node: WfNode }
      let out: { outputs: Record<string, unknown>; effect?: ProcessEffect }
      try {
        out = await this.runConnector(svc.node, state.variables, ctx)
      } catch (e) {
        // Conector de domínio falhou: instância para em ERRO (o token do serviceTask
        // permanece parado). Guardamos a causa nas variáveis para diagnóstico.
        const msg = msgOf(e)
        state = { ...state, variables: { ...state.variables, __connectorError: msg } }
        return { state, tasksToCreate, compensations, completed: false, errored: msg }
      }
      // Registra o EFEITO deste passo — sempre, não só quando compensável. É este
      // registro que liga o processo ao contrato/parceiro que ele produziu, e é dele
      // que o cancelamento parte para desfazer. `compensable` guarda a marcação do
      // desenhista, que continua governando só a DEVOLUÇÃO.
      if (out.effect) {
        compensations.push({
          nodeId: svc.node.id,
          connector: out.effect.connector,
          undoData: out.effect.undoData as Record<string, unknown>,
          entityType: out.effect.entityType,
          entityId: out.effect.entityId,
          kind: out.effect.kind,
          compensable: svc.node.onReturn === 'COMPENSATE',
        })
      }
      // Retomada do token após o conector: erro do motor aqui também vira ERRO.
      try {
        const next = completeToken(graph, state, svc.token.id, out.outputs, runtime)
        state = next.state
        absorb(next.effects)
      } catch (e) {
        if (e instanceof WfError) return engineErrored(state, msgOf(e))
        throw e
      }
    }

    return { state, tasksToCreate, compensations, completed, endedIncomplete }
  }

  /** Executa o conector de domínio de um serviceTask (nó `connector`). O resultado
   *  volta como VARIÁVEIS do processo (ex.: contratoId). É aqui que o passo final
   *  produz a entidade REAL (Contract/Partner), auditada, em vez de registro órfão.
   *  As variáveis coletadas nas atividades anteriores alimentam o DTO (por nome). */
  private async runConnector(
    node: WfNode,
    rawVars: Record<string, unknown>,
    ctx: ConnectorCtx,
  ): Promise<{ outputs: Record<string, unknown>; effect?: ProcessEffect }> {
    const actorName = ctx.actor?.name
    const actorId = ctx.actor?.sub
    // Re-liga as variáveis mapeadas no designer ao nome que o conector espera; sem
    // mapa, cai na convenção de nome (os reads abaixo não mudam).
    const vars = applyInputMap(node.connectorInputs, rawVars)
    switch (node.connector) {
      case undefined:
      case '':
        return { outputs: {} } // serviceTask sem conector = passo automático de passagem

      case 'partners.create': {
        const created = await this.partners.create(
          {
            categoria: str(vars.categoria) ?? 'PJ_BR',
            razaoSocial:
              str(vars.razaoSocial) ??
              str(vars.nome) ??
              str(vars.titulo) ??
              'Parceiro via processo',
            documento: str(vars.documento),
            nomeFantasia: str(vars.nomeFantasia),
            email: str(vars.email),
            contatos: [],
            enderecos: [],
            bancos: [],
            socios: [],
          } as unknown as Parameters<PartnersService['create']>[0],
          ctx.organizationId,
          actorName,
          actorId,
        )
        return {
          outputs: { partnerId: created.id, partnerStatus: created.status },
          effect: {
            connector: 'partners.create',
            entityType: 'PARTNER',
            entityId: created.id,
            kind: 'CREATE',
            undoData: { connector: 'partners.create', partnerId: created.id },
          },
        }
      }

      case 'contracts.create': {
        const created = await this.contracts.create(
          {
            numero: str(vars.numero) ?? '',
            titulo: str(vars.titulo) ?? str(vars.objeto) ?? 'Contrato via processo',
            tipo: str(vars.tipo) ?? 'SERVICO',
            natureza: str(vars.natureza),
            descricao: str(vars.descricao),
            valorTotal: numOr(vars.valor ?? vars.valorTotal),
            moeda: str(vars.moeda),
            inicioVigencia: str(vars.inicioVigencia),
            terminoVigencia: str(vars.terminoVigencia),
          } as unknown as Parameters<ContractsService['create']>[0],
          ctx.organizationId,
          actorName,
          actorId,
        )
        return {
          outputs: { contratoId: created.id, contratoNumero: created.numero },
          effect: {
            connector: 'contracts.create',
            entityType: 'CONTRACT',
            entityId: created.id,
            kind: 'CREATE',
            undoData: {
              connector: 'contracts.create',
              contratoId: created.id,
              numero: created.numero,
            },
          },
        }
      }

      case 'contracts.aditivo': {
        // Registra um termo aditivo NO contrato-alvo (prorrogação/reajuste). O alvo
        // vem de uma variável (contratoId), tipicamente selecionada numa atividade
        // anterior ou produzida por um contracts.create do mesmo fluxo.
        const contratoId = resolveContractId(vars)
        if (!contratoId)
          throw new BadRequestException('Aditivo sem contrato-alvo (defina a variável contratoId)')
        const atual = await this.prisma.contract.findFirst({
          where: { id: contratoId, organizationId: ctx.organizationId },
          select: { aditivos: true },
        })
        if (!atual) throw new NotFoundException('Contrato-alvo do aditivo não encontrado')
        const existentes = Array.isArray(atual.aditivos) ? (atual.aditivos as unknown[]) : []
        const hoje = new Date().toISOString().slice(0, 10)
        const novo = aditivoFromVars(vars, randomUUID(), hoje)
        // ATIVO por padrão → applyAditivos passa a refletir término/valor na vigência.
        const updated = await this.contracts.update(
          contratoId,
          { aditivos: [...existentes, novo], motivo: str(vars.motivo) } as unknown as Parameters<
            ContractsService['update']
          >[1],
          ctx.organizationId,
          actorName,
          actorId,
        )
        // inversa: devolver ESTE aditivo (por id) para rascunho no contrato-alvo
        return {
          outputs: { contratoId, aditivoId: novo.id, contratoSituacao: updated.situacao },
          effect: {
            connector: 'contracts.aditivo',
            entityType: 'CONTRACT',
            entityId: contratoId,
            kind: 'ADITIVO',
            undoData: { connector: 'contracts.aditivo', contratoId, aditivoId: novo.id },
          },
        }
      }

      case 'contracts.distrato': {
        // Rescinde o contrato-alvo: transição de situação → RESCINDIDO (o motivo
        // acompanha a auditoria da transição). É o mesmo update() do domínio.
        const contratoId = resolveContractId(vars)
        if (!contratoId)
          throw new BadRequestException('Distrato sem contrato-alvo (defina a variável contratoId)')
        const motivo = str(vars.motivo) ?? str(vars.motivoDistrato) ?? str(vars.justificativa)
        // captura a situação ANTES para a compensação restaurá-la (não assumir VIGENTE)
        const prev = await this.prisma.contract.findFirst({
          where: { id: contratoId, organizationId: ctx.organizationId },
          select: { situacao: true },
        })
        const updated = await this.contracts.update(
          contratoId,
          { situacao: 'RESCINDIDO', motivo } as unknown as Parameters<
            ContractsService['update']
          >[1],
          ctx.organizationId,
          actorName,
          actorId,
        )
        return {
          outputs: { contratoId, contratoSituacao: updated.situacao },
          effect: {
            connector: 'contracts.distrato',
            entityType: 'CONTRACT',
            entityId: contratoId,
            kind: 'DISTRATO',
            undoData: {
              connector: 'contracts.distrato',
              contratoId,
              prevSituacao: prev?.situacao ?? 'VIGENTE',
            },
          },
        }
      }

      case 'partners.activate': {
        // Aprova/ativa o parceiro-alvo (onboarding): status → ATIVO. Alvo por variável
        // (partnerId), normalmente produzida por um partners.create anterior no fluxo.
        const partnerId = resolvePartnerId(vars)
        if (!partnerId)
          throw new BadRequestException('Ativação sem parceiro-alvo (defina a variável partnerId)')
        // captura o status ANTES para a compensação restaurá-lo
        const prevP = await this.prisma.partner.findFirst({
          where: { id: partnerId, organizationId: ctx.organizationId },
          select: { status: true },
        })
        const updated = await this.partners.update(
          partnerId,
          { status: 'ATIVO', motivo: str(vars.motivo) } as unknown as Parameters<
            PartnersService['update']
          >[1],
          ctx.organizationId,
          actorName,
          actorId,
        )
        return {
          outputs: { partnerId, partnerStatus: updated.status },
          effect: {
            connector: 'partners.activate',
            entityType: 'PARTNER',
            entityId: partnerId,
            kind: 'ACTIVATE',
            undoData: {
              connector: 'partners.activate',
              partnerId,
              prevStatus: prevP?.status ?? 'EM_CADASTRAMENTO',
            },
          },
        }
      }

      default:
        throw new BadRequestException(`Conector desconhecido: ${node.connector}`)
    }
  }

  /** Conectores com INVERSA definida — os únicos que podem receber onReturn=COMPENSATE.
   *  A ativação valida contra esta lista; a devolução chama `runCompensator`. */
  private static readonly COMPENSABLE = new Set([
    'contracts.aditivo',
    'contracts.distrato',
    'partners.activate',
  ])

  // ── Efeitos do processo sobre o domínio ─────────────────────────────────────

  /** Foto do contrato para decidir se dá para cancelá-lo sem perguntar. */
  private async contractSnapshot(
    contratoId: string,
    organizationId: string,
  ): Promise<ContractSnapshot | null> {
    const c = await this.prisma.contract.findFirst({
      where: { id: contratoId, organizationId },
      select: {
        situacao: true,
        aditivos: true,
        pagamentos: true,
        recebimentos: true,
        documentos: true,
      },
    })
    if (!c) return null
    const tem = (v: unknown) => Array.isArray(v) && v.length > 0
    return {
      situacao: c.situacao,
      temMovimento:
        tem(c.aditivos) || tem(c.pagamentos) || tem(c.recebimentos) || tem(c.documentos),
    }
  }

  /** Rótulo humano da entidade, para as telas de confirmação. */
  private async labelOf(
    entityType: string,
    entityId: string,
    organizationId: string,
  ): Promise<string> {
    if (entityType === 'CONTRACT') {
      const c = await this.prisma.contract.findFirst({
        where: { id: entityId, organizationId },
        select: { numero: true, titulo: true },
      })
      return c ? c.numero || c.titulo || entityId : '(removido)'
    }
    const p = await this.prisma.partner.findFirst({
      where: { id: entityId, organizationId },
      select: { razaoSocial: true },
    })
    return p?.razaoSocial ?? '(removido)'
  }

  /** O que o cancelamento deste processo vai fazer no domínio — ANTES de fazer.
   *  Uma ação que mexe em contrato não pode ser um botão que só responde "pronto". */
  async cancelPreview(instanceId: string, organizationId: string) {
    const efeitos = await this.prisma.workflowCompensation.findMany({
      where: { instanceId, undoneAt: null },
      orderBy: { createdAt: 'asc' },
    })
    const itens: EffectPlanItem[] = []
    for (const e of efeitos) {
      const kind = (e.kind ?? '') as EffectKind
      const entityType = (e.entityType ?? '') as EntityType
      if (!kind || !entityType || !e.entityId) continue
      const rotulo = await this.labelOf(entityType, e.entityId, organizationId)
      if (!isRevertible(kind, entityType)) {
        itens.push({
          effectId: e.id,
          kind,
          entityType,
          entityId: e.entityId,
          descricao: describeRevert(kind, entityType, rotulo),
          requerConfirmacao: false,
        })
        continue
      }
      let requerConfirmacao = false
      let aviso: string | undefined
      if (kind === 'CREATE' && entityType === 'CONTRACT') {
        const snap = await this.contractSnapshot(e.entityId, organizationId)
        if (snap) ({ requerConfirmacao, aviso } = planContractCreate(snap))
      }
      itens.push({
        effectId: e.id,
        kind,
        entityType,
        entityId: e.entityId,
        descricao: describeRevert(kind, entityType, rotulo),
        requerConfirmacao,
        aviso,
      })
    }

    // OUTROS processos vivos sobre as mesmas entidades. Sem isto, cancelar o processo
    // que criou o contrato podia CANCELAR um contrato que outro processo está usando
    // agora — e ninguém ficava sabendo.
    const alvos = [
      ...new Set(itens.filter((i) => isRevertible(i.kind, i.entityType)).map((i) => i.entityId)),
    ]
    const dependentes = await this.processosVivosSobre(alvos, organizationId, instanceId)

    return {
      efeitos: itens,
      dependentes,
      requerConfirmacao: itens.some((i) => i.requerConfirmacao) || dependentes.length > 0,
    }
  }

  /** Processos EM CURSO (fora este) que tocam alguma destas entidades.
   *
   *  Duas formas de "tocar": já produziu efeito sobre ela (registro de efeito) ou
   *  carrega o id nas variáveis do estado — o processo que ainda vai lançar o aditivo
   *  conta tanto quanto o que já lançou. A busca por variável usa LIKE no JSON do
   *  estado: não é elegante, mas é o único índice que temos sobre o conteúdo do
   *  estado, e o conjunto de instâncias vivas é pequeno por natureza. */
  private async processosVivosSobre(
    entityIds: string[],
    organizationId: string,
    excetoInstanceId: string,
  ) {
    if (entityIds.length === 0) return []

    const vivos = { in: ['RUNNING', 'ERROR'] }
    const [porEfeito, porVariavel] = await Promise.all([
      this.prisma.workflowCompensation.findMany({
        where: {
          entityId: { in: entityIds },
          instanceId: { not: excetoInstanceId },
          instance: { status: vivos, processDefinition: { organizationId } },
        },
        select: { instanceId: true, entityId: true },
      }),
      this.prisma.processInstance.findMany({
        where: {
          id: { not: excetoInstanceId },
          status: vivos,
          processDefinition: { organizationId },
          OR: entityIds.map((id) => ({ state: { contains: id } })),
        },
        select: { id: true, state: true },
      }),
    ])

    const ids = new Set<string>([
      ...porEfeito.map((e) => e.instanceId),
      ...porVariavel.map((i) => i.id),
    ])
    if (ids.size === 0) return []

    const instancias = await this.prisma.processInstance.findMany({
      where: { id: { in: [...ids] } },
      include: {
        processDefinition: { select: { name: true } },
        tasks: { where: { status: 'PENDING' }, select: { name: true, nodeId: true }, take: 1 },
      },
      orderBy: { numero: 'asc' },
    })

    return instancias.map((i) => ({
      instanceId: i.id,
      numero: i.numero,
      processName: i.processDefinition.name,
      status: i.status,
      etapaAtual: i.tasks[0]?.name ?? i.tasks[0]?.nodeId ?? null,
    }))
  }

  /** Desfaz UM efeito e devolve o estado em que a entidade ficou (a "foto" que a
   *  reabertura confere antes de restaurar). */
  private async revertEffect(
    e: {
      id: string
      kind: string | null
      entityType: string | null
      entityId: string | null
      undoData: unknown
    },
    ctx: ConnectorCtx,
  ): Promise<{ before?: string; after?: string } | null> {
    const undo = (e.undoData ?? {}) as Record<string, unknown>
    const kind = (e.kind ?? '') as EffectKind
    const entityType = (e.entityType ?? '') as EntityType
    if (!e.entityId || !isRevertible(kind, entityType)) return null
    const actorName = ctx.actor?.name
    const actorId = ctx.actor?.sub
    const motivo = 'Processo cancelado'

    switch (kind) {
      case 'CREATE': {
        // contrato criado pelo processo → situação CANCELADO (não apaga: o número
        // já foi emitido e o histórico precisa explicar o que houve com ele)
        const atual = await this.prisma.contract.findFirst({
          where: { id: e.entityId, organizationId: ctx.organizationId },
          select: { situacao: true },
        })
        if (!atual) return null
        await this.contracts.update(
          e.entityId,
          { situacao: 'CANCELADO', motivo } as never,
          ctx.organizationId,
          actorName,
          actorId,
        )
        return { before: atual.situacao, after: 'CANCELADO' }
      }
      case 'ADITIVO': {
        // volta o aditivo para RASCUNHO em vez de apagá-lo: preserva o preenchimento
        // e o núcleo já garante que rascunho não aplica efeito no contrato.
        const contratoId = String(undo.contratoId ?? e.entityId)
        const aditivoId = String(undo.aditivoId ?? '')
        const c = await this.prisma.contract.findFirst({
          where: { id: contratoId, organizationId: ctx.organizationId },
          select: { aditivos: true },
        })
        if (!c) return null
        const lista = Array.isArray(c.aditivos)
          ? (c.aditivos as Array<Record<string, unknown>>)
          : []
        const alvo = lista.find((a) => a?.id === aditivoId)
        if (!alvo) return null
        const before = String(alvo.situacao ?? 'ATIVO')
        if (before === 'RASCUNHO') return { before, after: 'RASCUNHO' }
        const novos = lista.map((a) => (a?.id === aditivoId ? { ...a, situacao: 'RASCUNHO' } : a))
        await this.contracts.update(
          contratoId,
          { aditivos: novos, motivo } as never,
          ctx.organizationId,
          actorName,
          actorId,
        )
        return { before, after: 'RASCUNHO' }
      }
      case 'DISTRATO': {
        const contratoId = String(undo.contratoId ?? e.entityId)
        const prevSituacao = String(undo.prevSituacao ?? 'VIGENTE')
        const atual = await this.prisma.contract.findFirst({
          where: { id: contratoId, organizationId: ctx.organizationId },
          select: { situacao: true },
        })
        if (!atual) return null
        await this.contracts.update(
          contratoId,
          { situacao: prevSituacao, motivo } as never,
          ctx.organizationId,
          actorName,
          actorId,
        )
        return { before: atual.situacao, after: prevSituacao }
      }
      case 'ACTIVATE': {
        const partnerId = String(undo.partnerId ?? e.entityId)
        const prevStatus = String(undo.prevStatus ?? 'EM_CADASTRAMENTO')
        const atual = await this.prisma.partner.findFirst({
          where: { id: partnerId, organizationId: ctx.organizationId },
          select: { status: true },
        })
        if (!atual) return null
        await this.partners.update(
          partnerId,
          { status: prevStatus, motivo } as never,
          ctx.organizationId,
          actorName,
          actorId,
        )
        return { before: atual.status, after: prevStatus }
      }
      default:
        return null
    }
  }

  /** Refaz UM efeito desfeito pelo cancelamento — restaura o estado do INSTANTE do
   *  cancelamento (não reexecuta o conector: reexecutar duplicaria aditivo).
   *  Recusa quando a entidade mudou por outra via nesse meio-tempo. */
  private async restoreEffect(
    e: {
      kind: string | null
      entityType: string | null
      entityId: string | null
      undoData: unknown
    },
    ctx: ConnectorCtx,
  ): Promise<{ ok: boolean; conflito?: string }> {
    const undo = (e.undoData ?? {}) as Record<string, unknown>
    const kind = (e.kind ?? '') as EffectKind
    const entityType = (e.entityType ?? '') as EntityType
    if (!e.entityId || !isRevertible(kind, entityType)) return { ok: true }
    const before = undo.revertedFrom as string | undefined // estado antes do cancelamento
    const after = undo.revertedTo as string | undefined // estado deixado pelo cancelamento
    if (!before) return { ok: true } // cancelamento anterior a esta feature: nada a refazer
    const actorName = ctx.actor?.name
    const actorId = ctx.actor?.sub
    const motivo = 'Cancelamento do processo desfeito'

    if (kind === 'ADITIVO') {
      const contratoId = String(undo.contratoId ?? e.entityId)
      const aditivoId = String(undo.aditivoId ?? '')
      const c = await this.prisma.contract.findFirst({
        where: { id: contratoId, organizationId: ctx.organizationId },
        select: { aditivos: true },
      })
      if (!c) return { ok: false, conflito: 'O contrato deste aditivo não existe mais.' }
      const lista = Array.isArray(c.aditivos) ? (c.aditivos as Array<Record<string, unknown>>) : []
      const alvo = lista.find((a) => a?.id === aditivoId)
      if (!alvo) return { ok: false, conflito: 'O aditivo foi removido depois do cancelamento.' }
      if (!isUntouched(String(alvo.situacao ?? ''), after)) {
        return {
          ok: false,
          conflito: `O aditivo está como ${String(alvo.situacao)} — alguém o alterou depois do cancelamento.`,
        }
      }
      const novos = lista.map((a) => (a?.id === aditivoId ? { ...a, situacao: before } : a))
      await this.contracts.update(
        contratoId,
        { aditivos: novos, motivo } as never,
        ctx.organizationId,
        actorName,
        actorId,
      )
      return { ok: true }
    }

    if (entityType === 'CONTRACT') {
      const atual = await this.prisma.contract.findFirst({
        where: { id: e.entityId, organizationId: ctx.organizationId },
        select: { situacao: true },
      })
      if (!atual) return { ok: false, conflito: 'O contrato não existe mais.' }
      if (!isUntouched(atual.situacao, after)) {
        return {
          ok: false,
          conflito: `O contrato está ${atual.situacao} — alguém o alterou depois do cancelamento.`,
        }
      }
      await this.contracts.update(
        e.entityId,
        { situacao: before, motivo } as never,
        ctx.organizationId,
        actorName,
        actorId,
      )
      return { ok: true }
    }

    const atual = await this.prisma.partner.findFirst({
      where: { id: e.entityId, organizationId: ctx.organizationId },
      select: { status: true },
    })
    if (!atual) return { ok: false, conflito: 'O parceiro não existe mais.' }
    if (!isUntouched(atual.status, after)) {
      return {
        ok: false,
        conflito: `O parceiro está ${atual.status} — alguém o alterou depois do cancelamento.`,
      }
    }
    await this.partners.update(
      e.entityId,
      { status: before, motivo } as never,
      ctx.organizationId,
      actorName,
      actorId,
    )
    return { ok: true }
  }

  /** Roda a inversa de uma ação compensável (desfaz o efeito de domínio). Usada na
   *  devolução, ANTES de reabrir a etapa anterior. Idempotente onde dá (ex.: remover
   *  um aditivo que já não existe é no-op). */
  private async runCompensator(undoData: Record<string, unknown>, ctx: ConnectorCtx) {
    const actorName = ctx.actor?.name
    const actorId = ctx.actor?.sub
    const connector = String(undoData.connector ?? '')
    switch (connector) {
      case 'contracts.aditivo': {
        /* Devolve ESTE aditivo para RASCUNHO em vez de APAGÁ-LO (era o comportamento
           anterior). Rascunho não aplica efeito no contrato — o núcleo garante —, e
           preserva o que alguém preencheu: devolver o processo é pedir correção, não
           mandar refazer do zero. Se a etapa rodar de novo, o aditivo volta a ATIVO. */
        const contratoId = String(undoData.contratoId ?? '')
        const aditivoId = String(undoData.aditivoId ?? '')
        const atual = await this.prisma.contract.findFirst({
          where: { id: contratoId, organizationId: ctx.organizationId },
          select: { aditivos: true },
        })
        if (!atual) return // contrato sumiu → nada a desfazer
        const existentes = Array.isArray(atual.aditivos)
          ? (atual.aditivos as Array<Record<string, unknown>>)
          : []
        const alvo = existentes.find((a) => a?.id === aditivoId)
        if (!alvo || alvo.situacao === 'RASCUNHO') return // já não vale (no-op)
        const novos = existentes.map((a) =>
          a?.id === aditivoId ? { ...a, situacao: 'RASCUNHO' } : a,
        )
        await this.contracts.update(
          contratoId,
          {
            aditivos: novos,
            motivo: 'Compensação: devolução do processo',
          } as unknown as Parameters<ContractsService['update']>[1],
          ctx.organizationId,
          actorName,
          actorId,
        )
        return
      }
      case 'contracts.distrato': {
        // restaura a situação anterior ao distrato
        const contratoId = String(undoData.contratoId ?? '')
        const prevSituacao = String(undoData.prevSituacao ?? '')
        if (!contratoId || !prevSituacao) return
        await this.contracts.update(
          contratoId,
          {
            situacao: prevSituacao,
            motivo: 'Compensação: devolução do processo',
          } as unknown as Parameters<ContractsService['update']>[1],
          ctx.organizationId,
          actorName,
          actorId,
        )
        return
      }
      case 'partners.activate': {
        // restaura o status anterior à ativação
        const partnerId = String(undoData.partnerId ?? '')
        const prevStatus = String(undoData.prevStatus ?? '')
        if (!partnerId || !prevStatus) return
        await this.partners.update(
          partnerId,
          {
            status: prevStatus,
            motivo: 'Compensação: devolução do processo',
          } as unknown as Parameters<PartnersService['update']>[1],
          ctx.organizationId,
          actorName,
          actorId,
        )
        return
      }
      default:
        throw new BadRequestException(`Ação "${connector}" não tem compensação definida`)
    }
  }

  // ── Persistência auxiliar ────────────────────────────────────────────────────

  /** Grava o log de EFEITOS das ações automáticas que rodaram (o que produziram e
   *  como desfazer). `compensable` marca as que a DEVOLUÇÃO pode desfazer; o
   *  cancelamento desfaz todas que tenham inversa. */
  private async persistCompensations(
    client: Pick<PrismaService, 'workflowCompensation'>,
    instanceId: string,
    comps: Array<{
      nodeId: string
      connector: string
      undoData: Record<string, unknown>
      entityType?: string
      entityId?: string
      kind?: string
      compensable?: boolean
    }>,
  ) {
    if (comps.length === 0) return
    await client.workflowCompensation.createMany({
      data: comps.map((c) => ({
        instanceId,
        nodeId: c.nodeId,
        connector: c.connector,
        undoData: c.undoData,
        entityType: c.entityType ?? null,
        entityId: c.entityId ?? null,
        kind: c.kind ?? null,
        compensable: c.compensable ?? false,
      })) as never,
    })
  }

  /** Grava as tarefas do lote e DEVOLVE o que criou, para quem chamou notificar os
   *  executores depois do commit (nunca dentro da transação: um sininho lento ou
   *  fora do ar não pode segurar — nem desfazer — o avanço do processo).
   *  Os ids são gerados aqui porque `createMany` não devolve as linhas criadas. */
  private async persistTasks(
    client: Pick<PrismaService, 'workflowTask'>,
    instanceId: string,
    tasks: Array<{ token: { id: string; nodeId: string }; node: WfNode }>,
    organizationId: string,
    variables: Record<string, unknown>,
  ): Promise<TaskNotice[]> {
    if (tasks.length === 0) return []
    // Calendário comercial da org (uma leitura por lote) para o prazo em dias/horas úteis.
    const cal = await this.calendar.get(organizationId)
    // Resolve o executor (papel+entidade → usuário[]) de cada tarefa ANTES de gravar.
    const rows = await Promise.all(
      tasks.map(async ({ token, node }) => {
        const ex: ExecutorResolvido = await this.executores.resolver(
          node,
          organizationId,
          variables,
        )
        return {
          id: randomUUID(),
          instanceId,
          tokenId: token.id,
          nodeId: node.id,
          name: node.name ?? null,
          role: node.role ?? null,
          assignee: node.assignee ?? null,
          assignees: ex.assignees,
          // por que foi para quem foi (executor pelo contrato) e se ninguém foi achado
          executorNota: ex.nota,
          semExecutor: ex.semExecutor,
          formRef: node.formRef ?? null,
          dueAt: this.dueAtFor(node, cal),
          status: 'PENDING',
        }
      }),
    )
    await client.workflowTask.createMany({ data: rows as never })
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      instanceId,
      assignees: recipientsOf(r),
      dueAt: r.dueAt,
    }))
  }

  /** Resolve o executor de uma atividade (papel de PESSOA + entidade) em uma lista de
   *  usuários responsáveis. A entidade vem FIXA (id do desenho) ou por VARIÁVEL (id
   *  lido de uma variável do processo). ORG = papel global (sem entidade). Pool vazio
   *  (papel sem responsável cadastrado, ou variável ausente) → tarefa fica ABERTA. */
  private async resolveExecutor(
    node: WfNode,
    organizationId: string,
    variables: Record<string, unknown>,
  ): Promise<string[]> {
    return (await this.executores.resolver(node, organizationId, variables)).assignees
  }

  private pendingTasks(instanceId: string) {
    return this.prisma.workflowTask.findMany({
      where: { instanceId, status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
    })
  }
}
