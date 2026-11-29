/* Trilha de usuários (L-08): o que mudou numa alteração feita pelo admin. Função pura,
 * sem banco: o service grava o resultado na mesma transação da alteração. Senha nunca
 * entra aqui — a redefinição vira o evento SENHA_REDEFINIDA, sem valor. */

export type CampoDoUsuario = 'name' | 'role' | 'status'
export interface MudancaDoUsuario {
  campo: CampoDoUsuario
  antes: string
  depois: string
}
export type EventoDoUsuario =
  | 'CRIADO'
  | 'PAPEL_ALTERADO'
  | 'STATUS_ALTERADO'
  | 'ALTERADO'
  | 'SENHA_REDEFINIDA'
  // S-08: o admin apagou o segundo fator da pessoa (perdeu o celular). Sem segredo nem código.
  | 'SEGUNDO_FATOR_REDEFINIDO'

interface DadosDoUsuario {
  name: string
  role: string
  status: string
}

/** Só os campos que o pedido traz E que mudaram de fato. */
export function mudancasDoUsuario(
  antes: DadosDoUsuario,
  pedido: Partial<DadosDoUsuario>,
): MudancaDoUsuario[] {
  const mudancas: MudancaDoUsuario[] = []
  for (const campo of ['name', 'role', 'status'] as const) {
    const novo = campo === 'name' ? pedido.name?.trim() : pedido[campo]
    if (novo === undefined || novo === antes[campo]) continue
    mudancas.push({ campo, antes: antes[campo], depois: novo })
  }
  return mudancas
}

/** Papel pesa mais que status, que pesa mais que nome: é o que a investigação procura. */
export function eventoDaMudanca(mudancas: MudancaDoUsuario[]): EventoDoUsuario {
  if (mudancas.some((m) => m.campo === 'role')) return 'PAPEL_ALTERADO'
  if (mudancas.some((m) => m.campo === 'status')) return 'STATUS_ALTERADO'
  return 'ALTERADO'
}

/** Mudança de papel ou de status derruba as sessões abertas do usuário na hora (S-16). */
export function derrubaSessoes(mudancas: MudancaDoUsuario[]): boolean {
  return mudancas.some((m) => m.campo === 'role' || m.campo === 'status')
}
