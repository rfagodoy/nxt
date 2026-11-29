/* Quem é obrigado a ter segundo fator (S-08, decisão do PO de 29/11/2026): o
 * administrador, sempre; os demais escolhem. `AUTH_MFA_ADMIN_OBRIGATORIO=false` desliga a
 * obrigação só fora de produção (a subida recusa em produção — config/ambiente.ts); é o
 * que deixa os roteiros de teste e o E2E entrarem com o admin sem aplicativo. */

type Ambiente = Record<string, string | undefined>

/** Lido a cada chamada (e não na carga do módulo), para o teste poder trocar o valor. */
export function segundoFatorObrigatorioParaAdmin(env: Ambiente = process.env): boolean {
  return (env.AUTH_MFA_ADMIN_OBRIGATORIO ?? '').trim().toLowerCase() !== 'false'
}

/** A pessoa precisa cadastrar o segundo fator antes de usar o sistema? */
export function segundoFatorPendente(
  papel: string,
  ativo: boolean,
  obrigatorio: boolean = segundoFatorObrigatorioParaAdmin(),
): boolean {
  return obrigatorio && papel === 'admin' && !ativo
}
