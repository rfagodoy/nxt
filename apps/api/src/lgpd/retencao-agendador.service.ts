import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { TravaService } from '../realtime/trava.service'
import { RetencaoService } from './retencao.service'

/* Uma vez por dia, somando todas as instâncias (a trava fica até expirar). */
const JANELA_MS = 23 * 60 * 60_000

/** Rotina diária de retenção (P-02). Sem prazo configurado ela roda, não altera nada e
 *  deixa no registro de LGPD que não fez nada — assim dá para provar que ela existe. */
@Injectable()
export class RetencaoAgendadorService implements OnModuleInit {
  private readonly logger = new Logger('RetencaoLgpd')
  constructor(
    private readonly retencao: RetencaoService,
    private readonly trava: TravaService,
  ) {}

  onModuleInit() {
    // longe do boot e das outras rotinas (motor de datas, varredura de prazos)
    setTimeout(() => void this.rodar(), 7 * 60_000)
    setInterval(() => void this.rodar(), 24 * 60 * 60_000)
  }

  private async rodar() {
    try {
      await this.trava.executar(
        'retencao-lgpd',
        JANELA_MS,
        () => this.retencao.executarTodas(),
        false,
      )
    } catch (e) {
      this.logger.error(`rotina de retenção falhou: ${String(e)}`)
    }
  }
}
