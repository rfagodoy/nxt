import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common'
import { UsersService } from './users.service'
import { CreateUserDto } from './dto/create-user.dto'
import { UpdateUserDto } from './dto/update-user.dto'
import { ChangePasswordDto } from './dto/change-password.dto'
import { CurrentOrg } from '../auth/current-org.decorator'
import { CurrentUser, CurrentUserData } from '../auth/current-user.decorator'
import { Roles } from '../auth/roles.decorator'
import { RolesGuard } from '../auth/roles.guard'

// Gestão de usuários — restrita a administradores do tenant.
@Controller('users')
@UseGuards(RolesGuard)
@Roles('admin')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list(@CurrentOrg() organizationId: string) {
    return this.users.list(organizationId)
  }

  // Lista mínima para seletores de usuário (Responsáveis etc.). Liberada a qualquer
  // autenticado — o @Roles do método SOBRESCREVE o 'admin' da classe (getAllAndOverride).
  @Get('selectable')
  @Roles('admin', 'user')
  selectable(
    @CurrentOrg() organizationId: string,
    @Query('q') q?: string,
    @Query('ids') ids?: string,
    @Query('limit') limit?: string,
  ) {
    return this.users.selectable(organizationId, { q, ids, limit })
  }

  @Post()
  create(
    @CurrentOrg() organizationId: string,
    @Body() dto: CreateUserDto,
    @CurrentUser() autor: CurrentUserData,
  ) {
    return this.users.create(organizationId, dto, autor)
  }

  @Patch(':id')
  update(
    @CurrentOrg() organizationId: string,
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() autor: CurrentUserData,
  ) {
    return this.users.update(organizationId, id, dto, autor)
  }

  /** O admin apaga o segundo fator de outra pessoa (perdeu o celular, S-08). */
  @Post(':id/segundo-fator/redefinir')
  @HttpCode(200)
  redefinirSegundoFator(
    @CurrentOrg() organizationId: string,
    @Param('id') id: string,
    @CurrentUser() autor: CurrentUserData,
  ) {
    return this.users.redefinirSegundoFator(organizationId, id, autor)
  }

  @Patch(':id/password')
  changePassword(
    @CurrentOrg() organizationId: string,
    @Param('id') id: string,
    @Body() dto: ChangePasswordDto,
    @CurrentUser() autor: CurrentUserData,
  ) {
    return this.users.changePassword(organizationId, id, dto.password, autor)
  }
}
