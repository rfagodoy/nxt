import { ExecutionContext, Injectable } from '@nestjs/common'
import { AuthGuard } from '@nestjs/passport'
import { declaracaoDeAcesso } from './declaracao-de-acesso'

/**
 * Guard global: exige um access token válido (JWT da própria API, conferido no banco
 * pelo JwtStrategy) em toda rota, exceto as declaradas com @Public(). A regra de quem
 * é pública é a mesma do RolesGuard (declaracao-de-acesso.ts).
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  canActivate(context: ExecutionContext) {
    if (declaracaoDeAcesso(context.getHandler(), context.getClass())?.tipo === 'publica')
      return true
    return super.canActivate(context)
  }
}
