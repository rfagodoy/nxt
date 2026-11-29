import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common'
import type { Request } from 'express'
import { AuthService } from './auth.service'
import { LoginDto } from './dto/login.dto'
import { RefreshDto } from './dto/refresh.dto'
import { ChangePasswordDto } from './dto/change-password.dto'
import { ForgotPasswordDto, ResetPasswordDto } from './dto/password-reset.dto'
import { LoginSegundoFatorDto } from './dto/segundo-fator.dto'
import { Public } from './public.decorator'
import { Autenticado, PermiteSemSegundoFator, PermiteSenhaProvisoria } from './acesso.decorators'
import { CurrentUser, CurrentUserData } from './current-user.decorator'
import { CurrentOrg } from './current-org.decorator'
import { clientContext } from './request-context'

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Login por e-mail + senha. Emite access token curto + refresh token — ou, para quem
   *  tem segundo fator ativo, só um desafio para a etapa 2 (S-08). */
  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto.email, dto.password, clientContext(req))
  }

  /** Etapa 2 do login em dois passos (S-08): desafio + código → tokens. */
  @Public()
  @Post('login/segundo-fator')
  @HttpCode(200)
  loginSegundoFator(@Body() dto: LoginSegundoFatorDto, @Req() req: Request) {
    return this.auth.loginSegundoFator(dto.desafio, dto.codigo, clientContext(req))
  }

  /** Renova o access token a partir do refresh (com rotação). */
  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshDto, @Req() req: Request) {
    return this.auth.refresh(dto.refreshToken, clientContext(req))
  }

  /** Encerra a sessão revogando o refresh token. */
  @Public()
  @Post('logout')
  @HttpCode(200)
  logout(@Body() dto: RefreshDto) {
    return this.auth.logout(dto.refreshToken)
  }

  /** Pede o link de redefinição. Responde SEMPRE igual, exista a conta ou não: um
   *  endpoint público que diferencia os casos vira detector de quem tem conta aqui. */
  @Public()
  @Post('forgot-password')
  @HttpCode(200)
  forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: Request) {
    return this.auth.requestPasswordReset(dto.email, clientContext(req))
  }

  /** Aplica a nova senha a partir do token do e-mail (uso único) e revoga as sessões. */
  @Public()
  @Post('reset-password')
  @HttpCode(200)
  resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request) {
    return this.auth.resetPassword(dto.token, dto.newPassword, clientContext(req))
  }

  /** Dados do usuário autenticado (a partir das claims do token). */
  @Autenticado()
  @PermiteSenhaProvisoria()
  @PermiteSemSegundoFator()
  @Get('me')
  me(@CurrentUser() user: CurrentUserData, @CurrentOrg() organizationId: string) {
    return { ...user, organizationId }
  }

  /** Troca a própria senha (exige a senha atual); revoga as sessões. */
  @Autenticado()
  @PermiteSenhaProvisoria()
  @PermiteSemSegundoFator()
  @Post('change-password')
  @HttpCode(200)
  changePassword(@CurrentUser() user: CurrentUserData, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(user.sub, dto.currentPassword, dto.newPassword)
  }
}
