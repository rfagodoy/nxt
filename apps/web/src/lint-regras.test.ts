/* As regras de arquitetura do web vivem no ESLint (A-09, Q-06, Q-07, A-10). Este teste
   roda o ESLint de verdade, com a config do pacote, sobre trechos de código — se alguém
   afrouxar a config, o teste diz qual regra deixou de valer. */
import { describe, expect, it } from 'vitest'
import { ESLint, type Linter } from 'eslint'
import path from 'node:path'

const raiz = path.resolve(__dirname, '..')
const eslint = new ESLint({ cwd: raiz, overrideConfigFile: path.join(raiz, 'eslint.config.mjs') })

async function mensagens(
  codigo: string,
  arquivo = 'src/app/exemplo.tsx',
): Promise<Linter.LintMessage[]> {
  const [r] = await eslint.lintText(codigo, { filePath: path.join(raiz, arquivo) })
  return r.messages
}
const regra = (ms: Linter.LintMessage[], id: string) => ms.filter((m) => m.ruleId === id)

describe('regras de lint do web', { timeout: 60_000 }, () => {
  it('proíbe importar o banco no web (A-09)', async () => {
    for (const mod of ['@nxt/database', '@prisma/client', 'prisma']) {
      const ms = await mensagens(`import { x } from '${mod}'\nexport const y = x\n`)
      expect(
        regra(ms, 'no-restricted-imports').map((m) => m.severity),
        mod,
      ).toEqual([2])
    }
  })

  it('proíbe fetch direto no BFF fora de lib/http.ts (Q-06)', async () => {
    const literal = await mensagens(`export const f = () => fetch('/bff/api/contracts')\n`)
    const modelo = await mensagens(
      'export const f = (id: string) => fetch(`/bff/api/contracts/${id}`)\n',
    )
    expect(regra(literal, 'no-restricted-syntax').map((m) => m.severity)).toEqual([2])
    expect(regra(modelo, 'no-restricted-syntax').map((m) => m.severity)).toEqual([2])

    const noHttp = await mensagens(
      'export const f = (p: string) => fetch(`/bff${p}`)\n',
      'src/lib/http.ts',
    )
    expect(regra(noHttp, 'no-restricted-syntax')).toEqual([])
  })

  it('catch vazio é erro; com comentário do motivo, passa', async () => {
    const vazio = await mensagens('export function f(a: () => void) { try { a() } catch {} }\n')
    const comMotivo = await mensagens(
      'export function f(a: () => void) { try { a() } catch { /* sem localStorage */ } }\n',
    )
    expect(regra(vazio, 'no-empty').map((m) => m.severity)).toEqual([2])
    expect(regra(comMotivo, 'no-empty')).toEqual([])
  })

  it('variável não usada é erro (Q-07)', async () => {
    const ms = await mensagens('export function f() { const sobra = 1; return 2 }\n')
    expect(regra(ms, '@typescript-eslint/no-unused-vars').map((m) => m.severity)).toEqual([2])
  })

  it('arquivo acima de 800 linhas é aviso, não erro (A-10)', async () => {
    const grande =
      Array.from({ length: 801 }, (_, i) => `export const v${i} = ${i}`).join('\n') + '\n'
    const ms = await mensagens(grande, 'src/lib/grande.ts')
    expect(regra(ms, 'max-lines').map((m) => m.severity)).toEqual([1])
  })
})
