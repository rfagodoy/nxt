import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { botoesSoIconeSemNome } from './varredura-acessibilidade'

const SRC = join(__dirname, '..')
function arquivosTsx(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    return e.isDirectory() ? arquivosTsx(p) : p.endsWith('.tsx') ? [p] : []
  })
}

describe('botoesSoIconeSemNome', () => {
  it('acha botão só com ícone e sem nome', () => {
    expect(
      botoesSoIconeSemNome(
        '<button onClick={() => fechar()} className="p-1">\n  <X className="h-4 w-4" />\n</button>',
      ),
    ).toEqual([{ linha: 1, conteudo: '<X className="h-4 w-4" />' }])
  })
  it('acha o ícone condicional', () => {
    expect(
      botoesSoIconeSemNome(
        '<Button variant="ghost">{aberto ? <ChevronDown /> : <ChevronRight />}</Button>',
      ),
    ).toHaveLength(1)
  })
  it('ignora quem tem aria-label, title ou aria-labelledby', () => {
    expect(botoesSoIconeSemNome('<button aria-label="Fechar"><X /></button>')).toEqual([])
    expect(botoesSoIconeSemNome('<button title={`Remover ${n}`}><Trash2 /></button>')).toEqual([])
    expect(botoesSoIconeSemNome('<button aria-labelledby="r1"><X /></button>')).toEqual([])
  })
  it('ignora botão com texto ou com ícone e texto', () => {
    expect(botoesSoIconeSemNome('<button>Salvar</button>')).toEqual([])
    expect(botoesSoIconeSemNome('<button><Plus className="h-3 w-3" /> Adicionar</button>')).toEqual(
      [],
    )
  })
  it('atributo com seta (=>) não confunde o fim da tag', () => {
    expect(
      botoesSoIconeSemNome('<button onClick={() => a > b && x()}><X /></button>'),
    ).toHaveLength(1)
  })
})

describe('telas do sistema (F-04)', () => {
  it('nenhum botão só com ícone fica sem nome acessível', () => {
    const achados = arquivosTsx(SRC).flatMap((f) =>
      botoesSoIconeSemNome(readFileSync(f, 'utf8')).map(
        (b) => `${relative(SRC, f)}:${b.linha} ${b.conteudo}`,
      ),
    )
    expect(achados).toEqual([])
  })
})

describe('aviso único (F-06)', () => {
  it('não há biblioteca de toast: o aviso é erro inline + confirm-dialog', () => {
    const pacote = JSON.parse(readFileSync(join(SRC, '..', 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
    }
    expect(Object.keys(pacote.dependencies ?? {}).filter((d) => /toast|sonner/i.test(d))).toEqual(
      [],
    )
    const comToast = arquivosTsx(SRC).filter((f) =>
      /from ['"](@radix-ui\/react-toast|sonner|react-hot-toast)['"]/.test(readFileSync(f, 'utf8')),
    )
    expect(comToast).toEqual([])
  })
})
