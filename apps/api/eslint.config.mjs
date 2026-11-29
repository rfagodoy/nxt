import js from '@eslint/js'
import globals from 'globals'
import tsParser from '@typescript-eslint/parser'
import tsPlugin from '@typescript-eslint/eslint-plugin'

/**
 * ESLint 9 (flat config) para a API NestJS. Sem type-aware rules (sem
 * parserOptions.project) → rápido. Filosofia: ERROS bloqueiam, WARNINGS informam;
 * o type-check já cobre tipos. As regras têm teste em `src/lint-regras.test.ts`.
 */
export default [
  { ignores: ['dist/**', 'node_modules/**'] },
  { linterOptions: { reportUnusedDisableDirectives: 'off' } },
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    plugins: { '@typescript-eslint': tsPlugin },
    rules: {
      ...js.configs.recommended.rules,
      ...tsPlugin.configs.recommended.rules,
      'no-undef': 'off', // o TypeScript já garante isso
      'no-unused-vars': 'off', // usa a versão do @typescript-eslint
      // Q-07: sobra de código esconde bug (valor calculado e esquecido).
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      // Q-03: catch vazio engole a falha; ignorar de propósito pede o motivo num comentário.
      'no-empty': ['error', { allowEmptyCatch: false }],
      // A-10: arquivo acima de 800 linhas vira aviso; a quebra é gradual.
      'max-lines': ['warn', { max: 800, skipBlankLines: true, skipComments: true }],
    },
  },
]
