import { Controller, Get, Put, Param, Body, Query, ForbiddenException } from '@nestjs/common'
import { ApiTags, ApiOperation, ApiQuery, ApiBearerAuth } from '@nestjs/swagger'
import { SettingsService } from './settings.service'
import { PutSettingDto } from './dto/put-setting.dto'
import { CurrentOrg } from '../auth/current-org.decorator'
import { CurrentUser, CurrentUserData } from '../auth/current-user.decorator'
import { pode, regraDaChave } from './regras-das-chaves'
import { Autenticado } from '../auth/acesso.decorators'

// Quem lê e quem grava cada chave: ver `regras-das-chaves.ts` (lista branca).
const SEM_LEITURA = 'Esta configuração não pode ser lida por aqui.'
const SEM_GRAVACAO = 'Esta configuração não pode ser alterada por aqui.'

/** Preferências PESSOAIS (ex.: densidade da tela) vivem sob este prefixo e são gravadas
 *  com o id do usuário do TOKEN — nunca de um parâmetro do cliente. Cada um vê só a sua. */
export const USER_PREF_PREFIX = 'nxt:me:'
export function escopoDaChave(key: string, userId: string): string {
  if (!key.startsWith(USER_PREF_PREFIX)) return ''
  // sem usuário no token, a preferência "pessoal" cairia no escopo da organização
  if (!userId) throw new ForbiddenException('Preferência pessoal exige usuário identificado')
  return userId
}

@ApiTags('settings')
@ApiBearerAuth()
@Autenticado()
@Controller('settings')
export class SettingsController {
  constructor(private readonly service: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Lê várias configurações de uma vez' })
  @ApiQuery({ name: 'keys', required: true, description: 'Chaves separadas por vírgula' })
  async getMany(
    @CurrentOrg() organizationId: string,
    @Query('keys') keys: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    // Organização ('') para as chaves comuns; o usuário do TOKEN para `nxt:me:`.
    // Chave sem permissão de leitura volta `null` (não 403): a leitura em lote não
    // pode cair inteira por causa de uma chave.
    const todas = (keys ?? '').split(',').filter(Boolean)
    const legiveis = todas.filter((k) => pode(regraDaChave(k).leitura, user.roles))
    const vazias = Object.fromEntries(todas.map((k) => [k, null]))
    const daOrg = legiveis.filter((k) => !k.startsWith(USER_PREF_PREFIX))
    const minhas = legiveis.filter((k) => k.startsWith(USER_PREF_PREFIX))
    const [org, pessoais] = await Promise.all([
      daOrg.length ? this.service.getMany(organizationId, daOrg, '') : {},
      minhas.length
        ? this.service.getMany(organizationId, minhas, escopoDaChave(minhas[0], user.sub))
        : {},
    ])
    return { ...vazias, ...org, ...pessoais }
  }

  @Get(':key')
  @ApiOperation({ summary: 'Lê uma configuração' })
  get(
    @Param('key') key: string,
    @CurrentOrg() organizationId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    if (!pode(regraDaChave(key).leitura, user.roles)) throw new ForbiddenException(SEM_LEITURA)
    return this.service.get(organizationId, key, escopoDaChave(key, user.sub))
  }

  @Put(':key')
  @ApiOperation({ summary: 'Grava uma configuração (upsert)' })
  put(
    @Param('key') key: string,
    @Body() dto: PutSettingDto,
    @CurrentOrg() organizationId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    if (!pode(regraDaChave(key).gravacao, user.roles)) throw new ForbiddenException(SEM_GRAVACAO)
    return this.service.put(organizationId, key, dto.value, escopoDaChave(key, user.sub))
  }
}
