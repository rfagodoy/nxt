import { Injectable, Logger } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { sanearTexto } from '../observability/log-format'
import type { ErroInesperado, GuardaDeErros } from './filtro-global'

/* Guarda do erro inesperado numa tabela, para o admin consultar pela referência que o
 * usuário leu na tela (padrão 4.2). O log continua sendo a fonte completa; a tabela é o
 * atalho de quem não tem acesso ao servidor — numa instalação on-premise, quase todos.
 *
 * Duas regras duras:
 *  - nunca lança: uma falha ao guardar o erro não pode virar um segundo erro na resposta;
 *  - nada entra sem saneamento: mensagem e pilha passam por `sanearTexto`. */

export const MAX_MENSAGEM = 2000
export const MAX_PILHA = 8000
const UMA_HORA = 60 * 60 * 1000

export interface DadosDoRegistro {
  criadoEm: Date
  referencia: string
  organizationId: string | null
  usuarioId: string | null
  metodo: string
  rota: string
  status: number
  tipo: string
  mensagem: string
  pilha: string | null
}

const cortar = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1) + '…' : s)

/** Linha da tabela a partir do erro (pura: saneia e corta). */
export function montarRegistro(e: ErroInesperado, agora = new Date()): DadosDoRegistro {
  const erro = e.erro
  const tipo = erro instanceof Error ? erro.name : typeof erro
  const mensagem = erro instanceof Error ? erro.message : String(erro)
  const pilha = erro instanceof Error && erro.stack ? erro.stack : null
  return {
    criadoEm: agora,
    referencia: cortar(e.referencia || '-', 64),
    organizationId: e.organizationId ? cortar(e.organizationId, 64) : null,
    usuarioId: e.usuarioId ? cortar(e.usuarioId, 64) : null,
    metodo: cortar(e.metodo, 10),
    rota: cortar(e.rota, 400),
    status: e.status,
    tipo: cortar(tipo || 'Erro', 200),
    mensagem: cortar(sanearTexto(mensagem || '(sem mensagem)'), MAX_MENSAGEM),
    pilha: pilha ? cortar(sanearTexto(pilha), MAX_PILHA) : null,
  }
}

/** Dias de retenção: `ERROS_RETENCAO_DIAS` (padrão 90). */
export function diasDeRetencao(valor = process.env.ERROS_RETENCAO_DIAS): number {
  const n = Number(valor)
  return Number.isInteger(n) && n > 0 ? n : 90
}

export interface ErroParaTela {
  id: string
  criadoEm: Date
  referencia: string
  usuarioId: string | null
  metodo: string
  rota: string
  status: number
  tipo: string
  mensagem: string
  pilha: string | null
}

@Injectable()
export class RegistroDeErrosService implements GuardaDeErros {
  private readonly logger = new Logger('RegistroDeErros')
  private ultimoExpurgo = 0

  constructor(private readonly prisma: PrismaService) {}

  async registrar(e: ErroInesperado): Promise<void> {
    try {
      await this.prisma.erroRegistrado.create({ data: montarRegistro(e) })
      await this.expurgarSePreciso()
    } catch (falha) {
      // Só o log: o erro original já foi registrado nele pelo filtro.
      this.logger.warn(
        `não foi possível guardar o erro ${e.referencia}: ${falha instanceof Error ? falha.message : String(falha)}`,
      )
    }
  }

  /** Apaga o que passou da retenção, no máximo uma vez por hora por instância. */
  private async expurgarSePreciso(agora = Date.now()): Promise<void> {
    if (agora - this.ultimoExpurgo < UMA_HORA) return
    this.ultimoExpurgo = agora
    const limite = new Date(agora - diasDeRetencao() * 24 * UMA_HORA)
    await this.prisma.erroRegistrado.deleteMany({ where: { criadoEm: { lt: limite } } })
  }

  /** Erros da organização do admin, mais novos primeiro. `referencia` filtra pelo código. */
  async listar(
    organizationId: string,
    opcoes: { referencia?: string; pagina?: number; porPagina?: number } = {},
  ) {
    const porPagina = Math.min(Math.max(Number(opcoes.porPagina) || 50, 1), 200)
    const pagina = Math.max(Number(opcoes.pagina) || 1, 1)
    const referencia = (opcoes.referencia ?? '').trim().slice(0, 64)
    const where = { organizationId, ...(referencia ? { referencia } : {}) }
    const [total, linhas] = await Promise.all([
      this.prisma.erroRegistrado.count({ where }),
      this.prisma.erroRegistrado.findMany({
        where,
        orderBy: { criadoEm: 'desc' },
        skip: (pagina - 1) * porPagina,
        take: porPagina,
      }),
    ])
    const rows: ErroParaTela[] = linhas.map((l) => ({
      id: String(l.id),
      criadoEm: l.criadoEm,
      referencia: l.referencia,
      usuarioId: l.usuarioId,
      metodo: l.metodo,
      rota: l.rota,
      status: l.status,
      tipo: l.tipo,
      mensagem: l.mensagem,
      pilha: l.pilha,
    }))
    return { rows, total, pagina, porPagina }
  }
}
