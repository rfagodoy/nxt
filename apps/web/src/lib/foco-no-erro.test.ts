import { describe, it, expect, vi } from 'vitest'
import { camposComErro, focarPrimeiroErro, ligarCampo, SELETOR_DE_ERRO } from './foco-no-erro'

const alvo = () => ({ scrollIntoView: vi.fn(), focus: vi.fn() })

describe('focarPrimeiroErro (F-02)', () => {
  it('sem raiz ou sem campo com erro: não faz nada', () => {
    expect(focarPrimeiroErro(null)).toBe(false)
    expect(focarPrimeiroErro({ querySelector: () => null })).toBe(false)
  })
  it('rola até o primeiro campo com erro e põe o foco nele', () => {
    const campo = alvo()
    const raiz = { querySelector: vi.fn(() => campo) }
    expect(focarPrimeiroErro(raiz)).toBe(true)
    expect(raiz.querySelector).toHaveBeenCalledWith(SELETOR_DE_ERRO)
    expect(campo.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
    expect(campo.focus).toHaveBeenCalledWith({ preventScroll: true })
  })
  it('o seletor pega o campo marcado e o bloco do campo sem controle próprio', () => {
    expect(SELETOR_DE_ERRO).toContain('[aria-invalid="true"]')
    expect(SELETOR_DE_ERRO).toContain('[data-invalido="true"]')
  })
  it('bloco sem controle próprio: foca o primeiro controle de dentro', () => {
    const controle = alvo()
    const bloco = {
      ...alvo(),
      getAttribute: (n: string) => (n === 'data-invalido' ? 'true' : null),
      querySelector: () => controle,
    }
    expect(focarPrimeiroErro({ querySelector: () => bloco })).toBe(true)
    expect(controle.focus).toHaveBeenCalled()
    expect(bloco.focus).not.toHaveBeenCalled()
  })
})

describe('camposComErro', () => {
  it('conjunto dos rótulos que faltam (sem repetição)', () => {
    const s = camposComErro([{ campo: 'Título' }, { campo: 'Título' }, { campo: 'Número' }])
    expect([...s]).toEqual(['Título', 'Número'])
  })
})

describe('ligarCampo (rótulo ligado ao controle e aria-invalid)', () => {
  const controle = (id = '') => {
    const attrs = new Map<string, string>()
    return {
      id,
      setAttribute: (n: string, v: string) => attrs.set(n, v),
      removeAttribute: (n: string) => attrs.delete(n),
      attrs,
    }
  }
  it('controle sem id recebe o id do rótulo (htmlFor) e o estado de erro', () => {
    const c = controle()
    ligarCampo(c, { campoId: 'c1', rotuloId: 'r1', invalido: true })
    expect(c.id).toBe('c1')
    expect(c.attrs.get('aria-invalid')).toBe('true')
  })
  it('controle com id próprio é ligado por aria-labelledby; sem erro, tira o aria-invalid', () => {
    const c = controle('meu')
    c.setAttribute('aria-invalid', 'true')
    ligarCampo(c, { campoId: 'c1', rotuloId: 'r1', invalido: false })
    expect(c.id).toBe('meu')
    expect(c.attrs.get('aria-labelledby')).toBe('r1')
    expect(c.attrs.has('aria-invalid')).toBe(false)
  })
})

describe('focarDepoisDeAbrir', () => {
  it('espera dois quadros e só então procura o campo', async () => {
    const { focarDepoisDeAbrir } = await import('./foco-no-erro')
    const quadros: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => {
      quadros.push(f)
      return quadros.length
    })
    const campo = alvo()
    const raiz = vi.fn(() => ({ querySelector: () => campo }))
    focarDepoisDeAbrir(raiz)
    expect(raiz).not.toHaveBeenCalled()
    quadros.shift()!()
    expect(campo.focus).not.toHaveBeenCalled()
    quadros.shift()!()
    expect(campo.focus).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
