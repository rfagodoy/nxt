import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common'
import { JwtPayload } from './jwt.strategy'
import { declaracaoDeAcesso } from './declaracao-de-acesso'

/**
 * Autorização. Guard GLOBAL (APP_GUARD), depois do JwtAuthGuard, que já pôs em
 * `request.user` o usuário conferido no banco.
 *
 * Toda rota declara o acesso (`@Public`, `@Autenticado` ou `@Roles`). A rota que não
 * declara nada é RECUSADA: a falha fica do lado fechado, e o teste de varredura
 * (declaracao-de-rotas.test.ts) acusa o esquecimento antes de chegar a produção.
 *
 * Alguns controllers ainda aplicam `@UseGuards(RolesGuard)` por conta própria; rodar
 * duas vezes é inofensivo.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  private readonly logger = new Logger('Acesso')

  canActivate(ctx: ExecutionContext): boolean {
    const declaracao = declaracaoDeAcesso(ctx.getHandler(), ctx.getClass())
    if (!declaracao) {
      this.logger.error(
        `rota sem declaração de acesso recusada: ${ctx.getClass().name}.${ctx.getHandler().name}`,
      )
      throw new ForbiddenException('Acesso restrito')
    }
    if (declaracao.tipo === 'publica') return true

    const user: JwtPayload | undefined = ctx.switchToHttp().getRequest().user
    if (!user) throw new UnauthorizedException()
    if (declaracao.tipo === 'autenticado') return true

    const roles = user.realm_access?.roles ?? (user.role ? [user.role] : [])
    if (!declaracao.papeis.some((r) => roles.includes(r))) {
      throw new ForbiddenException('Acesso restrito')
    }
    return true
  }
}
