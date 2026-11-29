/* Deixa o admin de um banco de TESTE pronto para os smokes e o E2E.
 *
 * Desde a E2, o seed cria o admin com senha provisória e troca obrigatória: até a
 * troca, a API responde 403 TROCA_DE_SENHA_OBRIGATORIA. Este preparo faz a troca uma
 * vez (POST /api/auth/change-password) da senha do seed (SENHA_INICIAL) para a dos
 * roteiros (SMOKE_PASS), e confere que a sessão nova lê dados. Se o admin já entra com
 * SMOKE_PASS, não faz nada — rodar duas vezes é seguro.
 *
 *   SMOKE_API=http://localhost:3001 ADMIN_EMAIL=admin@nxt.local \
 *   SENHA_INICIAL=<ADMIN_PASSWORD do seed> SMOKE_PASS=<senha dos roteiros> \
 *   node tools/smoke/preparar-admin.mjs
 */
const API = `${process.env.SMOKE_API ?? 'http://localhost:3001'}/api`
const EMAIL = process.env.ADMIN_EMAIL ?? 'admin@nxt.local'
const INICIAL = process.env.SENHA_INICIAL
const FINAL = process.env.SMOKE_PASS

if (!FINAL) {
  console.error('Defina SMOKE_PASS (a senha que os roteiros vão usar) e SENHA_INICIAL (a do seed).')
  process.exit(2)
}

async function entrar(senha) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: senha }),
  })
  if (!r.ok) return null
  return (await r.json()).accessToken
}

/* entrou E consegue ler: com troca pendente o login passa, mas a leitura dá 403 */
async function liberado(token) {
  const r = await fetch(`${API}/contracts?take=1`, {
    headers: { authorization: `Bearer ${token}` },
  })
  return r.ok
}

async function main() {
  const jaPronto = await entrar(FINAL)
  if (jaPronto && (await liberado(jaPronto))) {
    console.log(`Admin ${EMAIL} já entra com SMOKE_PASS — nada a fazer.`)
    return
  }
  if (!INICIAL)
    throw new Error('O admin não entra com SMOKE_PASS; defina SENHA_INICIAL para fazer a troca.')
  const provisorio = jaPronto ?? (await entrar(INICIAL))
  if (!provisorio) throw new Error(`login de ${EMAIL} recusado com SENHA_INICIAL e com SMOKE_PASS.`)
  const atual = jaPronto ? FINAL : INICIAL

  if (atual !== FINAL) {
    const r = await fetch(`${API}/auth/change-password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${provisorio}` },
      body: JSON.stringify({ currentPassword: atual, newPassword: FINAL }),
    })
    if (!r.ok) throw new Error(`troca de senha recusada: ${r.status} ${await r.text()}`)
  }
  const token = await entrar(FINAL)
  if (!token || !(await liberado(token)))
    throw new Error('depois da troca, o admin ainda não lê dados com SMOKE_PASS.')
  console.log(`Admin ${EMAIL} pronto: senha trocada e leitura liberada.`)
}

main().catch((e) => {
  console.error(`Preparo do admin falhou: ${e.message}`)
  process.exit(1)
})
