import { describe, it, expect } from 'vitest'
import {
  formatarJson,
  formatarTexto,
  nivelPorStatus,
  rotaGenerica,
  sanear,
  sanearTexto,
  registrarAcesso,
  type EventoLog,
} from './log-format'

/* O formato do log é o que ninguém confere — até o dia em que é preciso achar uma
   linha específica às duas da manhã. E é também o lugar mais fácil de vazar dado
   sensível sem perceber: o arquivo vai para disco, é copiado em chamado de suporte e
   aparece em captura de tela. */

const base: EventoLog = {
  nivel: 'log',
  contexto: 'Teste',
  mensagem: 'algo aconteceu',
  timestamp: '2026-07-27T12:00:00.000Z',
}

describe('formatarJson', () => {
  it('produz UMA linha por evento (coletor lê por linha)', () => {
    expect(formatarJson(base).includes('\n')).toBe(false)
  })

  it('inclui o id de correlação quando existe, e omite quando não existe', () => {
    expect(JSON.parse(formatarJson({ ...base, requestId: 'abc123' })).req).toBe('abc123')
    expect(JSON.parse(formatarJson(base)).req).toBeUndefined()
  })

  it('não deixa campo indefinido sujar a linha', () => {
    const obj = JSON.parse(formatarJson({ ...base, contexto: undefined }))
    expect('ctx' in obj).toBe(false)
  })
})

describe('sanear', () => {
  it('oculta o que nunca pode ir para o log', () => {
    const s = sanear({ password: 'x', token: 'y', documento: '123', usuarioId: 'u1' })
    expect(s?.password).toBe('[oculto]')
    expect(s?.token).toBe('[oculto]')
    expect(s?.documento).toBe('[oculto]')
    expect(s?.usuarioId).toBe('u1')
  })

  it('oculta o segredo, o código e o desafio do segundo fator (S-08)', () => {
    expect(
      sanear({
        segredo: 'S',
        codigo: '123456',
        desafio: 'd',
        codigosDeRecuperacao: ['x'],
        uri: 'u',
        usuarioId: 'u1',
      }),
    ).toEqual({
      segredo: '[oculto]',
      codigo: '[oculto]',
      desafio: '[oculto]',
      codigosDeRecuperacao: '[oculto]',
      uri: '[oculto]',
      usuarioId: 'u1',
    })
  })

  it('não se engana com a caixa da chave', () => {
    expect(sanear({ Password: 'x', REFRESHTOKEN: 'y' })).toEqual({
      Password: '[oculto]',
      REFRESHTOKEN: '[oculto]',
    })
  })

  it('a ocultação também vale no formato de texto', () => {
    expect(formatarTexto({ ...base, extra: { senha: 'segredo' } })).not.toContain('segredo')
  })
})

describe('nivelPorStatus', () => {
  it('separa erro do servidor de erro do cliente', () => {
    expect(nivelPorStatus(500)).toBe('error')
    expect(nivelPorStatus(404)).toBe('warn')
    expect(nivelPorStatus(200)).toBe('log')
    expect(nivelPorStatus(302)).toBe('log')
  })
})

describe('rotaGenerica', () => {
  it('troca o id por :id para dar para agrupar', () => {
    expect(rotaGenerica('/api/contracts/ckz9abcdefghijklmnopqrst/aditivos')).toBe(
      '/api/contracts/:id/aditivos',
    )
  })

  it('reconhece uuid', () => {
    expect(rotaGenerica('/api/x/3f2504e0-4f89-11d3-9a0c-0305e82c3301')).toBe('/api/x/:id')
  })

  it('troca número por :n', () => {
    expect(rotaGenerica('/api/pagina/42')).toBe('/api/pagina/:n')
  })

  it('descarta a query (pode ter dado pessoal)', () => {
    expect(rotaGenerica('/api/parceiros?documento=12345678900')).toBe('/api/parceiros')
  })

  it('não estraga rota sem identificador', () => {
    expect(rotaGenerica('/api/auth/login')).toBe('/api/auth/login')
  })
})

describe('sanearTexto (mensagem livre também é filtrada)', () => {
  it.each([
    ['falhou com password=Segredo1; host=x', 'password=Segredo1'],
    ['senha: minhaSenha123 recusada', 'minhaSenha123'],
    ['Authorization: Bearer abc.def.ghi', 'abc.def.ghi'],
    ['token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJh vazou', 'eyJhbGciOiJIUzI1NiJ9'],
    ['sqlserver://h:1433;database=nxt;user=app;password=Xyz!9;encrypt=true', 'Xyz!9'],
    ['cpf 123.456.789-09 duplicado', '123.456.789-09'],
    ['cnpj 12.345.678/0001-95 duplicado', '12.345.678/0001-95'],
    ['documento 12345678909 duplicado', '12345678909'],
    ['documento 12345678000195 duplicado', '12345678000195'],
    ['secret="abc def"', 'abc def'],
    // segundo fator (S-08)
    ['otpauth://totp/Nxt:a%40b.com?secret=JBSWY3DPEHPK3PXP&issuer=Nxt', 'JBSWY3DPEHPK3PXP'],
    ['etapa 2 recusada codigo=123456', '123456'],
    ['desafio: 9f2c4e7a1b recusado', '9f2c4e7a1b'],
    ["codigos='abcde-fgh23'", 'abcde-fgh23'],
  ])('%s', (texto, segredo) => {
    const s = sanearTexto(texto)
    expect(s).not.toContain(segredo)
    expect(s).toContain('[oculto]')
  })

  it('não mexe em texto comum nem em id curto', () => {
    expect(sanearTexto('POST /api/contracts/:id 500 12.3ms')).toBe(
      'POST /api/contracts/:id 500 12.3ms',
    )
    expect(sanearTexto('linha 1234 do arquivo')).toBe('linha 1234 do arquivo')
  })

  it('formatarJson e formatarTexto saneiam a mensagem', () => {
    const e = { ...base, mensagem: 'login falhou password=abc123 cpf 123.456.789-09' }
    for (const linha of [formatarJson(e), formatarTexto(e)]) {
      expect(linha).not.toContain('abc123')
      expect(linha).not.toContain('123.456.789-09')
    }
  })
})

describe('registrarAcesso (anônimo não enche o log)', () => {
  it('401/404 anônimo: só 1 a cada 100', () => {
    const registrados = Array.from({ length: 300 }, (_, i) =>
      registrarAcesso(401, false, i + 1),
    ).filter(Boolean)
    expect(registrados).toHaveLength(3)
    expect(registrarAcesso(404, false, 1)).toBe(true)
    expect(registrarAcesso(404, false, 2)).toBe(false)
  })

  it('autenticado e outros status: sempre', () => {
    expect(registrarAcesso(401, true, 2)).toBe(true)
    expect(registrarAcesso(404, true, 2)).toBe(true)
    expect(registrarAcesso(403, false, 2)).toBe(true)
    expect(registrarAcesso(500, false, 2)).toBe(true)
    expect(registrarAcesso(200, false, 2)).toBe(true)
  })
})
