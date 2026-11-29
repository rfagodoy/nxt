import { test, expect } from '@playwright/test'
import { cnpjValido, marca } from './ambiente'

test('cria um parceiro PJ em rascunho e o encontra na lista', async ({ page }) => {
  const nome = `${marca('PARCEIRO')} LTDA`
  await page.goto('/modules/parceiros/new')
  await page.getByRole('button', { name: 'PJ Brasileira' }).click()
  await page.getByPlaceholder('Razão social da empresa').fill(nome)
  await page.getByPlaceholder('00.000.000/0000-00').fill(cnpjValido())
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  // gravou: a tela volta para a lista
  await page.waitForURL((u) => u.pathname === '/modules/parceiros')
  await page.getByPlaceholder('Buscar em todas as colunas...').fill(nome)
  await expect(page.getByRole('row', { name: new RegExp(nome) })).toBeVisible()
})
