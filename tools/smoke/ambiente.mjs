/* Senha do admin para os smokes. Não há mais padrão: a senha do admin é gerada na
   instalação (E2) e o padrão publicado no repositório (Nxt@2026) deixou de existir.
   Sem SMOKE_PASS o roteiro para antes de qualquer chamada, dizendo o que falta. */
export function senhaDoSmoke() {
  const senha = process.env.SMOKE_PASS
  if (!senha) {
    console.error('Defina SMOKE_PASS com a senha do admin do banco de teste.')
    console.error(
      'Banco novo (senha provisória do seed)? Rode antes: node tools/smoke/preparar-admin.mjs',
    )
    process.exit(2)
  }
  return senha
}
