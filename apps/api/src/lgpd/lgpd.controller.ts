import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentOrg } from '../auth/current-org.decorator'
import { CurrentUser, type CurrentUserData } from '../auth/current-user.decorator'
import { Roles } from '../auth/roles.decorator'
import { RolesGuard } from '../auth/roles.guard'
import { LgpdUsuariosService } from './lgpd-usuarios.service'
import { RegistroLgpdService, type AutorLgpd } from './registro-lgpd.service'
import { PermissaoDadosPessoaisDto } from './dto/permissao.dto'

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
}
