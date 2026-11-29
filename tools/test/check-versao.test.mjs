import { test } from 'node:test'
import assert from 'node:assert/strict'
import { conferirVersoes, conferirLinhaDoNode } from '../check-versao.mjs'

test('versões iguais passam', () => {
  assert.deepEqual(
    conferirVersoes([
      { caminho: 'package.json', versao: '2.3.0' },
      { caminho: 'apps/api/package.json', versao: '2.3.0' },
    ]),
    [],
  )
})

test('versão diferente aponta o arquivo e as duas versões', () => {
  const problemas = conferirVersoes([
    { caminho: 'package.json', versao: '2.3.0' },
    { caminho: 'apps/web/package.json', versao: '2.2.9' },
  ])
  assert.equal(problemas.length, 1)
  assert.match(problemas[0], /apps\/web\/package\.json/)
  assert.match(problemas[0], /2\.2\.9/)
  assert.match(problemas[0], /2\.3\.0/)
})

test('pacote sem versão é problema', () => {
  assert.equal(
    conferirVersoes([
      { caminho: 'package.json', versao: '2.3.0' },
      { caminho: 'x/package.json', versao: undefined },
    ]).length,
    1,
  )
})

const CI_OK =
  'steps:\n  - uses: actions/setup-node@v4\n    with:\n      node-version-file: .nvmrc\n'

test('linha do Node coerente passa', () => {
  assert.deepEqual(conferirLinhaDoNode({ nvmrc: '24\n', engines: '>=24 <25', ci: CI_OK }), [])
})

test('engines aberto para outra linha é problema', () => {
  assert.equal(conferirLinhaDoNode({ nvmrc: '24', engines: '>=20.0.0', ci: CI_OK }).length, 1)
  assert.equal(conferirLinhaDoNode({ nvmrc: '24', engines: '>=24', ci: CI_OK }).length, 1)
})

test('engines que não aceita a linha do .nvmrc é problema', () => {
  assert.equal(conferirLinhaDoNode({ nvmrc: '22', engines: '>=24 <25', ci: CI_OK }).length, 1)
})

test('CI com versão fixa em vez do .nvmrc é problema', () => {
  const ci = 'steps:\n  - uses: actions/setup-node@v4\n    with:\n      node-version: "22"\n'
  const problemas = conferirLinhaDoNode({ nvmrc: '24', engines: '>=24 <25', ci })
  assert.equal(problemas.length, 1)
  assert.match(problemas[0], /node-version-file/)
})

test('.nvmrc ausente é problema', () => {
  assert.equal(conferirLinhaDoNode({ nvmrc: undefined, engines: '>=24 <25', ci: CI_OK }).length, 1)
})
