import { createHash } from 'node:crypto'
import { textoDinheiro } from '@nxt/contracts-core'

/* Importação auditada e reversível (L-09, E-05; decisão do PO de 29/11/2026: lote + desfazer).
 *
 * Cada importação vira um LOTE: quem, quando, quanto tempo levou, o nome do arquivo, o
 * SHA-256 do arquivo (calculado na tela, que é quem tem os bytes) e o SHA-256 das linhas
 * que de fato chegaram à API, mais as contagens. Cada registro gravado guarda o ANTES e o
 * DEPOIS dos campos que a planilha mexe, na MESMA transação da gravação — então o lote pode
 * ser desfeito mesmo que a importação pare no meio.
 *
 * Desfazer: o que o lote CRIOU é arquivado (nada é apagado — L-04); o que ele ATUALIZOU
 * volta ao "antes". Se algum registro foi alterado DEPOIS da importação, desfazer por cima
 * apagaria o trabalho de alguém: o desfazer é recusado inteiro, dizendo quais, e nada muda.
 */

/** Linhas por transação. Grande o bastante para não pagar o custo fixo de cada ida ao
 *  banco linha a linha; pequeno o bastante para uma transação não segurar travas por
 *  muito tempo nem estourar o tempo máximo. */
export const TAMANHO_DO_PACOTE = 100

export function emPacotes<T>(itens: T[], tamanho = TAMANHO_DO_PACOTE): T[][] {
  const t = Math.max(1, Math.floor(tamanho))
  const out: T[][] = []
  for (let i = 0; i < itens.length; i += t) out.push(itens.slice(i, i + t))
  return out
}

/** Resumo das linhas recebidas (independe da ordem das chaves de cada linha). */
export function sha256DoConteudo(linhas: unknown[]): string {
  const canon = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canon)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v as object)
              .sort()
              .map((k) => [k, canon((v as Record<string, unknown>)[k])]),
          )
        : v
  return createHash('sha256')
    .update(JSON.stringify(canon(linhas)))
    .digest('hex')
}

export const ehSha256 = (s: unknown): s is string =>
  typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)

/** Campos que a planilha grava — os únicos fotografados e os únicos que o desfazer repõe. */
export const CAMPOS_DO_PARCEIRO = [
  'categoria',
  'razaoSocial',
  'documento',
  'nomeFantasia',
  'ie',
  'im',
  'dataAbertura',
  'dataNascimento',
  'status',
  'paisOrigem',
  'contatos',
  'enderecos',
] as const
export const CAMPOS_DO_CONTRATO = [
  'numero',
  'titulo',
  'tipo',
  'natureza',
  'situacao',
  'inicioVigencia',
  'terminoVigencia',
  'prazoIndeterminado',
  'valorTotal',
  'moeda',
  'dataAssinatura',
  'objeto',
  'observacoes',
  'partes',
] as const

/** Fotografia dos campos do lote (dinheiro em texto decimal; ausente vira null). */
export function fotografia(
  registro: Record<string, unknown>,
  campos: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const c of campos) {
    const v = registro[c]
    out[c] = c === 'valorTotal' && v != null ? textoDinheiro(v) : v === undefined ? null : v
  }
  return out
}

const texto = (v: unknown) =>
  v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v)

/** Antes/depois para a trilha do registro (só o que mudou). */
export function mudancasDaImportacao(
  antes: Record<string, unknown> | null,
  depois: Record<string, unknown>,
  rotulos: Record<string, string> = {},
) {
  const out: Array<{ field: string; label: string; before: string; after: string }> = []
  for (const campo of Object.keys(depois)) {
    const b = texto(antes?.[campo])
    const a = texto(depois[campo])
    if (b !== a) out.push({ field: campo, label: rotulos[campo] ?? campo, before: b, after: a })
  }
  return out
}

export interface RegistroDoLote {
  linha: number
  entidadeTipo: 'CONTRATO' | 'PARCEIRO'
  entidadeId: string
  acao: 'CRIAR' | 'ATUALIZAR'
  antes: Record<string, unknown> | null
  depois: Record<string, unknown>
  versaoDepois: Date
}

export interface EstadoAtual {
  updatedAt: Date
  arquivadoEm: Date | null
}

/** Separa o que pode ser desfeito do que mudou depois do lote (ou sumiu). */
export function planoDoDesfazer(registros: RegistroDoLote[], atuais: Map<string, EstadoAtual>) {
  const desfazer: RegistroDoLote[] = []
  const bloqueados: RegistroDoLote[] = []
  for (const r of registros) {
    const atual = atuais.get(r.entidadeId)
    if (!atual || atual.updatedAt.getTime() !== new Date(r.versaoDepois).getTime())
      bloqueados.push(r)
    else desfazer.push(r)
  }
  /* desfaz do último para o primeiro: o estado volta na ordem inversa em que foi feito */
  desfazer.sort((a, b) => b.linha - a.linha)
  return { desfazer, bloqueados }
}

export function fraseDosBloqueados(bloqueados: RegistroDoLote[]): string {
  const mostra = bloqueados
    .slice(0, 10)
    .map((r) => `linha ${r.linha}`)
    .join(', ')
  const resto = bloqueados.length > 10 ? ` e mais ${bloqueados.length - 10}` : ''
  return (
    `Esta importação não pode ser desfeita: ${bloqueados.length} registro(s) foram alterados depois dela (${mostra}${resto}). ` +
    'Desfazer por cima apagaria essas alterações. Nada foi mudado.'
  )
}
