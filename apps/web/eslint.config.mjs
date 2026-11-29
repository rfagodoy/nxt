import { FlatCompat } from '@eslint/eslintrc'
import tsPlugin from '@typescript-eslint/eslint-plugin'

const compat = new FlatCompat({ baseDirectory: import.meta.dirname })

const SEM_BANCO = 'O web não acessa o banco: chame a API pelo BFF (apiFetch).'
const USE_APIFETCH = 'Use apiFetch (lib/http.ts) em vez de fetch direto no BFF.'

/**
 * ESLint 9 (flat config). Filosofia: ERROS bloqueiam, WARNINGS informam.
 * O type-check já cobre tipos, então aqui focamos no que ele não pega
 * (regras de hooks, código morto, arquitetura) sem afogar o código existente.
 * O `@typescript-eslint` é registrado aqui porque o next/core-web-vitals não o inclui.
 * As regras de arquitetura têm teste em `src/lint-regras.test.ts`.
 */
const config = [
  { ignores: ['.next/**', 'node_modules/**', 'next-env.d.ts', 'public/**'] },
  // diretivas eslint-disable "no-explicit-any" ficaram redundantes (a regra está off) — não reportar
  { linterOptions: { reportUnusedDisableDirectives: 'off' } },
  ...compat.extends('next/core-web-vitals'),
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { '@typescript-eslint': tsPlugin },
    rules: {
      // Q-07: sobra de código esconde bug (valor calculado e esquecido).
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      '@typescript-eslint/no-explicit-any': 'off',
      'react/no-unescaped-entities': 'off',
      'react-hooks/exhaustive-deps': 'warn',
      // react-hooks/rules-of-hooks continua ERRO (pega bug de verdade)

      // Q-03: catch vazio engole a falha em silêncio. Quando ignorar é o certo
      // (localStorage indisponível), um comentário com o motivo basta.
      'no-empty': ['error', { allowEmptyCatch: false }],

      // A-10: arquivo acima de 800 linhas vira aviso; a quebra é gradual.
      'max-lines': ['warn', { max: 800, skipBlankLines: true, skipComments: true }],

      // A-09: o web nunca fala com o banco. Tudo passa pela API, via BFF.
      'no-restricted-imports': ['error', {
        paths: [
          { name: '@nxt/database', message: SEM_BANCO },
          { name: 'prisma', message: SEM_BANCO },
        ],
        patterns: [{ group: ['@prisma/*', '.prisma/*'], message: SEM_BANCO }],
      }],

      // Q-06: o BFF tem uma porta de entrada só (apiFetch em lib/http.ts), que trata o
      // 401 e o redirecionamento ao login. fetch('/bff…') espalhado pula esse tratamento.
      'no-restricted-syntax': ['error',
        { selector: "CallExpression[callee.name='fetch'] > Literal.arguments:first-child[value=/^\\/bff/]", message: USE_APIFETCH },
        { selector: "CallExpression[callee.name='fetch'] > TemplateLiteral.arguments:first-child > TemplateElement:first-child[value.raw=/^\\/bff/]", message: USE_APIFETCH },
      ],
    },
  },
  {
    // o único lugar que chama o BFF com fetch
    files: ['src/lib/http.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    // TEMPORÁRIO (E7 × E5): estes 3 `catch {}` engolem falha de rede e são corrigidos
    // pela Etapa 5 (Q-03), que passa a mostrar o erro. Quando a E5 entrar, a integração
    // apaga este bloco e o `no-empty` vale como erro também aqui.
    files: [
      'src/components/contracts/contract-detail-view.tsx',
      'src/components/contracts/contract-new-form.tsx',
      'src/components/partners/partner-detail-view.tsx',
    ],
    rules: { 'no-empty': ['warn', { allowEmptyCatch: false }] },
  },
]

export default config
