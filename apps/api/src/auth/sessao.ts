/* Regras puras da sessão (S-14, S-15, S-16, S-17). Sem banco e sem Nest: quem decide
 * se um token ainda vale é esta função, e o JwtStrategy só busca os dados e aplica. */

/** O que o banco diz sobre o usuário, no formato que a conferência precisa. */
export interface EstadoDaSessao {
  versao: number
  status: string
  papel: string
  organizationId: string
  trocarSenha: boolean
  /** segundo fator ativo (S-08): o admin sem ele só cadastra (SegundoFatorGuard) */
  segundoFatorAtivo: boolean
}

export type MotivoDeRecusa =
  'usuario-inexistente' | 'inativo' | 'versao' | 'papel' | 'organizacao' | 'teto'

/** Claims do access token que a conferência usa. */
export interface ClaimsDaSessao {
  sv?: unknown
  role?: unknown
  org_id?: unknown
  auth_time?: unknown
}

/** Passou do teto absoluto desde o login? Vale por mais que a pessoa use o sistema:
 *  a sessão renovada sem fim seria uma senha que nunca precisa ser digitada de novo. */
export function passouDoTeto(inicio: Date, agora: Date, horas: number): boolean {
  return agora.getTime() - inicio.getTime() > horas * 3_600_000
}

/**
 * Por que este token não vale mais, ou `null` se vale. Token sem `sv` (emitido antes
 * desta regra) é recusado: o navegador renova pelo refresh e segue.
 *
 * Papel e organização também são conferidos, além da versão: a troca de papel já
 * incrementa a versão, mas, se alguém mudar o papel direto no banco, o token antigo
 * não pode continuar valendo com o papel velho.
 */
export function motivoDeRecusa(
  claims: ClaimsDaSessao,
  estado: EstadoDaSessao | null,
  agora: Date,
  tetoEmHoras: number,
): MotivoDeRecusa | null {
  if (!estado) return 'usuario-inexistente'
  if (estado.status !== 'ATIVO') return 'inativo'
  if (claims.sv !== estado.versao) return 'versao'
  if (claims.role !== estado.papel) return 'papel'
  if (claims.org_id !== estado.organizationId) return 'organizacao'
  if (
    typeof claims.auth_time === 'number' &&
    passouDoTeto(new Date(claims.auth_time * 1000), agora, tetoEmHoras)
  ) {
    return 'teto'
  }
  return null
}
