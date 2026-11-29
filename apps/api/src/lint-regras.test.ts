/* Regras de lint da API (Q-07, A-10, Q-03). Roda o ESLint de verdade com a config do
   pacote: afrouxar a config faz este teste dizer qual regra deixou de valer. */
import { describe, expect, it } from 'vitest'
import { ESLint, type Linter } from 'eslint'
import path from 'node:path'

const raiz = path.resolve(__dirname, '..')
const eslint = new ESLint({ cwd: raiz, overrideConfigFile: path.join(raiz, 'eslint.config.mjs') })

async function mensagens(
  codigo: string,
  arquivo = 'src/exemplo.ts',
): Promise<Linter.LintMessage[]> {
  const [r] = await eslint.lintText(codigo, { filePath: path.join(raiz, arquivo) })
  return r.messages
}
const severidades = (ms: Linter.LintMessage[], id: string) =>
  ms.filter((m) => m.ruleId === id).map((m) => m.severity)

describe('regras de lint da API', { timeout: 60_000 }, () => {
  it('variável não usada é erro (Q-07)', async () => {
    expect(
      severidades(
        await mensagens('export function f() { const sobra = 1; return 2 }\n'),
        '@typescript-eslint/no-unused-vars',
      ),
    ).toEqual([2])
  })

  it('catch vazio é erro; com comentário do motivo, passa', async () => {
    expect(
      severidades(
        await mensagens('export function f(a: () => void) { try { a() } catch {} }\n'),
        'no-empty',
      ),
    ).toEqual([2])
    expect(
      severidades(
        await mensagens(
          'export function f(a: () => void) { try { a() } catch { /* motivo */ } }\n',
        ),
        'no-empty',
      ),
    ).toEqual([])
  })

  it('arquivo acima de 800 linhas é aviso (A-10)', async () => {
    const grande =
      Array.from({ length: 801 }, (_, i) => `export const v${i} = ${i}`).join('\n') + '\n'
    expect(severidades(await mensagens(grande), 'max-lines')).toEqual([1])
  })
})
