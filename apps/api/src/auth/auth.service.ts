import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common'
import { randomBytes, randomUUID } from 'crypto'
import * as jwt from 'jsonwebtoken'
import { PrismaService } from '../prisma.service'
import { hashPassword, verifyPassword } from './password'
import { assertStrongPassword } from './password-policy'
import { generateRefreshToken, hashToken } from './token.util'
import { IpThrottleService } from './ip-throttle.service'
import { ClientContext } from './request-context'
import {
  ACCESS_TTL,
  JWT_ISSUER,
  LOCK_MINUTES,
  MAX_FAILED_ATTEMPTS,
  REFRESH_TTL_DAYS,
  SESSION_MAX_HOURS,
} from './jwt.constants'
import { passouDoTeto } from './sessao'
import { cacheDeSessao } from './cache-de-sessao'
import {
  RESET_TTL_MINUTES,
  RESPOSTA_NEUTRA,
  expiraEm,
  linkDeReset,
  podePedirDeNovo,
  tokenUtilizavel,
  type MotivoNaoEnviado,
} from './password-reset'
import { MailerService, layout, escapeHtml } from '../notifications/mailer.service'
import { isDeliverableEmail } from '../notifications/email-address'
import { consumirCodigo } from './segundo-fator/conferencia'
import { segundoFatorPendente } from './segundo-fator/obrigatoriedade'

export interface AuthUser {
  id: string
  email: string
  name: string
  role: string
  organizationId: string
}

interface UserRow extends AuthUser {
  passwordHash: string
  status: string
  failedLoginAttempts: number
  lockedUntil: Date | null
  sessionVersion: number
  mustChangePassword: boolean
  segundoFatorSegredo: string | null
  segundoFatorAtivadoEm: Date | null
  segundoFatorUltimoPasso: number | null
}

/** Validade do desafio do login em dois passos (S-08): tempo de abrir o aplicativo. */
export const DESAFIO_MINUTOS = 5

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** Hash de uma senha aleatória, gerado uma vez: o login de e-mail inexistente roda o
 *  scrypt contra ele, para levar o mesmo tempo que o de uma conta de verdade. */
let hashDescartavel: Promise<string> | null = null
function hashDescartavelDoLogin(): Promise<string> {
  hashDescartavel ??= hashPassword(randomBytes(16).toString('hex'))
  return hashDescartavel
}

const MENSAGEM_BLOQUEIO =
  'Conta temporariamente bloqueada por tentativas. Tente novamente mais tarde.'
const FALHAS_QUE_CONTAM = ['user_not_found', 'bad_password', 'inactive', 'mfa_falha']

function publicUser(u: UserRow | AuthUser): AuthUser {
  return { id: u.id, email: u.email, name: u.name, role: u.role, organizationId: u.organizationId }
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth')

  constructor(
    private readonly prisma: PrismaService,
    private readonly ipThrottle: IpThrottleService,
    private readonly mailer: MailerService,
  ) {}

  // ── Login ──────────────────────────────────────────────────────────────────
  async login(email: string, password: string, ctx: ClientContext = {}) {
    const norm = normalizeEmail(email)

    // Throttle por IP (defesa adicional contra força bruta distribuída).
    if (ctx.ip && !this.ipThrottle.check(ctx.ip)) {
      await this.audit(norm, false, 'ip_throttled', ctx)
      throw new HttpException(
        'Muitas tentativas. Tente novamente em instantes.',
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }

    // Quem tenta descobrir se um e-mail tem conta compara a resposta e o tempo. Por
    // isso o scrypt roda SEMPRE (contra um hash descartável quando não há conta), o
    // bloqueio por tentativas vale também para e-mail inexistente (contado no
    // histórico de login) e a resposta é a mesma nos dois casos.
    const invalid = new UnauthorizedException('Credenciais inválidas')
    const user = await this.usuarioPorEmail(norm)
    const ok = await verifyPassword(
      password,
      user?.passwordHash ?? (await hashDescartavelDoLogin()),
    )

    const bloqueado = user
      ? !!user.lockedUntil && user.lockedUntil > new Date()
      : await this.bloqueadoPorEmail(norm)
    if (bloqueado) {
      await this.audit(norm, false, 'locked', ctx, user ?? undefined)
      throw new HttpException(MENSAGEM_BLOQUEIO, 423) // Locked
    }
    if (!user) {
      await this.audit(norm, false, 'user_not_found', ctx)
      throw invalid
    }

    if (!ok || user.status !== 'ATIVO') {
      await this.registerFailure(user)
      await this.audit(norm, false, ok ? 'inactive' : 'bad_password', ctx, user)
      throw invalid
    }

    /* Segundo fator ativo (S-08): a senha certa não abre a sessão; devolve um desafio
       que, junto com o código, vale os tokens em /auth/login/segundo-fator. O contador de
       falhas NÃO é zerado aqui: se fosse, quem tem a senha zeraria o contador a cada
       tentativa e adivinharia o código sem nunca ser bloqueado. */
    if (user.segundoFatorAtivadoEm) {
      const desafio = await this.criarDesafio(user, ctx)
      // success=false: a entrada ainda não aconteceu; o sucesso é o mfa_ok da etapa 2.
      await this.audit(norm, false, 'mfa_desafio', ctx, user)
      return { segundoFator: true as const, desafio, expiraEmMinutos: DESAFIO_MINUTOS }
    }

    // Sucesso: zera contador, marca último acesso.
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date(), failedLoginAttempts: 0, lockedUntil: null },
    })
    await this.audit(norm, true, null, ctx, user)
    const tokens = await this.issueTokens(user, ctx)
    return { ...tokens, user: publicUser(user) }
  }

  /** Desafio novo; os anteriores da mesma pessoa deixam de valer (só um vivo por vez). */
  private async criarDesafio(user: UserRow, ctx: ClientContext): Promise<string> {
    const desafio = generateRefreshToken()
    await this.prisma.desafioDeSegundoFator.deleteMany({ where: { userId: user.id } })
    await this.prisma.desafioDeSegundoFator.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(desafio),
        expiresAt: new Date(Date.now() + DESAFIO_MINUTOS * 60_000),
        ipAddress: ctx.ip,
      },
    })
    return desafio
  }

  /**
   * Etapa 2 do login (S-08): desafio + código do aplicativo (ou de recuperação) → tokens.
   * Mesmas respostas genéricas e o MESMO contador de falhas da senha: código errado é
   * falha de login, e cinco seguidas bloqueiam a conta. Desafio inexistente, vencido ou
   * já usado responde igual a código errado.
   */
  async loginSegundoFator(desafio: string, codigo: string, ctx: ClientContext = {}) {
    if (ctx.ip && !this.ipThrottle.check(ctx.ip)) {
      throw new HttpException(
        'Muitas tentativas. Tente novamente em instantes.',
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }
    const invalid = new UnauthorizedException('Credenciais inválidas')
    const agora = new Date()
    const rec = await this.prisma.desafioDeSegundoFator.findUnique({
      where: { tokenHash: hashToken(desafio) },
    })
    const user = rec
      ? ((await this.prisma.user.findFirst({ where: { id: rec.userId } })) as UserRow | null)
      : null
    if (!rec || !user) {
      await this.audit('', false, 'mfa_desafio_invalido', ctx)
      throw invalid
    }
    if (rec.usadoEm || rec.expiresAt <= agora) {
      await this.audit(user.email, false, 'mfa_desafio_invalido', ctx, user)
      throw invalid
    }
    if (user.lockedUntil && user.lockedUntil > agora) {
      await this.audit(user.email, false, 'locked', ctx, user)
      throw new HttpException(MENSAGEM_BLOQUEIO, 423)
    }
    if (user.status !== 'ATIVO' || !user.segundoFatorAtivadoEm) {
      // inativado ou segundo fator redefinido entre as duas etapas
      await this.audit(user.email, false, 'mfa_desafio_invalido', ctx, user)
      throw invalid
    }

    const aceito = await consumirCodigo(this.prisma, user, codigo, agora)
    if (!aceito) {
      await this.registerFailure(user)
      await this.audit(user.email, false, 'mfa_falha', ctx, user)
      throw invalid
    }
    // Uso único também na corrida: só um dos pedidos simultâneos marca o desafio.
    const { count } = await this.prisma.desafioDeSegundoFator.updateMany({
      where: { id: rec.id, usadoEm: null },
      data: { usadoEm: agora },
    })
    if (count !== 1) {
      await this.audit(user.email, false, 'mfa_desafio_invalido', ctx, user)
      throw invalid
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: agora, failedLoginAttempts: 0, lockedUntil: null },
    })
    await this.audit(
      user.email,
      true,
      aceito.tipo === 'recuperacao' ? 'mfa_recuperacao' : 'mfa_ok',
      ctx,
      user,
    )
    const tokens = await this.issueTokens(user, ctx)
    return {
      ...tokens,
      user: publicUser(user),
      // a tela avisa quantos códigos de recuperação sobraram
      ...(aceito.tipo === 'recuperacao' ? { codigosRestantes: aceito.restantes } : {}),
    }
  }

  /** E-mail sem conta: bloqueia como uma conta de verdade depois de
   *  MAX_FAILED_ATTEMPTS falhas nos últimos LOCK_MINUTES. */
  private async bloqueadoPorEmail(email: string): Promise<boolean> {
    const falhas = await this.prisma.loginEvent.count({
      where: {
        email,
        success: false,
        reason: { in: FALHAS_QUE_CONTAM },
        createdAt: { gte: new Date(Date.now() - LOCK_MINUTES * 60_000) },
      },
    })
    return falhas >= MAX_FAILED_ATTEMPTS
  }

  /** O usuário dono do e-mail, ou `null` se não houver exatamente UM (S-47). O e-mail é
   *  único por organização no banco e o login não pergunta a organização: com o mesmo
   *  e-mail em duas, `findFirst` escolheria uma por sorte e a senha de uma abriria a
   *  outra. Ambíguo vira "não existe" — a mesma resposta genérica, sem dizer por quê.
   *  A criação de usuário já recusa e-mail repetido entre organizações; isto cobre o
   *  que já estava no banco antes da regra. */
  async usuarioPorEmail(email: string): Promise<UserRow | null> {
    const achados = (await this.prisma.user.findMany({ where: { email }, take: 2 })) as UserRow[]
    if (achados.length > 1)
      this.logger.warn(`e-mail presente em mais de uma organização; entrada recusada: ${email}`)
    return achados.length === 1 ? achados[0] : null
  }

  private async registerFailure(user: UserRow): Promise<void> {
    const attempts = user.failedLoginAttempts + 1
    const data: { failedLoginAttempts: number; lockedUntil?: Date } = {
      failedLoginAttempts: attempts,
    }
    if (attempts >= MAX_FAILED_ATTEMPTS) {
      data.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60_000)
      data.failedLoginAttempts = 0 // reinicia o contador ao aplicar o bloqueio
    }
    await this.prisma.user.update({ where: { id: user.id }, data })
  }

  // ── Refresh (rotação + detecção de reuso) ────────────────────────────────────
  async refresh(refreshToken: string, ctx: ClientContext = {}) {
    const invalid = new UnauthorizedException('Sessão inválida')
    if (!refreshToken) throw invalid

    const rec = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
    })
    if (!rec) throw invalid

    // Token já revogado sendo reutilizado → possível roubo: revoga a família toda.
    if (rec.revokedAt) {
      await this.revokeAllForUser(rec.userId)
      throw invalid
    }
    if (rec.expiresAt < new Date()) throw invalid

    // Teto absoluto (S-17): a rotação renova o refresh a cada uso, então sem teto a
    // sessão de quem não fecha o navegador nunca acabaria. Passou, entra de novo.
    if (passouDoTeto(rec.sessionStartedAt, new Date(), SESSION_MAX_HOURS)) {
      await this.prisma.refreshToken.update({
        where: { id: rec.id },
        data: { revokedAt: new Date() },
      })
      throw invalid
    }

    const user = (await this.prisma.user.findFirst({ where: { id: rec.userId } })) as UserRow | null
    if (!user || user.status !== 'ATIVO') throw invalid

    // Rotação: revoga o atual e emite um novo par, mantendo o início da sessão.
    await this.prisma.refreshToken.update({
      where: { id: rec.id },
      data: { revokedAt: new Date() },
    })
    const tokens = await this.issueTokens(user, ctx, rec.sessionStartedAt)
    return { ...tokens, user: publicUser(user) }
  }

  async logout(refreshToken?: string) {
    if (refreshToken) {
      await this.prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(refreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      })
    }
    return { ok: true }
  }

  /** Derruba TODAS as sessões do usuário na hora: incrementa a versão da sessão (o
   *  access token em uso deixa de valer na próxima requisição) e revoga os refresh. */
  async encerrarSessoes(userId: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { sessionVersion: { increment: 1 } },
    })
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    cacheDeSessao.esquecer(userId)
  }

  /** Nome antigo, mantido para quem já chama (reuso de refresh = possível roubo). */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.encerrarSessoes(userId)
  }

  // ── Troca de senha pelo próprio usuário ──────────────────────────────────────
  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = (await this.prisma.user.findFirst({ where: { id: userId } })) as UserRow | null
    if (!user) throw new UnauthorizedException()
    const ok = await verifyPassword(currentPassword, user.passwordHash)
    if (!ok) throw new BadRequestException('Senha atual incorreta.')
    assertStrongPassword(newPassword, user.email)
    if (await verifyPassword(newPassword, user.passwordHash)) {
      throw new BadRequestException('A nova senha precisa ser diferente da atual.')
    }
    await this.prisma.user.update({
      where: { id: userId },
      // A senha agora é escolhida pela própria pessoa: deixa de ser provisória.
      data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false },
    })
    // Invalida as sessões, inclusive esta (o navegador volta ao login com a senha nova).
    await this.encerrarSessoes(userId)
    return { ok: true }
  }

  // ── Recuperação de senha ─────────────────────────────────────────────────────

  /** Pede o link. Responde SEMPRE a mesma coisa: sucesso, falha, e-mail inexistente,
   *  usuário inativo, canal de e-mail desligado. Qualquer diferença — inclusive no
   *  tempo de resposta ou no código HTTP — transformaria este endpoint público num
   *  detector de "quem tem conta aqui". */
  async requestPasswordReset(email: string, ctx: ClientContext = {}) {
    const norm = normalizeEmail(email)

    if (ctx.ip && !this.ipThrottle.check(ctx.ip)) {
      // Mesmo o excesso de tentativas responde neutro: um 429 seletivo também conta
      // algo a quem está sondando.
      this.logger.warn(`pedido de redefinição barrado por throttle de IP (${ctx.ip})`)
      return RESPOSTA_NEUTRA
    }

    try {
      const user = await this.usuarioPorEmail(norm)
      const motivo = await this.motivoParaNaoEnviar(user)
      if (motivo) {
        // Só no log do servidor. O administrador precisa conseguir descobrir por que
        // "não chegou nada"; quem está do lado de fora, não.
        this.logger.log(`redefinição não enviada para ${norm}: ${motivo}`)
        await this.audit(norm, false, `reset_nao_enviado:${motivo}`, ctx, user ?? undefined)
        return RESPOSTA_NEUTRA
      }

      const alvo = user as UserRow
      // Pedido novo invalida os anteriores: dois links vivos ao mesmo tempo dobram a
      // janela de exposição sem dar nada em troca.
      await this.prisma.passwordResetToken.updateMany({
        where: { userId: alvo.id, usedAt: null },
        data: { usedAt: new Date() },
      })

      const token = generateRefreshToken()
      await this.prisma.passwordResetToken.create({
        data: {
          userId: alvo.id,
          tokenHash: hashToken(token),
          expiresAt: expiraEm(),
          ipAddress: ctx.ip,
        },
      })

      const link = linkDeReset(process.env.WEB_URL ?? '', token)
      await this.mailer.send(alvo.organizationId, {
        to: alvo.email,
        subject: 'Nxt — redefinição de senha',
        text: `Para definir uma nova senha, abra: ${link}\n\nO link vale por ${RESET_TTL_MINUTES} minutos e só pode ser usado uma vez. Se não foi você que pediu, ignore esta mensagem — sua senha continua a mesma.`,
        html: layout(
          'Redefinição de senha',
          `<p>Recebemos um pedido para redefinir a senha de <strong>${escapeHtml(alvo.name)}</strong>.</p>
           <p style="margin:20px 0"><a href="${link}" style="background:#18C07A;color:#0C1410;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;display:inline-block">Definir nova senha</a></p>
           <p style="font-size:12px;color:#5B6B63">O link vale por ${RESET_TTL_MINUTES} minutos e só pode ser usado uma vez.</p>
           <p style="font-size:12px;color:#5B6B63">Se não foi você que pediu, ignore esta mensagem: sua senha continua a mesma.</p>`,
        ),
      })
      await this.audit(norm, true, 'reset_solicitado', ctx, alvo)
    } catch (e) {
      // Falha interna também responde neutro — e fica no log, que é onde importa.
      this.logger.error(`falha ao processar pedido de redefinição de ${norm}: ${String(e)}`)
    }
    return RESPOSTA_NEUTRA
  }

  private async motivoParaNaoEnviar(user: UserRow | null): Promise<MotivoNaoEnviado | null> {
    if (!user) return 'usuario-inexistente'
    if (user.status !== 'ATIVO') return 'usuario-inativo'
    if (!isDeliverableEmail(user.email)) return 'email-inentregavel'
    if (!(await this.mailer.enabled(user.organizationId))) return 'sem-canal-de-email'
    const ultimo = await this.prisma.passwordResetToken.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    })
    if (!podePedirDeNovo(ultimo?.createdAt)) return 'muito-recente'
    return null
  }

  /** Aplica a nova senha. O link é de uso único e some depois. */
  async resetPassword(token: string, novaSenha: string, ctx: ClientContext = {}) {
    const invalido = new BadRequestException('Link inválido ou expirado. Peça um novo.')
    if (!token) throw invalido

    const rec = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(token) },
    })
    if (!tokenUtilizavel(rec)) throw invalido

    const user = (await this.prisma.user.findFirst({
      where: { id: rec!.userId },
    })) as UserRow | null
    if (!user || user.status !== 'ATIVO') throw invalido

    assertStrongPassword(novaSenha, user.email)

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(novaSenha),
        // Quem esqueceu a senha muito provavelmente errou várias vezes antes e está
        // com a conta bloqueada. Redefinir e continuar trancado do lado de fora seria
        // resolver o problema e não deixar entrar.
        failedLoginAttempts: 0,
        lockedUntil: null,
        // Quem redefine pelo link do e-mail escolhe a própria senha: deixa de ser provisória.
        mustChangePassword: false,
      },
    })
    await this.prisma.passwordResetToken.update({
      where: { id: rec!.id },
      data: { usedAt: new Date() },
    })

    // Se a senha foi trocada porque a conta pode ter sido comprometida, deixar as
    // sessões antigas vivas anularia a troca.
    await this.encerrarSessoes(user.id)
    await this.audit(user.email, true, 'reset_concluido', ctx, user)
    return { ok: true }
  }

  // ── Emissão de tokens ────────────────────────────────────────────────────────
  /** `inicio` é o começo da sessão: o login passa agora; o refresh repassa o do token
   *  anterior, para o teto absoluto contar desde o login e não desde a última rotação. */
  private async issueTokens(user: UserRow, ctx: ClientContext, inicio: Date = new Date()) {
    const accessToken = this.signAccess(user, inicio)
    const refreshToken = generateRefreshToken()
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 86_400_000),
        userAgent: ctx.userAgent,
        ipAddress: ctx.ip,
        sessionStartedAt: inicio,
      },
    })
    return { accessToken, refreshToken }
  }

  /** Access token (HS256, curto). Mantém o formato de claims do legado OIDC. */
  signAccess(
    user: AuthUser & {
      sessionVersion?: number
      mustChangePassword?: boolean
      segundoFatorAtivadoEm?: Date | null
    },
    inicio: Date = new Date(),
  ): string {
    const options: jwt.SignOptions = {
      algorithm: 'HS256',
      subject: user.id,
      issuer: JWT_ISSUER,
      jwtid: randomUUID(), // torna cada token único (e habilita revogação por jti no futuro)
      expiresIn: ACCESS_TTL as jwt.SignOptions['expiresIn'],
    }
    return jwt.sign(
      {
        email: user.email,
        preferred_username: user.email,
        name: user.name,
        org_id: user.organizationId,
        role: user.role,
        realm_access: { roles: [user.role] },
        // Conferidos a cada requisição pelo JwtStrategy (S-14, S-17) e pelo guard da
        // troca obrigatória (S-05). A tela usa `trocar_senha` para abrir a troca.
        sv: user.sessionVersion ?? 0,
        auth_time: Math.floor(inicio.getTime() / 1000),
        trocar_senha: !!user.mustChangePassword,
        // S-08: só para a tela abrir o cadastro; quem impõe é o SegundoFatorGuard (banco).
        segundo_fator_pendente: segundoFatorPendente(user.role, !!user.segundoFatorAtivadoEm),
      },
      process.env.AUTH_JWT_SECRET as string,
      options,
    )
  }

  private async audit(
    email: string,
    success: boolean,
    reason: string | null,
    ctx: ClientContext,
    user?: UserRow,
  ): Promise<void> {
    await this.prisma.loginEvent.create({
      data: {
        email,
        success,
        reason: reason ?? undefined,
        organizationId: user?.organizationId,
        userId: user?.id,
        ipAddress: ctx.ip,
        userAgent: ctx.userAgent,
      },
    })
  }
}
