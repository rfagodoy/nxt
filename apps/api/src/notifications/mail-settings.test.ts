import 'reflect-metadata'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { BadRequestException } from '@nestjs/common'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import {
  MailSettingsService,
  MAIL_SETTINGS_KEY,
  senhaContinua,
  PORTAS_SMTP,
} from './mail-settings.service'
import { ConfigEmailDto } from './dto/config-email.dto'

const GUARDADA = {
  host: 'smtp.empresa.com.br',
  port: 587,
  security: 'STARTTLS',
  user: 'nxt@empresa.com.br',
  passwordEnc: 'v1:iv:tag:dados',
  fromName: 'Nxt',
  fromEmail: 'nxt@empresa.com.br',
  replyTo: '',
  allowSelfSigned: false,
}

function montar(inicial: unknown = GUARDADA) {
  let valor = inicial
  const settings = {
    get: vi.fn(async () => ({ value: valor })),
    put: vi.fn(async (_o: string, _k: string, v: unknown) => {
      valor = v
    }),
  }
  const svc = new MailSettingsService(settings as never)
  return { svc, gravado: () => valor as typeof GUARDADA, settings }
}

beforeEach(() => {
  process.env.MAIL_ENCRYPTION_KEY = 'chave-de-teste-com-mais-de-32-caracteres'
})

describe('senhaContinua', () => {
  it('mesmo servidor, porta e usuário: continua', () => {
    expect(
      senhaContinua(GUARDADA, {
        host: 'SMTP.empresa.com.br ',
        port: 587,
        user: 'nxt@empresa.com.br',
      }),
    ).toBe(true)
  })
  it.each([
    ['host', { host: 'smtp.atacante.net', port: 587, user: GUARDADA.user }],
    ['porta', { host: GUARDADA.host, port: 465, user: GUARDADA.user }],
    ['usuário', { host: GUARDADA.host, port: 587, user: 'outro@empresa.com.br' }],
  ])('mudou o %s: apaga', (_n, novo) => {
    expect(senhaContinua(GUARDADA, novo)).toBe(false)
  })
})

describe('MailSettingsService.put (S-30)', () => {
  it('trocar o host sem mandar senha apaga a senha guardada', async () => {
    const { svc, gravado } = montar()
    const v = await svc.put('o1', { host: 'smtp.outro.com.br' })
    expect(gravado().passwordEnc).toBeNull()
    expect(gravado().host).toBe('smtp.outro.com.br')
    expect(v.hasPassword).toBe(false)
  })

  it('mesma configuração sem senha mantém a guardada', async () => {
    const { svc, gravado } = montar()
    await svc.put('o1', {
      host: GUARDADA.host,
      port: 587,
      user: GUARDADA.user,
      fromName: 'Outro nome',
    })
    expect(gravado().passwordEnc).toBe(GUARDADA.passwordEnc)
  })

  it('host novo COM senha nova grava a nova', async () => {
    const { svc, gravado } = montar()
    await svc.put('o1', { host: 'smtp.outro.com.br', password: 'NovaSenha#1' })
    expect(gravado().passwordEnc).toMatch(/^v1:/)
    expect(gravado().passwordEnc).not.toBe(GUARDADA.passwordEnc)
  })

  it('porta fora da lista é recusada sem gravar', async () => {
    const { svc, settings } = montar()
    await expect(svc.put('o1', { port: 22 })).rejects.toBeInstanceOf(BadRequestException)
    expect(settings.put).not.toHaveBeenCalled()
  })

  it('e-mail de remetente inválido → 400 com frase fixa', async () => {
    const { svc } = montar()
    await expect(svc.put('o1', { fromEmail: 'nao-e-email' })).rejects.toThrow(
      'E-mail do remetente inválido.',
    )
  })

  it('grava na chave da organização', async () => {
    const { svc, settings } = montar(null)
    await svc.put('o1', { host: 'smtp.x.com.br', port: 2525 })
    expect(settings.put).toHaveBeenCalledWith('o1', MAIL_SETTINGS_KEY, expect.anything())
  })
})

describe('ConfigEmailDto (S-21)', () => {
  const OPCOES = { whitelist: true, forbidNonWhitelisted: true }
  const props = async (corpo: unknown) =>
    (await validate(plainToInstance(ConfigEmailDto, corpo) as object, OPCOES)).map(
      (e) => e.property,
    )
  const DA_TELA = {
    host: 'smtp.x.com.br',
    port: 587,
    security: 'STARTTLS',
    user: 'a@x.com.br',
    fromName: 'Nxt',
    fromEmail: 'a@x.com.br',
    replyTo: '',
    allowSelfSigned: false,
  }
  it('aceita o corpo que a tela manda, com e sem senha', async () => {
    expect(await props(DA_TELA)).toEqual([])
    expect(await props({ ...DA_TELA, password: '' })).toEqual([])
    expect(await props({ ...DA_TELA, password: 'x' })).toEqual([])
  })
  it('recusa campo a mais (ex.: passwordEnc) e porta fora da lista', async () => {
    expect(await props({ ...DA_TELA, passwordEnc: 'v1:a:b:c' })).toContain('passwordEnc')
    expect(await props({ ...DA_TELA, port: 3306 })).toContain('port')
    expect(await props({ ...DA_TELA, security: 'TLS9' })).toContain('security')
  })
  it('as portas aceitas são as de e-mail', () => {
    expect([...PORTAS_SMTP]).toEqual([25, 465, 587, 2525])
  })
})
