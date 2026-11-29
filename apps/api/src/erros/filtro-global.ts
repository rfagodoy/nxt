import {
  Catch,
  Inject,
  Logger,
  Optional,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common'
import type { Request, Response } from 'express'
import { classificarErro } from './classificar-erro'
import { requestIdAtual } from '../observability/structured-logger'
import { rotaGenerica } from '../observability/log-format'

/** Quem fez a requisição, lido do token já conferido pelo guard (ou nada, se anônimo). */
export function autorDaRequisicao(req: Request): {
  usuarioId: string | null
  organizationId: string | null
} {
  const u = (req as Request & { user?: { sub?: unknown; org_id?: unknown } }).user
  return {
    usuarioId: typeof u?.sub === 'string' ? u.sub : null,
    organizationId: typeof u?.org_id === 'string' ? u.org_id : null,
  }
}

/** Dados de um erro inesperado, entregues a quem o guarda (tabela de erros). */
export interface ErroInesperado {
  referencia: string
  metodo: string
  rota: string
  status: number
  usuarioId: string | null
  organizationId: string | null
  erro: unknown
}

/** Quem guarda o erro inesperado. O filtro não conhece o banco: assim ele funciona
 *  (e é testado) sem ele, e uma falha ao gravar nunca muda a resposta. */
export interface GuardaDeErros {
  registrar(e: ErroInesperado): Promise<void>
}

/** Token de injeção da guarda (interface não existe em tempo de execução). */
export const GUARDA_DE_ERROS = Symbol('GUARDA_DE_ERROS')

/** Ponto único de erro da API (padrão 2.20 e 4.2). Ver `classificar-erro.ts`. */
@Catch()
export class FiltroGlobalDeErros implements ExceptionFilter {
  private readonly logger = new Logger('Erro')

  constructor(@Optional() @Inject(GUARDA_DE_ERROS) private readonly guarda?: GuardaDeErros) {}

  catch(erro: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp()
    const req = http.getRequest<Request>()
    const res = http.getResponse<Response>()
    const { status, corpo, inesperado } = classificarErro(erro)
    const referencia =
      requestIdAtual() ?? (res.getHeader?.('x-request-id') as string | undefined) ?? ''

    if (inesperado) {
      const autor = autorDaRequisicao(req)
      const rota = rotaGenerica(req.originalUrl ?? req.url ?? '')
      const texto = erro instanceof Error ? `${erro.name}: ${erro.message}` : String(erro)
      this.logger.error(
        `${req.method} ${rota} ${status} ref=${referencia} usuario=${autor.usuarioId ?? '-'} org=${autor.organizationId ?? '-'} ${texto}`,
        erro instanceof Error ? erro.stack : undefined,
      )
      void this.guarda
        ?.registrar({ referencia, metodo: req.method, rota, status, ...autor, erro })
        .catch(() => undefined)
    }

    // Fluxo já começou (ex.: tempo real): não há como trocar o status; só encerra.
    if (res.headersSent) {
      res.end()
      return
    }
    res.status(status).json(referencia ? { ...corpo, referencia } : corpo)
  }
}
