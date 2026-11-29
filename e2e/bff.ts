import { expect, type Page } from '@playwright/test'
import { URL_BASE } from './ambiente'

/* Chamada ao BFF com a sessão do navegador (cookies httpOnly), para preparar dados que
   não são o assunto do spec. O BFF exige Origin igual ao Host nas mutações (CSRF). */
export async function bff<T = unknown>(
  page: Page,
  metodo: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  caminho: string,
  corpo?: unknown,
): Promise<T> {
  const origem = new URL(URL_BASE).origin
  const r = await page.request.fetch(`${origem}/bff/api${caminho}`, {
    method: metodo,
    headers: { origin: origem, 'content-type': 'application/json' },
    data: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  const texto = await r.text()
  expect(r.ok(), `${metodo} ${caminho} → ${r.status()} ${texto.slice(0, 300)}`).toBeTruthy()
  return (texto ? JSON.parse(texto) : null) as T
}
