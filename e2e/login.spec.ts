import { test, expect } from '@playwright/test'
import { USUARIO, senha } from './ambiente'

/* Sem a sessão guardada: é a própria tela de entrada que está em teste. */
test.use({ storageState: { cookies: [], origins: [] } })

test('senha errada não entra e mostra o motivo', async ({ page }) => {
  await page.goto('/sign-in')
  await page.getByLabel('E-mail').fill(USUARIO)
  await page.getByLabel('Senha').fill(`${senha()}-errada`)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page).toHaveURL(/\/sign-in/)
  await expect(
    page
      .getByRole('alert')
      .or(page.getByText(/inválid|incorret|não confere/i))
      .first(),
  ).toBeVisible()
})

test('senha certa entra no painel', async ({ page }) => {
  await page.goto('/sign-in')
  await page.getByLabel('E-mail').fill(USUARIO)
  await page.getByLabel('Senha').fill(senha())
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'))
  await expect(page.getByRole('button', { name: /Menu do usuário/ })).toBeVisible()
})

test('página interna sem sessão volta para o login', async ({ page }) => {
  await page.goto('/modules/contratos')
  await expect(page).toHaveURL(/\/sign-in/)
})
