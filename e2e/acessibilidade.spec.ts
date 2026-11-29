import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

/* T-12: varredura automática (axe) nas telas principais. Reprova violação crítica ou
   séria do WCAG 2 A/AA; as menores ficam anotadas no relatório sem reprovar.

   CONHECIDAS: o que a primeira varredura (29/11/2026) achou e já está na fila — rótulo
   de campo e de select, link sem texto (F-04, etapa 8) e contraste da paleta (decisão
   de identidade visual com o PO). Elas aparecem no relatório, mas não reprovam; um tipo
   NOVO de violação grave reprova. Corrigiu um tipo? Tire-o daqui no mesmo PR. */
const CONHECIDAS = new Set(['color-contrast', 'label', 'select-name', 'link-name'])
const TELAS = [
  '/dashboard',
  '/modules/contratos',
  '/modules/contratos/new',
  '/modules/parceiros',
  '/modules/parceiros/new',
  '/tarefas',
  '/settings/importacao',
]

async function varrer(page: Page, rota: string) {
  await page.goto(rota)
  await page.waitForLoadState('networkidle')
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  const graves = r.violations.filter(
    (v) => (v.impact === 'critical' || v.impact === 'serious') && !CONHECIDAS.has(v.id),
  )
  const resumo = (vs: typeof r.violations) =>
    vs.map((v) => `${v.impact} ${v.id} (${v.nodes.length}): ${v.help}`).join('\n')
  if (r.violations.length)
    test.info().annotations.push({ type: 'axe', description: `${rota}\n${resumo(r.violations)}` })
  expect(graves, `violações graves em ${rota}:\n${resumo(graves)}`).toEqual([])
}

for (const rota of TELAS) {
  test(`acessibilidade de ${rota}`, async ({ page }) => varrer(page, rota))
}

test.describe('sem sessão', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test('acessibilidade de /sign-in', async ({ page }) => varrer(page, '/sign-in'))
})
