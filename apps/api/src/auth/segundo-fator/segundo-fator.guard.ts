import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common'
import type { JwtPayload } from '../jwt.strategy'
import { declaracaoDeAcesso, permiteSemSegundoFator } from '../declaracao-de-acesso'

/** Código que a tela reconhece para abrir o cadastro do segundo fator (S-08). */
export const CODIGO_SEGUNDO_FATOR_OBRIGATORIO = 'SEGUNDO_FATOR_OBRIGATORIO'

/**
 * Administrador sem segundo fator entra, mas só consegue cadastrá-lo (decisão do PO de
 * 29/11/2026). Como na troca obrigatória de senha, a regra é do servidor: se só a tela
 * escondesse o resto, uma chamada direta à API passaria.
 *
 * Guard GLOBAL, depois do TrocaDeSenhaGuard (a senha provisória é trocada primeiro).
 * `request.user.segundo_fator_pendente` vem do BANCO (JwtStrategy), não do token: quem
 * acabou de ativar não fica preso esperando o token renovar. Liberadas: as públicas
 * (logout incluído) e as marcadas com `@PermiteSemSegundoFator()`.
 */
@Injectable()
export class SegundoFatorGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const handler = ctx.getHandler()
    const classe = ctx.getClass()
    if (declaracaoDeAcesso(handler, classe)?.tipo === 'publica') return true
    const user: JwtPayload | undefined = ctx.switchToHttp().getRequest().user
    if (!user?.segundo_fator_pendente) return true
    if (permiteSemSegundoFator(handler, classe)) return true
    throw new ForbiddenException({
      statusCode: 403,
      codigo: CODIGO_SEGUNDO_FATOR_OBRIGATORIO,
      message: 'Cadastre o segundo fator de autenticação para continuar.',
    })
  }
}
