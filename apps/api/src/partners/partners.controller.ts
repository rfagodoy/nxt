import { Controller, Get, Post, Patch, Delete, Param, Body, Headers } from '@nestjs/common'
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger'
import { PartnersService } from './partners.service'
import { CreatePartnerDto } from './dto/create-partner.dto'
import { UpdatePartnerDto } from './dto/update-partner.dto'
import { QueryPartnersDto } from './dto/query-partners.dto'
import { CurrentOrg } from '../auth/current-org.decorator'
import { CurrentUser, CurrentUserData } from '../auth/current-user.decorator'
import { ConferenciaTelaService } from '../screens/conferencia-tela.service'
import { ScreensService } from '../screens/screens.service'
import { Autenticado } from '../auth/acesso.decorators'
import { Roles } from '../auth/roles.decorator'
import { PermissaoDadosPessoaisService } from '../lgpd/permissao-dados-pessoais.service'
import { mascararParceiro, mascararTrilha, semDadosPessoais } from '../lgpd/dados-pessoais'

@ApiTags('partners')
@ApiBearerAuth()
@Autenticado()
@Controller('partners')
export class PartnersController {
  constructor(
    private readonly partnersService: PartnersService,
    private readonly conferencia: ConferenciaTelaService,
    private readonly screens: ScreensService,
    private readonly permissao: PermissaoDadosPessoaisService,
  ) {}

  /* LGPD (P-03/P-09): quem não tem a permissão recebe os dados pessoais como "(oculto)" em
     TODA saída desta rota — leitura, lista (e a exportação, que é a lista), histórico e a
     resposta da gravação. A regra fica em lgpd/dados-pessoais.ts. */
  private async mascarar<T extends Record<string, unknown>>(organizationId: string, actor: CurrentUserData, p: T) {
    return (await this.permissao.podeVer(actor, organizationId)) ? p : mascararParceiro(p)
  }

  /* As Telas valem AQUI, no pedido da tela — antes de gravar qualquer coisa, a gravação
     (registro + personalizados que vêm junto) é conferida contra a tela que vale: a padrão,
     ou a da aba da tarefa (cabeçalhos x-nxt-tarefa/x-nxt-tela). Travas e obrigatórios são
     os do @nxt/screens-core, os mesmos da tela. Importação, rotina automática e conectores
     do workflow chamam o service direto e não passam por aqui. */
  private async gravarPersonalizados(organizationId: string, id: string, valores: Record<string, string> | undefined, actor: CurrentUserData) {
    if (!valores) return
    await this.screens.putValues(organizationId, 'PARTNER', id,
      Object.entries(valores).map(([fieldId, value]) => ({ fieldId, value: value == null ? '' : String(value) })),
      { nome: actor.name, id: actor.sub })
  }

  @Post()
  @ApiOperation({ summary: 'Cria um novo parceiro' })
  async create(@Body() dto: CreatePartnerDto, @CurrentOrg() organizationId: string, @CurrentUser() actor: CurrentUserData, @Headers() headers: Record<string, unknown>) {
    const { valoresPersonalizados, ...dados } = dto
    await this.conferencia.conferir({
      organizationId, subject: 'FORNECEDOR', actor, origem: ConferenciaTelaService.origemDe(headers),
      entidadeId: null, antes: null, depois: dados, customDepois: valoresPersonalizados,
    })
    const criado = await this.partnersService.create(dados, organizationId, actor.name, actor.sub)
    await this.gravarPersonalizados(organizationId, criado.id, valoresPersonalizados, actor)
    return this.mascarar(organizationId, actor, criado)
  }

  @Post('query')
  @ApiOperation({ summary: 'Consulta parceiros com paginação server-side, filtros e ordenação' })
  async query(@Body() dto: QueryPartnersDto, @CurrentOrg() organizationId: string, @CurrentUser() actor: CurrentUserData) {
    const pode = await this.permissao.podeVer(actor, organizationId)
    return this.partnersService.query(dto, organizationId, { ocultarDadosPessoais: !pode })
  }

  @Get()
  @ApiOperation({ summary: 'Lista parceiros da organização' })
  async findAll(@CurrentOrg() organizationId: string, @CurrentUser() actor: CurrentUserData) {
    const [lista, pode] = await Promise.all([
      this.partnersService.findAll(organizationId),
      this.permissao.podeVer(actor, organizationId),
    ])
    return pode ? lista : lista.map((p) => mascararParceiro(p))
  }

  @Get(':id')
  @ApiOperation({ summary: 'Busca parceiro por ID' })
  async findOne(@Param('id') id: string, @CurrentOrg() organizationId: string, @CurrentUser() actor: CurrentUserData) {
    return this.mascarar(organizationId, actor, await this.partnersService.findOne(id, organizationId))
  }

  @Get(':id/audit')
  @ApiOperation({ summary: 'Histórico de auditoria (alterações) do parceiro' })
  async audit(@Param('id') id: string, @CurrentOrg() organizationId: string, @CurrentUser() actor: CurrentUserData) {
    const [logs, pode] = await Promise.all([
      this.partnersService.getAuditLogs(id, organizationId),
      this.permissao.podeVer(actor, organizationId),
    ])
    return pode ? logs : mascararTrilha(logs)
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Atualiza parceiro' })
  async update(@Param('id') id: string, @Body() dto: UpdatePartnerDto, @CurrentOrg() organizationId: string, @CurrentUser() actor: CurrentUserData, @Headers() headers: Record<string, unknown>) {
    const { valoresPersonalizados, ...pedido } = dto
    const antes = await this.conferencia.registro(organizationId, 'FORNECEDOR', id)
    /* Quem não pode ver recebeu "(oculto)" e a tela devolve o que recebeu: sem isto, a
       gravação apagaria o dado real. Os campos pessoais saem do pedido (P-03). */
    const pode = await this.permissao.podeVer(actor, organizationId)
    const dados = pode ? pedido : semDadosPessoais(pedido, (antes?.categoria as string | undefined) ?? null)
    await this.conferencia.conferir({
      organizationId, subject: 'FORNECEDOR', actor, origem: ConferenciaTelaService.origemDe(headers),
      entidadeId: id, antes, depois: dados, customDepois: valoresPersonalizados,
    })
    const salvo = await this.partnersService.update(id, dados, organizationId, actor.name, actor.sub)
    await this.gravarPersonalizados(organizationId, id, valoresPersonalizados, actor)
    return pode ? salvo : mascararParceiro(salvo)
  }

  // Excluir é só de administrador (decisão do PO, 29/11/2026).
  @Delete(':id')
  @Roles('admin')
  @ApiOperation({ summary: 'Remove parceiro' })
  remove(@Param('id') id: string, @CurrentOrg() organizationId: string) {
    return this.partnersService.remove(id, organizationId)
  }
}
