import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common'
import { Autenticado, PermiteSemSegundoFator } from '../acesso.decorators'
import { CurrentUser, CurrentUserData } from '../current-user.decorator'
import { ConfirmarSegundoFatorDto, DesativarSegundoFatorDto } from '../dto/segundo-fator.dto'
import { SegundoFatorService } from './segundo-fator.service'

/* Segundo fator da PRÓPRIA conta (S-08). O usuário sai sempre da sessão. O estado, o
   cadastro e a confirmação ficam liberados para o admin que ainda não tem segundo fator
   (é por eles que ele sai do bloqueio); a desativação, não. */
@Controller('auth/segundo-fator')
@Autenticado()
export class SegundoFatorController {
  constructor(private readonly segundoFator: SegundoFatorService) {}

  @PermiteSemSegundoFator()
  @Get()
  estado(@CurrentUser() user: CurrentUserData) {
    return this.segundoFator.estado(user.sub)
  }

  /** Segredo novo (pendente), URI otpauth e QR em SVG. Não ativa nada ainda. */
  @PermiteSemSegundoFator()
  @Post('cadastro')
  @HttpCode(200)
  cadastro(@CurrentUser() user: CurrentUserData) {
    return this.segundoFator.iniciarCadastro(user.sub)
  }

  /** Código certo do segredo pendente → ativa, devolve os códigos de recuperação (uma
   *  vez só) e encerra as sessões. */
  @PermiteSemSegundoFator()
  @Post('confirmar')
  @HttpCode(200)
  confirmar(@CurrentUser() user: CurrentUserData, @Body() dto: ConfirmarSegundoFatorDto) {
    return this.segundoFator.confirmar(user.sub, dto.codigo)
  }

  /** Desliga com a senha e um código. Admin com a obrigação ligada não pode. */
  @Post('desativar')
  @HttpCode(200)
  desativar(@CurrentUser() user: CurrentUserData, @Body() dto: DesativarSegundoFatorDto) {
    return this.segundoFator.desativar(user.sub, dto.senha, dto.codigo)
  }
}
