import { Injectable, UnauthorizedException } from '@nestjs/common'
import { PassportStrategy } from '@nestjs/passport'
import { ExtractJwt, Strategy } from 'passport-jwt'
import { JWT_ISSUER, SESSION_MAX_HOURS } from './jwt.constants'
import { PrismaService } from '../prisma.service'
import { cacheDeSessao } from './cache-de-sessao'
import { motivoDeRecusa, type EstadoDaSessao } from './sessao'
import { segundoFatorPendente } from './segundo-fator/obrigatoriedade'

/**
 * Claims do access token emitido pela própria aplicação (HS256, assinado com
 * `AUTH_JWT_SECRET`). `org_id` identifica o tenant (organizationId) e
 * `realm_access.roles` carrega o papel do usuário — formato mantido para que
 * CurrentOrg/CurrentUser continuem funcionando sem mudança.
 *
 * `sv` é a versão da sessão do usuário, `auth_time` o início da sessão (segundos) e
 * `trocar_senha` a marca de senha provisória. Depois da conferência, `trocar_senha`
 * passa a refletir o BANCO, não o token. `segundo_fator_pendente` (S-08) também: admin
 * sem segundo fator ativo, com a obrigação ligada — o SegundoFatorGuard o prende ao cadastro.
 */
export interface JwtPayload {
  sub: string
  email?: string
  preferred_username?: string
  name?: string
  org_id?: string
  role?: string
  realm_access?: { roles: string[] }
  sv?: number
  auth_time?: number
  trocar_senha?: boolean
  segundo_fator_pendente?: boolean
  [claim: string]: unknown
}

/** Lê do banco só o que a conferência da sessão precisa. */
export async function carregarEstadoDaSessao(
  prisma: PrismaService,
  userId: string,
): Promise<EstadoDaSessao | null> {
  const u = await prisma.user.findFirst({
    where: { id: userId },
    select: {
      sessionVersion: true,
      status: true,
      role: true,
      organizationId: true,
      mustChangePassword: true,
      segundoFatorAtivadoEm: true,
    },
  })
  if (!u) return null
  return {
    versao: u.sessionVersion,
    status: u.status,
    papel: u.role,
    organizationId: u.organizationId,
    trocarSenha: u.mustChangePassword,
    segundoFatorAtivo: !!u.segundoFatorAtivadoEm,
  }
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly prisma: PrismaService) {
    const secret = process.env.AUTH_JWT_SECRET
    if (!secret) {
      throw new Error('AUTH_JWT_SECRET não configurado — auth não pode inicializar')
    }

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      secretOrKey: secret,
    })
  }

  /* A assinatura sozinha não basta: um token de 15 min sobreviveria à inativação, à
     troca de senha e à troca de papel. Aqui a versão da sessão é conferida no banco a
     cada requisição (com cache de poucos segundos) — S-14, S-15, S-16. */
  async validate(payload: JwtPayload): Promise<JwtPayload> {
    if (!payload?.sub) throw new UnauthorizedException('Token sem subject')
    const estado = await cacheDeSessao.obter(payload.sub, () =>
      carregarEstadoDaSessao(this.prisma, payload.sub),
    )
    if (motivoDeRecusa(payload, estado, new Date(), SESSION_MAX_HOURS)) {
      throw new UnauthorizedException('Sessão encerrada. Entre novamente.')
    }
    return {
      ...payload,
      trocar_senha: estado!.trocarSenha,
      segundo_fator_pendente: segundoFatorPendente(estado!.papel, estado!.segundoFatorAtivo),
    }
  }
}
