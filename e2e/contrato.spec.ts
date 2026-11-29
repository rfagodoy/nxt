import { test, expect } from '@playwright/test'
import { marca } from './ambiente'

test('cria um contrato em rascunho e o encontra na lista', async ({ page }) => {
  const numero = marca('CTR')
  await page.goto('/modules/contratos/new')
  await page.getByPlaceholder('Número do contrato assinado').fill(numero)
  await page.getByPlaceholder('Título resumido do contrato').fill(`Contrato ${numero}`)
  await page
    .locator('select')
    .filter({ has: page.locator('option', { hasText: 'Prestação de Serviços' }) })
    .selectOption({ label: 'Prestação de Serviços' })
  await page.getByRole('button', { name: 'Salvar rascunho' }).click()
  // gravou: a tela volta para a lista
  await page.waitForURL((u) => u.pathname === '/modules/contratos')
  await page.getByPlaceholder('Buscar em todas as colunas...').fill(numero)
  await expect(page.getByRole('row', { name: new RegExp(numero) })).toBeVisible()
})
