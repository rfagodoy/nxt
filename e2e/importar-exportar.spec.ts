import { test, expect } from '@playwright/test'
import ExcelJS from 'exceljs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cnpjValido, marca } from './ambiente'

test('importa um parceiro pela planilha modelo, conferindo antes de gravar', async ({ page }) => {
  const nome = `${marca('IMP')} LTDA`
  await page.goto('/settings/importacao')
  await page.getByRole('button', { name: /^Parceiros/ }).click()
  await page.getByRole('button', { name: /^Não mexer/ }).click()

  // o próprio modelo que a tela oferece, com a linha de exemplo trocada pela nossa
  const baixando = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Baixar modelo de planilha' }).click()
  const modelo = await (await baixando).path()
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(modelo)
  const folha = wb.worksheets[0]
  const cabecalho = folha.getRow(3).values as unknown[]
  const col = (re: RegExp) => cabecalho.findIndex((v) => typeof v === 'string' && re.test(v))
  const linha = folha.getRow(4)
  for (let c = 1; c < cabecalho.length; c++) linha.getCell(c).value = ''
  linha.getCell(col(/^Tipo/)).value = 'PJ_BR'
  linha.getCell(col(/^Razão social/)).value = nome
  linha.getCell(col(/^CNPJ/)).value = cnpjValido()
  linha.getCell(col(/^Situação/)).value = 'ATIVO'
  /* parceiro ATIVO precisa do endereço que a tela exige para ativar (PO, 29/11/2026) */
  linha.getCell(col(/^CEP/)).value = '01310-100'
  linha.getCell(col(/^Logradouro/)).value = 'Av. Paulista'
  linha.getCell(col(/^Número/)).value = '1000'
  linha.getCell(col(/^Bairro/)).value = 'Bela Vista'
  linha.getCell(col(/^Cidade/)).value = 'São Paulo'
  linha.getCell(col(/^UF/)).value = 'SP'
  for (let r = folha.rowCount; r > 4; r--) folha.spliceRows(r, 1)
  const arquivo = join(mkdtempSync(join(tmpdir(), 'e2e-')), 'parceiros.xlsx')
  await wb.xlsx.writeFile(arquivo)

  await page.locator('input[type=file]').setInputFiles(arquivo)
  await page.getByRole('button', { name: 'Conferir' }).click()
  await expect(page.getByText(nome)).toBeVisible()
  await page.getByRole('button', { name: /^Importar/ }).click()
  await expect(page.getByText(/criad/i).first()).toBeVisible({ timeout: 20_000 })

  await page.goto('/modules/parceiros')
  await page.getByPlaceholder('Buscar em todas as colunas...').fill(nome)
  await expect(page.getByRole('row', { name: new RegExp(nome) })).toBeVisible()
})

test('exporta a lista de contratos em planilha', async ({ page }) => {
  await page.goto('/modules/contratos')
  await expect(page.getByRole('button', { name: 'Exportar' })).toBeEnabled()
  const baixando = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar' }).click()
  const arquivo = await baixando
  expect(arquivo.suggestedFilename()).toMatch(/\.xlsx$/)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(await arquivo.path())
  expect(wb.worksheets[0].rowCount).toBeGreaterThan(1)
})
