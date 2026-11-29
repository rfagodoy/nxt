import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { cabecalhoDeIp, ipDoCliente, urlDaApi } from './api-interna'

describe('urlDaApi', () => {
  const original = process.env.NXT_API_URL
  afterEach(() => {
    if (original === undefined) delete process.env.NXT_API_URL
    else process.env.NXT_API_URL = original
  })

  it('sem variável, usa a API na própria máquina', () => {
    delete process.env.NXT_API_URL
    expect(urlDaApi()).toBe('http://127.0.0.1:3001')
  })

  it('lê a variável a cada chamada e tira a barra final', () => {
    process.env.NXT_API_URL = 'http://10.0.0.2:4000/'
    expect(urlDaApi()).toBe('http://10.0.0.2:4000')
  })
})

describe('ipDoCliente', () => {
  it('lê o x-real-ip posto pelo nginx', () => {
    expect(ipDoCliente(new Headers({ 'x-real-ip': '10.0.0.5' }))).toBe('10.0.0.5')
  })

  it('aceita IPv6', () => {
    expect(ipDoCliente(new Headers({ 'x-real-ip': '2001:db8::1' }))).toBe('2001:db8::1')
  })

  it('ignora o x-forwarded-for mandado pelo navegador', () => {
    expect(ipDoCliente(new Headers({ 'x-forwarded-for': '1.2.3.4' }))).toBeUndefined()
  })

  it('recusa valor que não parece IP', () => {
    expect(ipDoCliente(new Headers({ 'x-real-ip': '1.2.3.4<script>' }))).toBeUndefined()
  })
})

describe('cabecalhoDeIp', () => {
  it('monta o x-forwarded-for com o IP real', () => {
    expect(cabecalhoDeIp(new Headers({ 'x-real-ip': '10.0.0.5' }))).toEqual({
      'x-forwarded-for': '10.0.0.5',
    })
  })

  it('sem IP conhecido, não manda nada', () => {
    expect(cabecalhoDeIp(new Headers())).toEqual({})
  })
})
