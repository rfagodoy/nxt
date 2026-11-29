import { test, expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { URL_BASE, marca } from './ambiente'
import { bff } from './bff'
// O mesmo TOTP da API (RFC 6238): o teste faz o papel do aplicativo autenticador.
import {
  base32Decodificar,
  codigoTotp,
  passoDoInstante,
} from '../apps/api/src/auth/segundo-fator/totp'

/* Segundo fator (S-08) pela tela: uma pessoa ativa o aplicativo na "Segurança da conta"
   e passa a entrar em dois passos. O cookie de sessão só aparece depois do código. */

const codigo = (segredo: string, deslocamentoEmPassos = 0) =>
  codigoTotp(base32Decodificar(segredo), passoDoInstante(new Date()) + deslocamentoEmPassos)

async function entrarComSenha(page: Page, email: string, senha: string) {
  await page.goto('/sign-in')
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Senha').fill(senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
}

test('ativa o segundo fator e entra em dois passos', async ({ page, browser }) => {
  // Pessoa nova, criada pelo admin (sessão do preparo); a senha provisória é trocada pelo BFF.
  const email = `${marca('MFA').toLowerCase()}@nxt-e2e.com.br`
  const provisoria = `Prov-${randomBytes(8).toString('hex')}-1`
  const senha = `Senha-${randomBytes(8).toString('hex')}-2`
  const criado = await bff<{ id: string }>(page, 'POST', '/users', {
    name: 'Pessoa do E2E',
    email,
    password: provisoria,
    role: 'user',
  })

  const contexto = await browser.newContext({
    baseURL: URL_BASE,
    storageState: { cookies: [], origins: [] },
  })
  const pessoa = await contexto.newPage()
  try {
    const origem = new URL(URL_BASE).origin
    const login = await pessoa.request.post(`${origem}/api/auth/login`, {
      headers: { origin: origem, 'content-type': 'application/json' },
      data: JSON.stringify({ email, password: provisoria }),
    })
    expect(login.ok()).toBeTruthy()
    await bff(pessoa, 'POST', '/auth/change-password', {
      currentPassword: provisoria,
      newPassword: senha,
    })
    await contexto.clearCookies()

    // 1) entra só com a senha e ativa na "Segurança da conta"
    await entrarComSenha(pessoa, email, senha)
    await pessoa.waitForURL((u) => !u.pathname.startsWith('/sign-in'))
    await pessoa.getByRole('button', { name: /Menu do usuário/ }).click()
    await pessoa.getByRole('menuitem', { name: 'Segurança da conta' }).click()
    await pessoa.getByRole('button', { name: 'Ativar o segundo fator' }).click()
    await pessoa.getByRole('button', { name: 'Mostrar o QR Code' }).click()
    await expect(pessoa.getByRole('img', { name: /QR Code/ })).toBeVisible()
    const segredo = (await pessoa.getByLabel('Chave para digitar').innerText()).replace(/\s/g, '')
    expect(segredo).toMatch(/^[A-Z2-7]{32}$/)
    await pessoa.getByLabel('Código que o aplicativo mostra').fill(codigo(segredo))
    await pessoa.getByRole('button', { name: 'Ativar', exact: true }).click()
    await expect(pessoa.getByText('Segundo fator ativado.')).toBeVisible()
    await expect(pessoa.getByRole('dialog').getByRole('listitem')).toHaveCount(10)
    await pessoa.getByLabel('Guardei os códigos de recuperação').check()
    await pessoa.getByRole('button', { name: 'Entrar de novo' }).click()
    await pessoa.waitForURL(/\/sign-in/)

    // 2) senha certa → pede o código, ainda sem cookie de sessão
    await entrarComSenha(pessoa, email, senha)
    const campo = pessoa.getByLabel('Código do aplicativo')
    await expect(campo).toBeVisible()
    const nomes = (await contexto.cookies()).map((c) => c.name)
    expect(nomes).not.toContain('nxt_session')
    expect(nomes).not.toContain('nxt_refresh')

    // 3) código errado é recusado com aviso
    await campo.fill('000000')
    await pessoa.getByRole('button', { name: 'Confirmar' }).click()
    await expect(pessoa.getByRole('alert').filter({ hasText: 'Código inválido' })).toBeVisible()

    // 4) código certo entra. O da ativação já foi usado: vale o do passo seguinte.
    await campo.fill(codigo(segredo, 1))
    await pessoa.getByRole('button', { name: 'Confirmar' }).click()
    await pessoa.waitForURL((u) => !u.pathname.startsWith('/sign-in'))
    await expect(pessoa.getByRole('button', { name: /Menu do usuário/ })).toBeVisible()
    expect((await contexto.cookies()).map((c) => c.name)).toContain('nxt_session')
  } finally {
    await contexto.close()
    // a pessoa de prova fica inativa (o sistema não apaga usuários)
    await bff(page, 'PATCH', `/users/${criado.id}`, { status: 'INATIVO' })
  }
})
