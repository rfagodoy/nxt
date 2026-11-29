/**
 * Dados pessoais na tela (LGPD, P-03). A regra mora no SERVIDOR (apps/api/src/lgpd):
 * quem não tem a permissão recebe "(oculto)" no lugar do valor. Aqui só se reconhece o
 * marcador — para não validar nem formatar um "(oculto)" como se fosse um CPF — e se
 * mostra a chave na tela de Usuários.
 */

/** O mesmo marcador de apps/api/src/lgpd/dados-pessoais.ts. */
export const OCULTO = '(oculto)'

export function estaOculto(v: unknown): boolean {
  return typeof v === 'string' && v.trim() === OCULTO
}

export type SituacaoDaPermissao = 'sempre' | 'sim' | 'nao'

/** O admin vê sempre (decisão do PO); o usuário comum só com a marca. */
export function situacaoDaPermissao(u: {
  role: string
  podeVerDadosPessoais?: boolean
}): SituacaoDaPermissao {
  if (u.role === 'admin') return 'sempre'
  return u.podeVerDadosPessoais ? 'sim' : 'nao'
}

export const ROTULO_DA_PERMISSAO: Record<SituacaoDaPermissao, string> = {
  sempre: 'Sempre (administrador)',
  sim: 'Pode ver',
  nao: 'Não vê',
}
