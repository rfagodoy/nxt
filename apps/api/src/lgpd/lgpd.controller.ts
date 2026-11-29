import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentOrg } from '../auth/current-org.decorator'
import { CurrentUser, type CurrentUserData } from '../auth/current-user.decorator'
import { Roles } from '../auth/roles.decorator'
import { RolesGuard } from '../auth/roles.guard'
import { LgpdUsuariosService } from './lgpd-usuarios.service'
import { RegistroLgpdService, type AutorLgpd } from './registro-lgpd.service'
import { PermissaoDadosPessoaisDto } from './dto/permissao.dto'
import { PrazosRetencaoDto } from './dto/retencao.dto'
import { RetencaoService } from './retencao.service'
import { TitularService } from './titular.service'
import { PedidoTitularDto } from './dto/pedido-titular.dto'

const autorDe = (a: CurrentUserData): AutorLgpd => ({ id: a.sub, nome: a.name })

/**
 * Operações de LGPD — todas só do administrador (Etapa 6). Nenhum método pode baixar o
 * `@Roles('admin')` da classe: o teste de RBAC (auth/rbac-coverage.test.ts) confere.
 */
@ApiTags('lgpd')
@ApiBearerAuth()
@Controller('lgpd')
@UseGuards(RolesGuard)
@Roles('admin')
export class LgpdController {
  constructor(
    private readonly usuarios: LgpdUsuariosService,
    private readonly registro: RegistroLgpdService,
    private readonly retencao: RetencaoService,
    private readonly titular: TitularService,
  ) {}

  @Patch('usuarios/:id/dados-pessoais')
  @ApiOperation({ summary: 'Concede ou retira de um usuário a permissão de ver dados pessoais' })
  definirPermissao(
    @CurrentOrg() organizationId: string,
    @Param('id') id: string,
    @Body() dto: PermissaoDadosPessoaisDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.usuarios.definirPermissao(organizationId, id, dto.permitir, autorDe(actor))
  }

  @Get('registros')
  @ApiOperation({ summary: 'Registro das operações de LGPD (mais recentes primeiro)' })
  registros(@CurrentOrg() organizationId: string, @Query('limite') limite?: string) {
    return this.registro.listar(organizationId, Number(limite) || 200)
  }

  @Get('retencao')
  @ApiOperation({ summary: 'Prazos de retenção da organização (vazio = desligado)' })
  obterRetencao(@CurrentOrg() organizationId: string) {
    return this.retencao.obter(organizationId)
  }

  @Put('retencao')
  @ApiOperation({ summary: 'Grava os prazos de retenção (com registro)' })
  salvarRetencao(
    @CurrentOrg() organizationId: string,
    @Body() dto: PrazosRetencaoDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.retencao.salvar(
      organizationId,
      {
        parceiroInativoDias: dto.parceiroInativoDias ?? null,
        trilhaDias: dto.trilhaDias ?? null,
        anexosDias: dto.anexosDias ?? null,
      },
      autorDe(actor),
    )
  }

  @Post('retencao/executar')
  @HttpCode(200)
  @ApiOperation({ summary: 'Roda a retenção agora (o mesmo que a rotina diária faz)' })
  executarRetencao(@CurrentOrg() organizationId: string, @CurrentUser() actor: CurrentUserData) {
    return this.retencao.executar(organizationId, autorDe(actor))
  }

  /* ── titular (P-08) ── */

  @Post('titular/parceiros/:id/exportacao')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Exporta tudo o que o sistema guarda sobre o parceiro (com registro do pedido)',
  })
  exportarTitular(
    @CurrentOrg() organizationId: string,
    @Param('id') id: string,
    @Body() dto: PedidoTitularDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.titular.exportar(organizationId, id, dto, autorDe(actor))
  }

  @Post('titular/parceiros/:id/correcao')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Registra um pedido de correção do titular (a correção é a edição do cadastro)',
  })
  corrigirTitular(
    @CurrentOrg() organizationId: string,
    @Param('id') id: string,
    @Body() dto: PedidoTitularDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.titular.registrarCorrecao(organizationId, id, dto, autorDe(actor))
  }

  @Post('titular/parceiros/:id/anonimizacao')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Elimina (anonimiza) os dados pessoais do parceiro, se não houver contrato em andamento',
  })
  anonimizarTitular(
    @CurrentOrg() organizationId: string,
    @Param('id') id: string,
    @Body() dto: PedidoTitularDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    return this.titular.anonimizar(organizationId, id, dto, autorDe(actor))
  }
}
