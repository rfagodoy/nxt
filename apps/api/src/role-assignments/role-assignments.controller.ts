import { Body, Controller, ForbiddenException, Get, Put, Query } from '@nestjs/common'
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger'
import { RoleAssignmentsService } from './role-assignments.service'
import { SetAssignmentsDto } from './dto/set-assignments.dto'
import { CurrentOrg } from '../auth/current-org.decorator'
import { CurrentUser, CurrentUserData } from '../auth/current-user.decorator'
import { exigeAdmin } from './regras-dos-responsaveis'
import { Autenticado } from '../auth/acesso.decorators'

// Responsáveis (papel de PESSOA → usuário) por entidade. Usuário comum gerencia os
// de um contrato ou parceiro (quem edita o cadastro gerencia a lista); globais, de
// empresa e de unidade só admin (ver `regras-dos-responsaveis.ts`). O service confere
// que o cadastro, os usuários e os papéis são da organização.
@ApiTags('role-assignments')
@ApiBearerAuth()
@Autenticado()
@Controller('role-assignments')
export class RoleAssignmentsController {
  constructor(private readonly svc: RoleAssignmentsService) {}

  @Get()
  @ApiOperation({ summary: 'Responsáveis de uma entidade (entityId ausente = ORG/global)' })
  list(
    @CurrentOrg() organizationId: string,
    @Query('entityType') entityType: string,
    @Query('entityId') entityId?: string,
  ) {
    return this.svc.listByEntity(organizationId, entityType, entityId || undefined)
  }

  @Put()
  @ApiOperation({ summary: 'Substitui em bloco os responsáveis de uma entidade' })
  set(
    @CurrentOrg() organizationId: string,
    @Body() dto: SetAssignmentsDto,
    @CurrentUser() actor: CurrentUserData,
  ) {
    if (exigeAdmin(dto.entityType, dto.entityId) && !actor.roles.includes('admin')) {
      throw new ForbiddenException('Responsáveis desta área são definidos por administradores.')
    }
    return this.svc.setForEntity(organizationId, dto.entityType, dto.entityId, dto.items, actor)
  }
}
