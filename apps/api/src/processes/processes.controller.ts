import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common'
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger'
import { ProcessesService } from './processes.service'
import { CreateProcessDto } from './dto/create-process.dto'
import { UpdateProcessDto } from './dto/update-process.dto'
import { CurrentOrg } from '../auth/current-org.decorator'
import { CurrentUser, CurrentUserData } from '../auth/current-user.decorator'
import { Roles } from '../auth/roles.decorator'
import { RolesGuard } from '../auth/roles.guard'
import { Autenticado } from '../auth/acesso.decorators'

@ApiTags('processes')
@ApiBearerAuth()
@Autenticado()
@Controller('processes')
export class ProcessesController {
  constructor(private readonly processesService: ProcessesService) {}

  @Get()
  @ApiOperation({ summary: 'Lista processos da organização (?arquivados=1 inclui os arquivados)' })
  findAll(@CurrentOrg() organizationId: string, @Query('arquivados') arquivados?: string) {
    return this.processesService.findAll(
      organizationId,
      arquivados === '1' || arquivados === 'true',
    )
  }

  @Get('iniciaveis')
  @ApiOperation({ summary: 'Workflows ativos que quem chama pode iniciar (regra "Quem inicia")' })
  iniciaveis(@CurrentOrg() organizationId: string, @CurrentUser() actor: CurrentUserData) {
    return this.processesService.iniciaveis(organizationId, actor)
  }

  @Get(':id/contratos-para-iniciar')
  @ApiOperation({
    summary: '"Qual contrato?": contratos vivos em que quem chama pode iniciar este workflow',
  })
  contratosParaIniciar(
    @Param('id') id: string,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.processesService.contratosParaIniciar(id, organizationId, actor)
  }

  @Get(':id')
  @ApiOperation({ summary: 'Busca processo por ID' })
  findOne(@Param('id') id: string, @CurrentOrg() organizationId: string) {
    return this.processesService.findOne(id, organizationId)
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Cria novo processo — admin' })
  create(
    @Body() dto: CreateProcessDto,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.processesService.create(dto, organizationId, { name: actor.name, sub: actor.sub })
  }

  @Get(':id/inicio')
  @ApiOperation({
    summary: 'Prévia de início: onde a pessoa entra, quem recebe e o tamanho do fluxo',
  })
  resumoInicio(@Param('id') id: string, @CurrentOrg() organizationId: string) {
    return this.processesService.resumoInicio(id, organizationId)
  }

  @Get(':id/versions')
  @ApiOperation({ summary: 'Versões guardadas da definição (para restaurar)' })
  versions(@Param('id') id: string, @CurrentOrg() organizationId: string) {
    return this.processesService.listVersions(id, organizationId)
  }

  @Get(':id/audit')
  @ApiOperation({ summary: 'Auditoria da definição: quem alterou o desenho e quando' })
  audit(@Param('id') id: string, @CurrentOrg() organizationId: string) {
    return this.processesService.listAudit(id, organizationId)
  }

  @Post(':id/versions/:versionId/restore')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Repõe uma versão anterior da definição — admin' })
  restore(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.processesService.restoreVersion(id, versionId, organizationId, {
      name: actor.name,
      sub: actor.sub,
    })
  }

  @Patch(':id/activate')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Ativa processo e gera módulo dinâmico — admin' })
  activate(
    @Param('id') id: string,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.processesService.activate(id, organizationId, { name: actor.name, sub: actor.sub })
  }

  @Patch(':id/inactivate')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Inativa um workflow ativo (sai de "Novo processo") — admin' })
  inactivate(
    @Param('id') id: string,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.processesService.inactivate(id, organizationId, {
      name: actor.name,
      sub: actor.sub,
    })
  }

  @Patch(':id/reactivate')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Reativa um workflow inativo — admin' })
  reactivate(
    @Param('id') id: string,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.processesService.reactivate(id, organizationId, {
      name: actor.name,
      sub: actor.sub,
    })
  }

  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @ApiOperation({ summary: 'Edita um processo (diagrama/campos volta a Rascunho) — admin' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProcessDto,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.processesService.update(id, organizationId, dto, {
      name: actor.name,
      sub: actor.sub,
    })
  }

  /* "Excluir" virou "Arquivar" (L-04, decisão do PO de 29/11/2026): nada é apagado. Arquivar
     e restaurar são do administrador. */
  @Post(':id/arquivar')
  @Roles('admin')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Arquiva o workflow (some das listas; nada é apagado) — admin' })
  arquivar(
    @Param('id') id: string,
    @Body() body: { motivo?: string },
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.processesService.arquivar(
      id,
      organizationId,
      { name: actor.name, sub: actor.sub },
      body?.motivo,
    )
  }

  @Post(':id/restaurar')
  @Roles('admin')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Restaura o workflow arquivado — admin' })
  restaurar(
    @Param('id') id: string,
    @CurrentOrg() organizationId: string,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.processesService.restaurar(id, organizationId, { name: actor.name, sub: actor.sub })
  }
}
