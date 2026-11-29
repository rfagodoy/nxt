/* Tela "Privacidade (LGPD)": leitura dos prazos digitados e rótulos do registro. A regra
   que vale é a do servidor (apps/api/src/lgpd/retencao.ts); aqui só se evita mandar lixo. */

const MAXIMO_DIAS = 36500

/** Texto do campo → dias, `null` (vazio = desligado) ou 'invalido'. */
export function prazoDoCampo(texto: string): number | null | 'invalido' {
  const t = texto.trim()
  if (!t) return null
  if (!/^\d+$/.test(t)) return 'invalido'
  const n = Number(t)
  return n >= 1 && n <= MAXIMO_DIAS ? n : 'invalido'
}

const ROTULOS: Record<string, string> = {
  PERMISSAO_CONCEDIDA: 'Permissão de dados pessoais concedida',
  PERMISSAO_RETIRADA: 'Permissão de dados pessoais retirada',
  TITULAR_EXPORTACAO: 'Titular: dados exportados',
  TITULAR_CORRECAO: 'Titular: pedido de correção',
  TITULAR_ELIMINACAO: 'Titular: dados eliminados',
  RETENCAO_EXECUCAO: 'Rodada da retenção',
  RETENCAO_CONFIGURADA: 'Prazos de retenção alterados',
}

export function rotuloDoRegistro(tipo: string): string {
  return ROTULOS[tipo] ?? tipo
}
