import { Controller, Post, Patch, Get, Param, Body, Query, UseGuards } from '@nestjs/common'
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger'
import { InstancesService } from './instances.service'
import { StartInstanceDto } from './dto/start-instance.dto'
import { CompleteTaskDto } from './dto/complete-task.dto'
import { LinkTaskEntityDto } from './dto/link-task-entity.dto'
import { ReturnTaskDto } from './dto/return-task.dto'
import { AssignTaskDto } from './dto/assign-task.dto'
import { CancelInstanceDto } from './dto/cancel-instance.dto'
import { TransferTasksDto } from './dto/transfer-tasks.dto'
import { PreviewExecutorDto, PessoasDoExecutorDto } from './dto/preview-executor.dto'
import { CurrentOrg } from '../auth/current-org.decorator'
import { CurrentUser, type CurrentUserData } from '../auth/current-user.decorator'
import { Roles } from '../auth/roles.decorator'
import { RolesGuard } from '../auth/roles.guard'
import { Autenticado } from '../auth/acesso.decorators'

@ApiTags('instances')
@ApiBearerAuth()
@Autenticado()
@Controller('instances')
export class InstancesController {
  constructor(private readonly instancesService: InstancesService) {}

  @Post()
  @ApiOperation({ summary: 'Inicia uma nova instância de processo' })
  start(
    @Body() dto: StartInstanceDto,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.start(dto, organizationId, actor)
  }

  /* "Testar com um contrato" do editor de workflow (admin, como o editor): para quem a
     atividade iria HOJE naquele contrato — nada é gravado. Rota estática antes de ':id'. */
  @Post('executor-preview')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Prévia do executor pelo contrato (editor de workflow) — admin' })
  previewExecutor(@Body() dto: PreviewExecutorDto, @CurrentOrg() organizationId: string) {
    return this.instancesService.preverExecutor(organizationId, dto.executor, dto.contratoId)
  }

  /* "Quem recebe hoje" do editor de workflow (admin, como o editor): executor fixo ou global,
     sem precisar de contrato. Responde `pessoas: null` quando depende do processo. */
  @Post('executor-pessoas')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Quem receberia a atividade hoje (executor fixo) — admin' })
  pessoasDoExecutor(@Body() dto: PessoasDoExecutorDto, @CurrentOrg() organizationId: string) {
    return this.instancesService.pessoasDoExecutor(organizationId, dto.executor)
  }

  // Monitoramento (visão gerencial) — admin. Filtra por status (ex.: ?status=ERROR).
  @Get()
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({
    summary: 'Lista instâncias da org para monitoramento (filtra por status) — admin',
  })
  list(
    @CurrentOrg() organizationId: string,
    @Query('status') status?: string,
    @Query('id') id?: string,
  ) {
    return this.instancesService.listInstances(organizationId, { status, id })
  }

  // Rota estática ANTES da param `:id` para não colidir com ela.
  @Get('tasks')
  @ApiOperation({ summary: 'Caixa de tarefas: minhas tarefas (padrão) ou todas (mine=false)' })
  listTasks(
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
    @Query('status') status?: string,
    @Query('mine') mine?: string,
  ) {
    return this.instancesService.listTasks(organizationId, {
      status: status || 'PENDING',
      mine: mine !== 'false',
      actor,
    })
  }

  // Rota estática ANTES de `:id`. Gargalos/métricas por etapa — admin.
  @Get('metrics')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Métricas de gargalo: etapas mais lentas (tempo médio) — admin' })
  metrics(@CurrentOrg() organizationId: string) {
    return this.instancesService.stepMetrics(organizationId)
  }

  @Patch('tasks/:taskId/complete')
  @ApiOperation({ summary: 'Conclui uma tarefa (userTask) e avança o motor' })
  completeTask(
    @Param('taskId') taskId: string,
    @Body() dto: CompleteTaskDto,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.completeTask(taskId, dto, organizationId, actor)
  }

  /* A Tela gravou a entidade: o vínculo fica na TAREFA desde já, não só na memória da aba.
     Sem isto, fechar a aba antes de concluir (ou ter a conclusão recusada) e reabrir
     mostrava o formulário vazio — e o segundo "Salvar" criava um contrato duplicado. */
  @Patch('tasks/:taskId/entity')
  @ApiOperation({ summary: 'Vincula à tarefa a entidade gravada pela Tela (antes de concluir)' })
  linkTaskEntity(
    @Param('taskId') taskId: string,
    @Body() dto: LinkTaskEntityDto,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.linkTaskEntity(taskId, dto.entityId, organizationId, actor)
  }

  // Rotas de DEVOLUÇÃO — ficam sob `tasks/`, antes da param `:id`, para não colidir.
  @Get('tasks/:taskId/restricao-de-partes')
  @ApiOperation({
    summary: 'Contrato novo na tarefa: entidades permitidas por parte (regra "Quem inicia")',
  })
  restricaoDePartes(@Param('taskId') taskId: string, @CurrentOrg() organizationId: string) {
    return this.instancesService.restricaoDePartes(taskId, organizationId)
  }

  @Get('tasks/:taskId/return-targets')
  @ApiOperation({
    summary:
      'Etapas anteriores para onde a tarefa pode ser devolvida (inclui bloqueadas, com motivo)',
  })
  returnTargets(
    @Param('taskId') taskId: string,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.returnTargetsFor(taskId, organizationId, actor)
  }

  @Post('tasks/:taskId/return')
  @ApiOperation({ summary: 'Devolve o processo para uma etapa anterior (motivo obrigatório)' })
  returnTask(
    @Param('taskId') taskId: string,
    @Body() dto: ReturnTaskDto,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.returnTask(taskId, dto, organizationId, actor)
  }

  // Rotas estáticas de transferência em massa — antes de qualquer `:id`.
  @Get('transfer-preview')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Tarefas pendentes que seriam movidas de um usuário — admin' })
  transferPreview(@CurrentOrg() organizationId: string, @Query('fromUserId') fromUserId: string) {
    return this.instancesService.previewTransfer(organizationId, fromUserId)
  }

  @Post('transfer')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({
    summary:
      'Transfere todas as tarefas pendentes de um usuário para outro (motivo obrigatório) — admin',
  })
  transfer(
    @Body() dto: TransferTasksDto,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.transferTasks(dto, organizationId, actor)
  }

  @Get('tasks/:taskId/delegate-candidates')
  @ApiOperation({
    summary: 'Quem pode receber esta tarefa por delegação (usuários do papel previsto no workflow)',
  })
  delegateCandidates(
    @Param('taskId') taskId: string,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.delegateCandidates(taskId, organizationId, actor)
  }

  @Get('tasks/:taskId/delegate-candidates/all')
  @ApiOperation({ summary: 'Lista completa da organização para delegar fora do papel — admin' })
  delegateCandidatesAll(
    @Param('taskId') taskId: string,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.delegateCandidatesAll(taskId, organizationId, actor)
  }

  @Patch('tasks/:taskId/assign')
  @ApiOperation({
    summary: 'Delega a tarefa a outro usuário (motivo obrigatório) — executor atual ou admin',
  })
  assignTask(
    @Param('taskId') taskId: string,
    @Body() dto: AssignTaskDto,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.assignTask(taskId, dto, organizationId, actor)
  }

  @Get(':id')
  @ApiOperation({ summary: 'Busca instância com estado, grafo e tarefas pendentes' })
  getWithContext(@Param('id') id: string, @CurrentOrg() organizationId: string) {
    return this.instancesService.getInstanceWithContext(id, organizationId)
  }

  // Sem RolesGuard de propósito: quem INICIOU o processo também pode cancelá-lo —
  // a regra fica no service, que conhece o dono da instância.
  @Patch(':id/cancel')
  @ApiOperation({
    summary: 'Cancela uma instância em execução ou com erro, com motivo — admin ou quem iniciou',
  })
  cancel(
    @Param('id') id: string,
    @Body() dto: CancelInstanceDto,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.cancel(id, organizationId, dto, actor)
  }

  // Mesma regra do cancelamento (admin ou quem iniciou) — validada no service.
  @Patch(':id/uncancel')
  @ApiOperation({
    summary:
      'Desfaz o cancelamento: o processo volta de onde parou, com motivo — admin ou quem iniciou',
  })
  uncancel(
    @Param('id') id: string,
    @Body() dto: CancelInstanceDto,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.uncancel(id, dto, organizationId, actor)
  }

  @Get(':id/cancel-preview')
  @ApiOperation({
    summary: 'O que o cancelamento deste processo fará no domínio (contratos/parceiros afetados)',
  })
  cancelPreview(@Param('id') id: string, @CurrentOrg() organizationId: string) {
    return this.instancesService.cancelPreview(id, organizationId)
  }

  @Post(':id/retry')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Reprocessa a etapa automática que falhou (instância em ERRO) — admin' })
  retry(
    @Param('id') id: string,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.instancesService.retry(id, organizationId, actor)
  }

  @Post('sweep-overdue')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({
    summary:
      'Varre prazos das tarefas: avisa as que estão perto de vencer e escalona as vencidas (SLA) — admin',
  })
  async sweepOverdue(@CurrentOrg() organizationId: string) {
    const avisadas = await this.instancesService.sweepDueSoon(organizationId)
    const escalated = await this.instancesService.sweepOverdue(organizationId)
    const reavisadas = await this.instancesService.sweepOverdueReminders(organizationId)
    return { avisadas, escalated, reavisadas }
  }
}
