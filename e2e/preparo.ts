import { chromium, type FullConfig } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { URL_BASE, USUARIO, senha } from './ambiente'

/* Entra uma vez e guarda a sessão (cookies httpOnly do BFF): os specs começam logados.
   O spec de login testa a tela de entrada por conta própria, sem a sessão. */
export default async function preparo(_config: FullConfig) {
  const destino = join(__dirname, '.sessao', 'admin.json')
  mkdirSync(dirname(destino), { recursive: true })
  const navegador = await chromium.launch()
  const pagina = await navegador.newPage({ baseURL: URL_BASE })
  await pagina.goto('/sign-in')
  await pagina.getByLabel('E-mail').fill(USUARIO)
  await pagina.getByLabel('Senha').fill(senha())
  await pagina.getByRole('button', { name: 'Entrar' }).click()
  await pagina.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
  await pagina.context().storageState({ path: destino })
  await navegador.close()
}
