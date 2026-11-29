import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common'
import { JwtPayload } from './jwt.strategy'
import { declaracaoDeAcesso, permiteSenhaProvisoria } from './declaracao-de-acesso'

/** Código que a tela reconhece para abrir a troca de senha (S-05). */
export const CODIGO_TROCA_DE_SENHA = 'TROCA_DE_SENHA_OBRIGATORIA'

/**
 * Senha provisória (criada ou redefinida pelo admin, ou gerada na instalação) vale só
 * para trocar a senha. Enquanto a marca existir, o servidor recusa todo o resto — se
 * só a tela redirecionasse, uma chamada direta à API ignoraria a regra.
 *
 * Guard GLOBAL, depois do JwtAuthGuard: `request.user.trocar_senha` já vem do banco
 * (JwtStrategy), não do token. Ficam liberadas as rotas públicas (logout incluído) e as
 * marcadas com `@PermiteSenhaProvisoria()` (`/auth/me` e a troca da própria senha).
 */
@Injectable()
export class TrocaDeSenhaGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const handler = ctx.getHandler()
    const classe = ctx.getClass()
    if (declaracaoDeAcesso(handler, classe)?.tipo === 'publica') return true
    const user: JwtPayload | undefined = ctx.switchToHttp().getRequest().user
    if (!user?.trocar_senha) return true
    if (permiteSenhaProvisoria(handler, classe)) return true
    throw new ForbiddenException({
      statusCode: 403,
      codigo: CODIGO_TROCA_DE_SENHA,
      message: 'Troque sua senha para continuar.',
    })
  }
}
