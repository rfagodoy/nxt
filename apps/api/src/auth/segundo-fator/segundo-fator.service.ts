import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'
import { PrismaService } from '../../prisma.service'
import { canEncrypt, decryptSecret, encryptSecret } from '../../notifications/secret-box'
import { verifyPassword } from '../password'
import { cacheDeSessao } from '../cache-de-sessao'
import { conferirCodigo, gerarSegredo, normalizarCodigo, uriOtpauth } from './totp'
import { qrEmSvg } from './qr-svg'
import { gerarCodigosDeRecuperacao, hashDoCodigo } from './codigos-de-recuperacao'
import { consumirCodigo } from './conferencia'
import { segundoFatorObrigatorioParaAdmin } from './obrigatoriedade'

/* Cadastro, confirmação e desativação do segundo fator pela própria pessoa (S-08).
 *
 * O segredo é cifrado com o secret-box (AES-256-GCM). A chave é MAIL_ENCRYPTION_KEY,
 * obrigatória em produção (config/ambiente.ts); fora de produção, na falta dela, o
 * secret-box usa AUTH_JWT_SECRET. Trocar a chave sem rodar `tools/rotate-mail-key.mjs`
 * torna os segredos ilegíveis — e a pessoa precisaria de um código de recuperação ou da
 * redefinição pelo administrador. */

export interface EstadoDoSegundoFator {
  ativo: boolean
  ativadoEm: Date | null
  /** códigos de recuperação ainda não usados */
  codigosRestantes: number
  /** a pessoa é obrigada a ter (admin com a obrigação ligada) */
  obrigatorio: boolean
}

const CODIGO_ERRADO =
  'Código incorreto. Confira se o horário do celular está automático e digite o código que aparece agora no aplicativo.'

@Injectable()
export class SegundoFatorService {
  constructor(private readonly prisma: PrismaService) {}

  private async usuario(userId: string) {
    const u = await this.prisma.user.findFirst({ where: { id: userId } })
    if (!u) throw new UnauthorizedException()
    return u
  }

  async estado(userId: string): Promise<EstadoDoSegundoFator> {
    const u = await this.usuario(userId)
    const codigosRestantes = await this.prisma.codigoDeRecuperacao.count({
      where: { userId, usadoEm: null },
    })
    return {
      ativo: !!u.segundoFatorAtivadoEm,
      ativadoEm: u.segundoFatorAtivadoEm,
      codigosRestantes: u.segundoFatorAtivadoEm ? codigosRestantes : 0,
      obrigatorio: u.role === 'admin' && segundoFatorObrigatorioParaAdmin(),
    }
  }

  /** Gera um segredo NOVO a cada chamada (o anterior, não confirmado, deixa de valer) e
   *  devolve o que o aplicativo precisa. O segredo só vale depois de `confirmar`. */
  async iniciarCadastro(userId: string) {
    const u = await this.usuario(userId)
    if (u.segundoFatorAtivadoEm) {
      throw new ConflictException(
        'O segundo fator já está ativo. Para trocar de aparelho, desative-o antes.',
      )
    }
    if (!canEncrypt()) {
      throw new ServiceUnavailableException(
        'O servidor ainda não tem a chave de criptografia configurada. Avise o administrador do sistema.',
      )
    }
    const segredo = gerarSegredo()
    await this.prisma.user.update({
      where: { id: userId },
      data: { segundoFatorPendente: encryptSecret(segredo) },
    })
    const uri = uriOtpauth(u.email, segredo)
    return { segredo, uri, qrSvg: qrEmSvg(uri) }
  }

  /** Confere um código do segredo pendente e ativa. Devolve os códigos de recuperação —
   *  a ÚNICA vez em que aparecem — e encerra as sessões: a pessoa entra de novo, já com o
   *  código, o que também prova que o aplicativo ficou certo. */
  async confirmar(userId: string, codigo: string, agora: Date = new Date()) {
    const u = await this.usuario(userId)
    if (u.segundoFatorAtivadoEm) throw new ConflictException('O segundo fator já está ativo.')
    const segredo = decryptSecret(u.segundoFatorPendente)
    if (!segredo) {
      throw new BadRequestException('Comece o cadastro de novo: leia o QR Code outra vez.')
    }
    const passo = conferirCodigo(segredo, normalizarCodigo(codigo), agora, null)
    if (passo === null) throw new BadRequestException(CODIGO_ERRADO)

    const codigos = gerarCodigosDeRecuperacao()
    const hashes = await Promise.all(codigos.map(hashDoCodigo))
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          segundoFatorSegredo: u.segundoFatorPendente,
          segundoFatorPendente: null,
          segundoFatorAtivadoEm: agora,
          segundoFatorUltimoPasso: passo,
          sessionVersion: { increment: 1 },
        },
      })
      await tx.codigoDeRecuperacao.deleteMany({ where: { userId } })
      await tx.codigoDeRecuperacao.createMany({
        data: hashes.map((codigoHash) => ({ userId, codigoHash })),
      })
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: agora },
      })
    })
    cacheDeSessao.esquecer(userId)
    return { codigosDeRecuperacao: codigos }
  }

  /** Desliga, com a senha E um código (do aplicativo ou de recuperação): quem achou o
   *  computador aberto não tira a proteção só com a sessão. Admin com a obrigação ligada
   *  não desativa — ficaria bloqueado na hora. */
  async desativar(userId: string, senha: string, codigo: string, agora: Date = new Date()) {
    const u = await this.usuario(userId)
    if (!u.segundoFatorAtivadoEm) throw new BadRequestException('O segundo fator não está ativo.')
    if (u.role === 'admin' && segundoFatorObrigatorioParaAdmin()) {
      throw new ForbiddenException(
        'Administradores precisam manter o segundo fator. Para trocar de aparelho, peça a outro administrador que redefina o seu.',
      )
    }
    const senhaCerta = await verifyPassword(senha, u.passwordHash)
    const aceito = senhaCerta ? await consumirCodigo(this.prisma, u, codigo, agora) : null
    if (!aceito) throw new BadRequestException('Senha ou código incorretos.')
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: SEM_SEGUNDO_FATOR })
      await tx.codigoDeRecuperacao.deleteMany({ where: { userId } })
      await tx.desafioDeSegundoFator.deleteMany({ where: { userId } })
    })
    return { ok: true }
  }
}

/** Colunas do segundo fator zeradas: desativação pela pessoa ou redefinição pelo admin. */
export const SEM_SEGUNDO_FATOR = {
  segundoFatorSegredo: null,
  segundoFatorPendente: null,
  segundoFatorAtivadoEm: null,
  segundoFatorUltimoPasso: null,
} as const
