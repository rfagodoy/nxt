/**
 * Retenção de dados pessoais (LGPD, P-02) — regras puras.
 *
 * Os prazos são do encarregado de dados (docs/lgpd/decisoes.md), por isso nascem em
 * branco: prazo nulo = desligado. Sem nenhum prazo, a rotina não faz nada e registra isso.
 * Como funciona e o procedimento do DBA: docs/lgpd/retencao.md.
 */
import { ehPessoaFisica } from './dados-pessoais'

export interface PrazosRetencao {
  /** anonimizar parceiro inativo sem alteração há X dias */
  parceiroInativoDias: number | null
  /** trilhas com mais de Y dias: a rotina conta; a eliminação é do DBA (a trilha é imutável) */
  trilhaDias: number | null
  /** anexos de contrato encerrado há Z dias: a rotina conta; a eliminação é do DBA */
  anexosDias: number | null
}

export const SEM_PRAZOS: PrazosRetencao = {
  parceiroInativoDias: null,
  trilhaDias: null,
  anexosDias: null,
}

/** Teto de 100 anos: além disso é erro de digitação, não decisão. */
const MAXIMO_DIAS = 36500

const ROTULO: Record<keyof PrazosRetencao, string> = {
  parceiroInativoDias: 'parceiro inativo',
  trilhaDias: 'trilha de alterações',
  anexosDias: 'anexos de contrato encerrado',
}

/** Mensagem do primeiro prazo inválido, ou null. */
export function validarPrazos(p: PrazosRetencao): string | null {
  for (const k of Object.keys(ROTULO) as Array<keyof PrazosRetencao>) {
    const v = p[k]
    if (v === null || v === undefined) continue
    if (!Number.isInteger(v) || v < 1 || v > MAXIMO_DIAS)
      return `O prazo de ${ROTULO[k]} deve ser um número inteiro de dias, entre 1 e ${MAXIMO_DIAS}, ou ficar em branco.`
  }
  return null
}

export interface PlanoDeRetencao {
  configurado: boolean
  /** limites: o que for mais antigo que a data entra no prazo; null = desligado */
  parceiros: Date | null
  trilha: Date | null
  anexos: Date | null
}

const DIA_MS = 24 * 60 * 60_000
const limite = (dias: number | null, agora: Date) =>
  dias ? new Date(agora.getTime() - dias * DIA_MS) : null

export function planoDeRetencao(p: PrazosRetencao, agora: Date): PlanoDeRetencao {
  const plano = {
    parceiros: limite(p.parceiroInativoDias, agora),
    trilha: limite(p.trilhaDias, agora),
    anexos: limite(p.anexosDias, agora),
  }
  return { configurado: !!(plano.parceiros || plano.trilha || plano.anexos), ...plano }
}

/**
 * O que gravar no parceiro para eliminar os dados pessoais. PF: some a identificação
 * (nome vira "Titular anonimizado" + final do id, para o contrato antigo continuar
 * apontando para algo). PJ: CNPJ e razão social ficam (não são dado pessoal); somem
 * as pessoas e o resto que a máscara trata como pessoal.
 */
export function dadosAnonimizados(
  p: { id: string; categoria: string },
  agora: Date,
): Record<string, unknown> {
  const comum = {
    rg: null,
    orgaoExpedidor: null,
    dataNascimento: null,
    contatos: [],
    enderecos: [],
    bancos: [],
    socios: [],
    anonimizadoEm: agora,
  }
  if (!ehPessoaFisica(p.categoria)) return comum
  return {
    ...comum,
    razaoSocial: `Titular anonimizado ${p.id.slice(-6)}`,
    nomeFantasia: null,
    documento: null,
  }
}
