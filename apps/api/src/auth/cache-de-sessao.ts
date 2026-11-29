import { SESSION_CACHE_MS } from './jwt.constants'
import type { EstadoDaSessao } from './sessao'

/**
 * Cache curto do estado da sessão por usuário. Conferir a versão no banco a cada
 * requisição é o que faz a inativação valer na hora; o cache de poucos segundos só
 * evita uma consulta por chamada quando a tela dispara várias ao mesmo tempo.
 *
 * Quem muda a versão no MESMO processo chama `esquecer` e a próxima requisição já vê o
 * valor novo. Com mais de um processo da API, o atraso máximo é o TTL.
 */
export class CacheDeSessao {
  private readonly itens = new Map<string, { estado: EstadoDaSessao | null; ate: number }>()

  constructor(
    private readonly ttlMs: number,
    private readonly agora: () => number = Date.now,
  ) {}

  async obter(
    userId: string,
    carregar: () => Promise<EstadoDaSessao | null>,
  ): Promise<EstadoDaSessao | null> {
    const agora = this.agora()
    const item = this.itens.get(userId)
    if (item && item.ate > agora) return item.estado
    const estado = await carregar()
    if (this.ttlMs > 0) {
      if (this.itens.size > 5000) this.podar(agora)
      this.itens.set(userId, { estado, ate: agora + this.ttlMs })
    }
    return estado
  }

  esquecer(userId: string): void {
    this.itens.delete(userId)
  }

  private podar(agora: number): void {
    for (const [id, item] of this.itens) if (item.ate <= agora) this.itens.delete(id)
  }
}

/** Instância do processo, compartilhada pelo JwtStrategy e por quem muda a versão. */
export const cacheDeSessao = new CacheDeSessao(SESSION_CACHE_MS)
