import { ConflictException, Injectable, Logger, OnModuleInit } from '@nestjs/common'
import {
  daysBetween,
  todayISO,
  terminoVigente,
  valorVigente,
  consumo,
  proximaDataReajuste,
  planejarReajuste,
  pagasAlcancadas,
  acumuladoPeriodo,
  campoRenovacao,
  avancarContrato as avancarContratoCore,
} from '@nxt/contracts-core'
import type { CoreReajusteRealizado } from '@nxt/contracts-core'
import type { MotivoNaoAplicar } from '@nxt/contracts-core'
import { PrismaService } from '../prisma.service'
import { RealtimeService } from '../realtime/realtime.service'
import { TravaService } from '../realtime/trava.service'
import { SettingsService } from '../settings/settings.service'
import { ContractsService } from '../contracts/contracts.service'
import { StorageService } from '../files/storage.service'
import { collectAttachmentKeys } from '../files/attachment-keys'
import { dinheiroParaGravar } from '../contracts/dinheiro-do-contrato'
import { NOTIF_PARAMS_KEY, SEVERIDADE_RANK } from './notification-params'

const INDICES_KEY = 'nxt:settings:contratos:indices'
const INDICE_VALORES_KEY = 'nxt:settings:contratos:indice-valores'

/* Motor de datas do contrato: roda diariamente (agendador in-process, sem dependência
   externa) e também via POST /api/notifications/run. Duas tarefas:
   1) AÇÃO no término: renovação automática (cláusula → renovacoes[], NÃO gera aditivo) e
      encerramento automático — tudo logado na auditoria como usuário "Sistema".
   2) AVISO: gera/atualiza notificações de Vigência, Reajuste e Consumo conforme os
      parâmetros (AppSetting), com dedup; resolve (remove) as que não valem mais. */

export { NOTIF_PARAMS_KEY } from './notification-params'

interface Params {
  vigencia: { enabled: boolean; dias: number[] } // faixas de antecedência (ex.: [60,30,7])
  reajuste: { enabled: boolean; dias: number } // apenas o AVISO de reajuste
  consumo: { enabled: boolean; percentuais: number[] } // limites (ex.: [80,100])
  renovacaoAutomatica: boolean // liga/desliga a renovação global
  indicesAutoImport: boolean // import diário dos valores de índice do BCB
  /* FREIO DE EMERGÊNCIA, não configuração. Quem decide se um reajuste é automático é a
     linha do contrato (aplicacao=AUTOMATICA) — interruptor único, no lugar onde a decisão
     tem contexto e consequência conhecida. Este campo existe para parar o motor de uma vez
     quando algo dá errado (índice importado torto, cadastro que dispara reajustes demais),
     sem editar contrato por contrato. Nasce DESPAUSADO: ligá-lo é declarar emergência. */
  reajustePausado: boolean
}
export const DEFAULT_PARAMS: Params = {
  vigencia: { enabled: true, dias: [60, 30, 7] },
  reajuste: { enabled: true, dias: 15 },
  consumo: { enabled: true, percentuais: [80, 100] },
  renovacaoAutomatica: true,
  indicesAutoImport: true,
  reajustePausado: false,
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/* Datas e derivações do contrato vêm de @nxt/contracts-core — implementação única,
   compartilhada com o front. Aqui ficam só formatação e regra de notificação. */
const fmtBR = (iso: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')
const fmtMesAno = (iso: string) => (iso ? iso.slice(0, 7).split('-').reverse().join('/') : '') // mm/aaaa (data base de reajuste)
const label = (c: any) => c.titulo || `Contrato ${c.numero}`

const aMoney = (n: number) =>
  (Number(n) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

interface Upsert {
  dedupKey: string
  contractId: string
  tipo: string
  severidade: string
  titulo: string
  mensagem: string
}

/** O que o motor fez (ou, no dry-run, faria) com UM contrato. */
interface Evolucao {
  reajustes: ReajusteAplicado[]
  /** reajustes que o motor NÃO aplicou, e por quê */
  pendentes: ReajustePendente[]
  renovados: number
  encerrados: number
  campoLanc: 'pagamentos' | 'recebimentos'
  gerouParcelas: boolean
}

/** Por que um reajuste devido não foi aplicado. Os cinco primeiros vêm do core
 *  (`planejarReajuste`); os dois últimos são decisões desta camada. */
export type MotivoPendente =
  | MotivoNaoAplicar
  | 'PAUSADO' // o core aplicaria, mas um administrador acionou o freio de emergência
  | 'INTERROMPIDO' // o laço parou antes (renovação não pôde avançar) e travou o reajuste

/** Um reajuste devido que o motor deixou de aplicar. Existe para que a execução nunca
 *  devolva "0 reajustes" sem dizer o motivo: um silêncio custa mais tempo de quem opera
 *  do que qualquer erro que a tela consiga mostrar. */
export interface ReajustePendente {
  contratoId: string
  numero: string
  reajusteId: string
  indice: string
  /** competência devida ('yyyy-mm-01'); '' quando a linha não tem agenda */
  competencia: string
  /** % que seria aplicado, quando calculável — 0 quando o índice não permite saber */
  percentual: number
  motivo: MotivoPendente
}

/** Um reajuste que o motor aplicou (ou, no dry-run, aplicaria). */
export interface ReajusteAplicado {
  contratoId: string
  numero: string
  reajusteId: string
  indice: string
  competencia: string
  percentual: number
  base: 'total' | 'parcela'
  valorAnterior: number
  valorNovo: number
  parcelaAnterior: number
  parcelaNova: number
  parcelasReajustadas: number
  /** parcelas já pagas alcançadas pela competência — o motor NÃO as reprecifica */
  pagasAlcancadas: number
  /** quanto deixaria de ser cobrado nessas parcelas; decisão humana, não do motor */
  diferencaNaoCobrada: number
}

@Injectable()
export class ContractSchedulerService implements OnModuleInit {
  private readonly logger = new Logger('ContractScheduler')
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly contracts: ContractsService,
    private readonly storage: StorageService,
    private readonly realtime: RealtimeService,
    private readonly trava: TravaService,
  ) {}

  /* Trava ENTRE INSTÂNCIAS do motor. Liberada ao terminar: rodar de novo no mesmo dia é
     inofensivo (o motor é idempotente); o que duplica auditoria é rodar AO MESMO TEMPO.
     O prazo cobre uma base grande; se a instância cair no meio, ela expira sozinha. */
  static readonly TRAVA_MOTOR = 'motor-datas'
  static readonly DURACAO_MOTOR_MS = 2 * 60 * 60_000

  onModuleInit() {
    /* agendador in-process: dispara ~3h da manhã, todo dia (sem @nestjs/schedule) */
    const scheduleNext = () => {
      const now = new Date()
      const next = new Date(now)
      next.setHours(3, 0, 0, 0)
      if (next <= now) next.setDate(next.getDate() + 1)
      setTimeout(() => {
        void this.runAll().finally(scheduleNext)
      }, next.getTime() - now.getTime())
    }
    scheduleNext()
    /* varredura no boot (com atraso) para não deixar pendências acumuladas */
    setTimeout(() => {
      void this.runAll()
    }, 20_000)
  }

  /** Trava anti-concorrência: o boot (+20s) pode coincidir com o agendamento das 3h ou
   *  com um POST /run manual. Duas execuções sobre o mesmo estado duplicam a auditoria. */
  private running = false

  private async runAll() {
    if (this.running) {
      this.logger.warn('runAll já em execução — ignorando disparo concorrente')
      return
    }
    this.running = true
    try {
      /* `running` segura o disparo duplo DENTRO deste processo; a trava segura ENTRE
         instâncias — as 3h e o boot de cada uma disparam juntos quando há mais de uma. */
      const r = await this.trava.executar(
        ContractSchedulerService.TRAVA_MOTOR,
        ContractSchedulerService.DURACAO_MOTOR_MS,
        async () => {
          const orgs = await this.prisma.contract.findMany({
            distinct: ['organizationId'],
            select: { organizationId: true },
          })
          for (const { organizationId } of orgs) {
            await this.importIndices(organizationId) // atualiza valores de índice (BCB) antes das notificações
            await this.runForOrg(organizationId)
          }
          await this.sweepOrphans() // storage é global (a key carrega o prefixo da org) → varre uma vez só
        },
      )
      if (!r.executou)
        this.logger.log(
          'motor de datas já está rodando em outra instância — esta execução foi pulada',
        )
    } catch (e) {
      this.logger.error(`runAll falhou: ${String(e)}`)
    } finally {
      this.running = false
    }
  }

  /* FRENTE 2 — varredura de órfãos agendada. A Frente 1 (apagar no salvar) cobre remover/
     substituir; sobra o lixo que nasce de "subiu o arquivo e nunca salvou o contrato" e de
     um delete que falhou na exclusão. Esta rotina os recolhe todo dia, sem ninguém rodar nada.

     TRÊS GUARDAS contra apagar arquivo vivo (o custo de um órfão é zero; o de perder um
     anexo, não):
      1. Reconhecimento por SHAPE (collectAttachmentKeys): impossível uma lista desatualizada
         tratar um anexo real como órfão.
      2. Trava anti-scan-quebrado: há contratos mas nenhuma referência reconhecida → não apaga
         nada (formato de key mudou? base ilegível?). Na dúvida, não apaga.
      3. Janela de graça: só reapa blob comprovadamente mais velho que `graceHours`. Um upload
         recém-feito cujo contrato ainda não foi salvo fica protegido até o dono desistir. */
  async sweepOrphans(
    graceHours = 48,
  ): Promise<{
    blobs: number
    referenciados: number
    orfaos: number
    apagados: number
    protegidos: number
  }> {
    const vazio = { blobs: 0, referenciados: 0, orfaos: 0, apagados: 0, protegidos: 0 }
    try {
      const objetos = await this.storage.list()
      const contratos = await this.prisma.contract.findMany()
      const referenciadas = new Set<string>()
      for (const c of contratos) collectAttachmentKeys(c, referenciadas)

      if (contratos.length > 0 && referenciadas.size === 0) {
        this.logger.warn(
          'varredura de órfãos ABORTADA: há contratos mas nenhuma referência reconhecida (scan quebrado?). Nada apagado.',
        )
        return { ...vazio, blobs: objetos.length }
      }

      const limite = Date.now() - graceHours * 3_600_000
      let orfaos = 0,
        apagados = 0,
        protegidos = 0
      for (const o of objetos) {
        if (referenciadas.has(o.key)) continue
        orfaos++
        /* só apaga o que SABIDAMENTE já passou da janela de graça; idade desconhecida = protege */
        const velho = o.lastModified instanceof Date && o.lastModified.getTime() <= limite
        if (!velho) {
          protegidos++
          continue
        }
        try {
          await this.storage.delete(o.key)
          apagados++
        } catch (e) {
          this.logger.warn(`varredura: falha ao apagar órfão ${o.key}: ${String(e)}`)
        }
      }
      if (orfaos)
        this.logger.log(
          `varredura de órfãos: ${objetos.length} blob(s), ${orfaos} órfão(s), ${apagados} apagado(s), ${protegidos} na janela de graça`,
        )
      return {
        blobs: objetos.length,
        referenciados: referenciadas.size,
        orfaos,
        apagados,
        protegidos,
      }
    } catch (e) {
      this.logger.warn(`varredura de órfãos falhou: ${String(e)}`)
      return vazio
    }
  }

  /* Import diário dos valores de índice do BCB (Fase 3). Lê o catálogo de índices da org
     (com Código SGS) e mescla a série na tabela de valores. Primeira vez de um índice =
     série completa; depois, janela recente. Falha graciosa (offline/on-prem = no-op). */
  async importIndices(
    organizationId: string,
  ): Promise<{ atualizados: number; ignorado?: boolean }> {
    try {
      const params = await this.loadParams(organizationId)
      if (!params.indicesAutoImport) return { atualizados: 0, ignorado: true }
      const catalogo =
        ((await this.settings.get(organizationId, INDICES_KEY)).value as Array<{
          id: string
          label: string
          code?: string
        }> | null) ?? []
      const comSgs = catalogo.filter((i) => i.code && /^\d+$/.test(i.code))
      if (!comSgs.length) return { atualizados: 0 }
      const valores =
        ((await this.settings.get(organizationId, INDICE_VALORES_KEY)).value as Record<
          string,
          Record<string, number>
        > | null) ?? {}
      let atualizados = 0
      for (const idx of comSgs) {
        try {
          const existente = valores[idx.id] ?? {}
          const primeira = Object.keys(existente).length === 0
          const dados = await this.contracts.importBcb(
            idx.code as string,
            undefined,
            undefined,
            primeira,
          )
          if (!dados.length) continue
          // NÃO sobrescreve competência já existente (valor manual é a fonte de verdade;
          // índice publicado é final). O import só PREENCHE as competências ausentes.
          const merged = { ...existente }
          for (const d of dados) if (!(d.competencia in merged)) merged[d.competencia] = d.valor
          valores[idx.id] = merged
          atualizados++
        } catch (e) {
          this.logger.warn(`importIndices ${idx.label} (${idx.code}) falhou: ${String(e)}`)
        }
      }
      if (atualizados) await this.settings.put(organizationId, INDICE_VALORES_KEY, valores)
      return { atualizados }
    } catch (e) {
      this.logger.warn(`importIndices org ${organizationId} falhou: ${String(e)}`)
      return { atualizados: 0 }
    }
  }

  /** Execução sob demanda (endpoint /run, admin): espelha a rotina diária para UMA org —
   *  importa os índices do BCB (se habilitado) e roda o motor de datas/notificações.
   *  `dryRun` calcula tudo e não grava NADA — serve para conferir o que o motor faria
   *  antes de deixá-lo aplicar reajustes sobre uma base histórica. */
  async runNow(organizationId: string, dryRun = false) {
    /* dry-run não grava nada: pode rodar junto com qualquer execução */
    if (dryRun) {
      const engine = await this.runForOrg(organizationId, true)
      return { dryRun, indices: 0, ...engine }
    }
    /* Execução de verdade respeita a MESMA trava da rotina automática: o clique do admin
       não pode rodar por cima do motor das 3h (nesta ou em outra instância). */
    const r = await this.trava.executar(
      ContractSchedulerService.TRAVA_MOTOR,
      ContractSchedulerService.DURACAO_MOTOR_MS,
      async () => {
        const indices = await this.importIndices(organizationId)
        const engine = await this.runForOrg(organizationId, false)
        return { dryRun, indices: indices.ignorado ? 0 : indices.atualizados, ...engine }
      },
    )
    if (!r.executou) {
      throw new ConflictException(
        'O motor de datas já está rodando (execução automática ou de outro administrador). Tente de novo em alguns minutos.',
      )
    }
    return r.resultado
  }

  /** Executa o motor para UMA organização. Retorna um resumo (usado pelo endpoint /run). */
  async runForOrg(organizationId: string, dryRun = false) {
    const params = await this.loadParams(organizationId)
    const today = todayISO()
    // arquivado (L-04) não evolui nem avisa
    const contracts = (await this.prisma.contract.findMany({
      where: { organizationId, arquivadoEm: null },
    })) as any[]
    const series =
      ((await this.settings.get(organizationId, INDICE_VALORES_KEY)).value as Record<
        string,
        Record<string, number>
      > | null) ?? {}
    const rotuloIndice = await this.loadIndiceLabels(organizationId)
    let renovados = 0,
      encerrados = 0
    const activeKeys: string[] = []
    const upserts: Upsert[] = []
    const reajustesAplicados: ReajusteAplicado[] = []
    const reajustesPendentes: ReajustePendente[] = []

    for (const c of contracts) {
      /* 0+1) AVANÇA A LINHA DO TEMPO do contrato: reajuste e renovação INTERCALADOS por data.
         Não basta reajustar tudo e depois renovar tudo: num contrato com períodos represados
         as parcelas dos períodos futuros ainda não existem quando os reajustes rodam, e as
         parcelas criadas depois nasceriam todas no preço de hoje. A cada volta aplicamos o
         evento MAIS ANTIGO — reajuste cuja competência cabe na vigência atual, senão renovação. */
      const evolucao = this.avancarContrato(c, params, series, rotuloIndice, today)
      renovados += evolucao.renovados
      encerrados += evolucao.encerrados
      reajustesAplicados.push(...evolucao.reajustes)
      reajustesPendentes.push(...evolucao.pendentes)

      if (!dryRun && (evolucao.reajustes.length || evolucao.renovados || evolucao.encerrados)) {
        await this.persistirEvolucao(c, evolucao)
      }
      /* DIFERENÇA NÃO COBRADA — DERIVADA do estado, não emitida como efeito colateral.
         Antes, o alerta só nascia na execução que APLICAVA o reajuste: na varredura da
         madrugada seguinte nada o recriava, e o `deleteMany` das obsoletas o apagava. Um
         alerta que só existe se você estava olhando na hora não é um alerta.
         Agora percorremos os reajustes JÁ APLICADOS e recalculamos: a parcela paga não é
         reprecificada, então seu previsto não muda e a conta é estável — o alerta persiste
         enquanto a diferença existir, e some se alguém estornar a parcela. */
      for (const rr of (c.reajustesRealizados as any[]) ?? []) {
        /* base 'total' não reprecifica parcela: não há diferença por parcela a cobrar */
        if (rr.base !== 'parcela') continue
        const pct = Number(rr.percentual) || 0
        const competencia = String(rr.competencia ?? '')
        if (!pct || !competencia) continue
        const pagas = pagasAlcancadas(c, competencia, pct)
        if (!pagas.quantidade) continue
        const key = `reajuste-diferenca:${c.id}:${rr.reajusteId}:${competencia.slice(0, 7)}`
        activeKeys.push(key)
        upserts.push({
          dedupKey: key,
          contractId: c.id,
          tipo: 'REAJUSTE',
          severidade: 'ALERTA',
          titulo: 'Diferença de reajuste não cobrada',
          mensagem: `${label(c)}: o reajuste de ${fmtMesAno(competencia)} alcançou ${pagas.quantidade} parcela(s) já paga(s). Diferença não cobrada: ${aMoney(pagas.diferenca)}.`,
        })
      }

      /* acaoTermino MANUAL não age aqui — entra na notificação de vigência abaixo */

      /* 2) AVISOS */
      const termino = terminoVigente(c)

      // Vigência
      if (params.vigencia.enabled && c.situacao === 'VIGENTE' && !c.prazoIndeterminado && termino) {
        const dl = daysBetween(today, termino)
        const dias = [...params.vigencia.dias].sort((a, b) => a - b)
        const maxT = dias[dias.length - 1] ?? 0
        if (dl >= 0 && dl <= maxT) {
          const sev =
            dl <= (dias[0] ?? 0) ? 'CRITICO' : dl <= (dias[1] ?? dias[0] ?? 0) ? 'ALERTA' : 'INFO'
          const key = `vigencia:${c.id}`
          activeKeys.push(key)
          upserts.push({
            dedupKey: key,
            contractId: c.id,
            tipo: 'VIGENCIA',
            severidade: sev,
            titulo: `Vigência: vence em ${dl} dia(s)`,
            mensagem: `${label(c)} vence em ${fmtBR(termino)} (${dl} dia(s)).`,
          })
        }
      }

      // Reajuste (só contrato vigente; a próxima data é DERIVADA, ancorada no último reajuste aplicado)
      if (params.reajuste.enabled && c.situacao === 'VIGENTE') {
        for (const r of (c.reajustes as any[]) ?? []) {
          if (!r.indice) continue // linha incompleta: não há o que notificar
          const nextDue = proximaDataReajuste(c, r) // uma periodicidade após a última competência aplicada
          if (!nextDue) continue
          const key = `reajuste:${c.id}:${r.id}`
          if (nextDue <= today) {
            /* Fase 2: a data já passou e não há reajuste aplicado para ela → pendente (crítico) */
            activeKeys.push(key)
            upserts.push({
              dedupKey: key,
              contractId: c.id,
              tipo: 'REAJUSTE',
              severidade: 'CRITICO',
              titulo: 'Reajuste pendente de aplicação',
              mensagem: `${label(c)}: reajuste pendente de aplicação desde ${fmtMesAno(nextDue)}.`,
            })
          } else {
            const dl = daysBetween(today, nextDue)
            if (dl >= 0 && dl <= params.reajuste.dias) {
              activeKeys.push(key)
              upserts.push({
                dedupKey: key,
                contractId: c.id,
                tipo: 'REAJUSTE',
                severidade: dl <= 3 ? 'ALERTA' : 'INFO',
                titulo: `Reajuste em ${dl} dia(s)`,
                mensagem: `${label(c)}: reajuste previsto para ${fmtMesAno(nextDue)}.`,
              })
            }
          }
        }
      }

      // Consumo
      if (params.consumo.enabled) {
        const valor = valorVigente(c)
        if (valor > 0) {
          const pct = Math.round((consumo(c) / valor) * 100)
          const limites = [...params.consumo.percentuais].sort((a, b) => a - b)
          const crossed = limites.filter((l) => pct >= l)
          if (crossed.length) {
            const maior = crossed[crossed.length - 1]
            const key = `consumo:${c.id}`
            activeKeys.push(key)
            upserts.push({
              dedupKey: key,
              contractId: c.id,
              tipo: 'CONSUMO',
              severidade: pct >= 100 ? 'CRITICO' : 'ALERTA',
              titulo: `Consumo em ${pct}%`,
              mensagem: `${label(c)}: ${pct}% do valor consumido (limite ${maior}%).`,
            })
          }
        }
      }
    }

    if (dryRun) {
      return {
        renovados,
        encerrados,
        notificacoes: activeKeys.length,
        resolvidas: 0,
        reajustes: reajustesAplicados.length,
        detalhe: reajustesAplicados,
        pendentes: reajustesPendentes,
      }
    }

    /* severidade ATUAL das notificações de contrato — para detectar ESCALADA logo abaixo.
       Busca por tipo (não por lista de dedupKey): uma base grande estouraria o limite de
       parâmetros do SQL Server num `IN` com milhares de chaves. */
    const severidadeAtual = new Map(
      (
        await this.prisma.notification.findMany({
          where: { organizationId, tipo: { in: ['VIGENCIA', 'REAJUSTE', 'CONSUMO'] } },
          select: { dedupKey: true, severidade: true },
        })
      ).map((n) => [n.dedupKey, n.severidade]),
    )

    /* grava/atualiza notificações ativas */
    for (const u of upserts) {
      /* O aviso é UM registro que se atualiza no tempo ("vence em 60" vira "vence em 7").
         Quando ele PIORA, zeramos `emailedAt`: o e-mail volta a sair, porque a pessoa que
         leu o aviso de 60 dias precisa ser avisada de novo quando faltarem 7. Enquanto a
         severidade não muda, o e-mail não se repete — insistir todo dia desliga o canal. */
      const anterior = severidadeAtual.get(u.dedupKey)
      const escalou =
        anterior !== undefined &&
        (SEVERIDADE_RANK[u.severidade] ?? 0) > (SEVERIDADE_RANK[anterior] ?? 0)
      await this.prisma.notification.upsert({
        where: { organizationId_dedupKey: { organizationId, dedupKey: u.dedupKey } },
        create: {
          organizationId,
          contractId: u.contractId,
          tipo: u.tipo,
          severidade: u.severidade,
          titulo: u.titulo,
          mensagem: u.mensagem,
          dedupKey: u.dedupKey,
        },
        update: {
          contractId: u.contractId,
          tipo: u.tipo,
          severidade: u.severidade,
          titulo: u.titulo,
          mensagem: u.mensagem,
          ...(escalou ? { emailedAt: null } : {}),
        },
      })
    }
    /* resolve (remove) as que não valem mais — SÓ as de contrato. A tabela é
       compartilhada com os avisos de workflow, que têm ciclo de vida próprio
       (nascem e morrem com a tarefa); sem este recorte a varredura os apagaria. */
    const resolved = await this.prisma.notification.deleteMany({
      where: {
        organizationId,
        tipo: { in: ['VIGENCIA', 'REAJUSTE', 'CONSUMO'] },
        ...(activeKeys.length ? { dedupKey: { notIn: activeKeys } } : {}),
      },
    })
    /* O motor roda fora de requisição (3h da manhã, boot): sem este aviso, quem estiver com
       o painel aberto só veria a renovação/encerramento/aviso novo ao recarregar a página. */
    await this.realtime.emitir(organizationId, ['contracts', 'notifications'])
    return {
      renovados,
      encerrados,
      notificacoes: activeKeys.length,
      resolvidas: resolved.count,
      reajustes: reajustesAplicados.length,
      detalhe: reajustesAplicados,
      pendentes: reajustesPendentes,
    }
  }

  /** Avança a linha do tempo do contrato até hoje, EM MEMÓRIA. Devolve o que fez; quem chama
   *  decide persistir (ou não, no dry-run).
   *
   *  A cada volta escolhe o evento MAIS ANTIGO ainda pendente:
   *   - reajuste vencido cuja competência cabe na vigência atual → aplica e reprecifica;
   *   - senão, se o término já passou → renova UM período (as parcelas novas já nascem
   *     na parcela vigente, que acabou de ser reajustada).
   *  Assim um contrato de 2019 chega a 2026 com cada período no preço do seu ano, em vez de
   *  todos no preço de hoje.
   *
   *  Idempotência: `proximaDataReajuste` ancora na última competência já aplicada, e
   *  `terminoVigente` na última renovação. Rodar duas vezes no mesmo dia não repete nada.
   *  É a guarda mais importante daqui — um erro nela compõe juros diários sobre o contrato. */
  private avancarContrato(
    c: any,
    params: Params,
    series: Record<string, Record<string, number>>,
    rotulo: Map<string, string>,
    today: string,
  ): Evolucao {
    const ev: Evolucao = {
      reajustes: [],
      pendentes: [],
      renovados: 0,
      encerrados: 0,
      campoLanc: campoRenovacao(c.natureza),
      gerouParcelas: false,
    }
    // encerrado, rescindido ou CANCELADO não avança no tempo: sem reajuste,
    // renovação ou encerramento automático.
    if (c.situacao !== 'VIGENTE') return ev

    const anos = Number(c.renovacaoAnos) || 0,
      meses = Number(c.renovacaoMeses) || 0,
      dias = Number(c.renovacaoDias) || 0
    const podeRenovarSempre =
      !c.prazoIndeterminado &&
      c.acaoTermino === 'RENOVAR' &&
      params.renovacaoAutomatica &&
      !!(anos || meses || dias)

    /* Intercalação (reajuste ↔ renovação) = implementação ÚNICA no core, a mesma que o
       botão "Renovar período" do front usa. Aqui ficam só as decisões desta camada:
       o freio global de reajuste, a política de renovação, a auditoria e o diagnóstico
       de pendências. O core MUTA `c` em memória; persistimos depois. */
    const seq = Date.now()
    const evo = avancarContratoCore(c, {
      serie: (indice: string) => series[indice],
      today,
      reajustePausado: params.reajustePausado,
      campo: ev.campoLanc,
      prazo: { anos, meses, dias },
      permitirRenovar: podeRenovarSempre,
      indiceSnapshot: (indice: string) => rotulo.get(indice) ?? indice,
      user: 'Sistema',
      observacao: 'Aplicado automaticamente pelo motor de datas.',
      dataRegistro: today,
      createdAt: new Date().toISOString(),
      makeReajusteId: (n) => `rr_${seq}_${n}`,
      makeRenovacaoId: (n) => `${seq}_${n}`,
      makeParcelaId: (n, i) => `l_${seq}_${n}_${i + 1}`,
    })
    ev.reajustes = evo.reajustes.map((rr) => this.detalharReajuste(c, rr))
    ev.renovados = evo.renovacoes.length
    ev.gerouParcelas = evo.gerouParcelas

    /* 1b) O QUE FICOU PARA TRÁS. O laço acima parou; para cada linha de reajuste, o estado
       final diz por quê. Um `plano.aplicar` verdadeiro AQUI significa que o core aplicaria
       e alguma coisa desta camada impediu — o interruptor global, ou um laço interrompido.
       NAO_VENCIDO é o estado saudável (a competência ainda está no futuro) e não é pendência. */
    for (const r of (c.reajustes as any[]) ?? []) {
      const plano = planejarReajuste(c, r, series[r.indice], today)
      if (!plano.aplicar && plano.motivo === 'NAO_VENCIDO') continue

      const motivo: MotivoPendente = plano.aplicar
        ? params.reajustePausado
          ? 'PAUSADO'
          : 'INTERROMPIDO'
        : (plano.motivo as MotivoNaoAplicar)

      /* MANUAL para antes de acumular o índice: recalculamos só para exibir o número —
         quem vai aplicar à mão merece ver quanto é, não só que está na hora. */
      const percentual =
        plano.percentual ||
        (plano.competencia
          ? (acumuladoPeriodo(series[r.indice], r.periodicidade, plano.competencia)?.percentual ??
            0)
          : 0)

      ev.pendentes.push({
        contratoId: c.id,
        numero: c.numero,
        reajusteId: r.id,
        indice: rotulo.get(r.indice) ?? r.indice ?? '—',
        competencia: plano.competencia,
        percentual: Math.round(percentual * 100) / 100,
        motivo,
      })
    }

    /* encerramento automático: só depois de esgotados reajuste e renovação */
    if (!c.prazoIndeterminado && c.acaoTermino === 'ENCERRAR') {
      const t = terminoVigente(c)
      if (t && t < today) {
        c.situacao = 'ENCERRADO'
        ev.encerrados++
      }
    }
    return ev
  }

  /** Monta o detalhe de UM reajuste que o core já aplicou. `pagasAlcancadas` é recalculado
   *  do estado final — o conjunto de parcelas PAGAS é invariante na evolução (o reajuste só
   *  toca as a vencer, a renovação só adiciona a vencer), então o número é o mesmo de quando
   *  o reajuste foi aplicado. O percentual (não a parcela nova) mede a diferença: cada parcela
   *  paga teria subido o seu próprio valor × %. */
  private detalharReajuste(c: any, rr: CoreReajusteRealizado): ReajusteAplicado {
    const percentual = Number(rr.percentual) || 0
    const base = (rr.base === 'total' ? 'total' : 'parcela') as 'total' | 'parcela'
    const pagas = pagasAlcancadas(c, String(rr.competencia), percentual)
    return {
      contratoId: c.id,
      numero: c.numero,
      reajusteId: rr.reajusteId,
      indice: rr.indiceSnapshot ?? '',
      competencia: String(rr.competencia),
      percentual,
      base,
      valorAnterior: Number(rr.valorAnterior) || 0,
      valorNovo: Number(rr.valorNovo) || 0,
      parcelaAnterior: Number(rr.parcelaAnterior) || 0,
      parcelaNova: Number(rr.parcelaNova) || 0,
      parcelasReajustadas: Number(rr.parcelasReajustadas) || 0,
      pagasAlcancadas: pagas.quantidade,
      diferencaNaoCobrada: pagas.diferenca,
    }
  }

  /** Grava o estado já evoluído em memória + os logs de auditoria correspondentes. */
  private async persistirEvolucao(c: any, ev: Evolucao) {
    const data: any = {}
    if (ev.reajustes.length) {
      data.reajustesRealizados = c.reajustesRealizados
      data.pagamentos = c.pagamentos
      data.recebimentos = c.recebimentos
    }
    if (ev.renovados) {
      data.renovacoes = c.renovacoes
      if (ev.gerouParcelas) data[ev.campoLanc] = c[ev.campoLanc]
    }
    if (ev.encerrados) data.situacao = 'ENCERRADO'
    /* estado evoluído + trilha na MESMA transação (B-10/L-05): sem rastro, nada muda;
       dinheiro gravado em texto decimal (B-04), como em toda gravação de contrato */
    await this.prisma.$transaction(async (tx) => {
      await tx.contract.update({ where: { id: c.id }, data: dinheiroParaGravar(data) as never })

      if (ev.reajustes.length) {
        await this.audit(
          tx,
          c.id,
          'REAJUSTE',
          ev.reajustes.map((a) => ({
            field: `reajuste.${a.reajusteId}`,
            label: 'Reajuste aplicado automaticamente',
            before: a.base === 'parcela' ? aMoney(a.parcelaAnterior) : aMoney(a.valorAnterior),
            after: `${a.base === 'parcela' ? aMoney(a.parcelaNova) : aMoney(a.valorNovo)} · ${a.indice} ${a.percentual.toFixed(2)}% · ${fmtMesAno(a.competencia)}`,
          })),
        )
      }
      if (ev.renovados) {
        await this.audit(tx, c.id, 'RENOVADO', [
          {
            field: 'renovacao',
            label: 'Renovação automática',
            before: '—',
            after: `vigência estendida até ${fmtBR(terminoVigente(c))}${ev.gerouParcelas ? ' + parcelas do período geradas' : ''}`,
          },
        ])
      }
      if (ev.encerrados) {
        await this.audit(tx, c.id, 'ENCERRADO', [
          { field: 'situacao', label: 'Situação', before: 'Vigente', after: 'Encerrado' },
        ])
      }
    })
  }

  /** Catálogo de índices da org como mapa id → rótulo (p/ o indiceSnapshot do reajuste). */
  private async loadIndiceLabels(organizationId: string): Promise<Map<string, string>> {
    const entries =
      ((await this.settings.get(organizationId, INDICES_KEY)).value as Array<{
        id: string
        label: string
      }> | null) ?? []
    return new Map(entries.map((e) => [e.id, e.label]))
  }

  private async audit(
    db: Pick<PrismaService, 'contractAuditLog'>,
    contractId: string,
    event: string,
    changes: any[],
  ) {
    await db.contractAuditLog.create({
      data: { contractId, user: 'Sistema', event, changes: changes as never },
    })
  }
  private async loadParams(organizationId: string): Promise<Params> {
    try {
      const row = await this.settings.get(organizationId, NOTIF_PARAMS_KEY)
      const v = row.value as Partial<Params> | null
      if (!v) return DEFAULT_PARAMS
      /* `reajuste.automatico` (gate global antigo) é DESCARTADO de propósito. Ele nascia
         `false` em toda instalação, então convertê-lo em `reajustePausado: true` deixaria
         todo mundo com o motor pausado para sempre — herdaríamos um default como se fosse
         uma decisão. Quem manda agora é a linha do contrato. */
      const { enabled, dias } = { ...DEFAULT_PARAMS.reajuste, ...v.reajuste }
      return {
        renovacaoAutomatica: v.renovacaoAutomatica ?? DEFAULT_PARAMS.renovacaoAutomatica,
        indicesAutoImport: v.indicesAutoImport ?? DEFAULT_PARAMS.indicesAutoImport,
        reajustePausado: v.reajustePausado ?? DEFAULT_PARAMS.reajustePausado,
        vigencia: { ...DEFAULT_PARAMS.vigencia, ...v.vigencia },
        reajuste: { enabled, dias },
        consumo: { ...DEFAULT_PARAMS.consumo, ...v.consumo },
      }
    } catch {
      return DEFAULT_PARAMS
    }
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */
