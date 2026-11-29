import { describe, it, expect } from 'vitest'
import {
  faltasDaAtividade,
  validarDesenho,
  validarDecisoes,
  validarAtividades,
  validarTelasDasAtividades,
  formatarProblemas,
  bloqueantes,
  avisos,
} from '../src/activation-guard'
import type { ProblemaAtivacao } from '../src/activation-guard'

const g = (edges: Array<{ from: string; condition?: string; isDefault?: boolean }>) =>
  validarDecisoes([{ id: 'g1', type: 'exclusiveGateway', name: 'Necessita de parecer?' }], edges)

describe('validarDecisoes', () => {
  it('aprova: uma padrão + demais com condição', () => {
    expect(
      g([
        { from: 'g1', condition: "contrato.x == 'Sim'" },
        { from: 'g1', isDefault: true },
      ]),
    ).toEqual([])
  })
  it('recusa sem saída padrão, nomeando o losango e apontando o nó', () => {
    const [p] = g([
      { from: 'g1', condition: "a == 'x'" },
      { from: 'g1', condition: "a == 'y'" },
    ])
    expect(p.mensagem).toMatch(/Necessita de parecer\?.*sem filtros/)
    expect(p.nodeId).toBe('g1')
    expect(p.tipo).toBe('decisao-sem-padrao')
  })
  it('recusa duas padrão', () => {
    expect(
      g([
        { from: 'g1', isDefault: true },
        { from: 'g1', isDefault: true },
      ])[0].mensagem,
    ).toMatch(/2 caminhos/)
  })
  /* Regra derivada: a marca `isDefault` não cria nem tira o caso contrário — quem
     manda é a AUSÊNCIA de filtros. Duas saídas sem filtros seguem ambíguas. */
  it('recusa duas saídas sem filtros, mesmo com uma marcada como padrão', () => {
    expect(
      g([
        { from: 'g1', condition: '' },
        { from: 'g1', isDefault: true },
      ])[0].mensagem,
    ).toMatch(/2 caminhos sem filtros/)
  })
  it('losango com UMA saída não exige nada (passagem)', () => {
    expect(g([{ from: 'g1' }])).toEqual([])
  })
  it('gateway paralelo fica de fora', () => {
    expect(
      validarDecisoes([{ id: 'p1', type: 'parallelGateway' }], [{ from: 'p1' }, { from: 'p1' }]),
    ).toEqual([])
  })
  it('devolve TODOS os losangos com problema, não só o primeiro', () => {
    const problemas = validarDecisoes(
      [
        { id: 'g1', type: 'exclusiveGateway', name: 'Um?' },
        { id: 'g2', type: 'exclusiveGateway', name: 'Dois?' },
      ],
      [
        { from: 'g1', condition: 'a == 1' },
        { from: 'g1', condition: 'a == 2' },
        { from: 'g2', condition: 'b == 1' },
        { from: 'g2', condition: 'b == 2' },
      ],
    )
    expect(problemas).toHaveLength(2)
  })
})

describe('validarDesenho — mensagens com nome, sem id interno', () => {
  const nos = [
    { id: 'Start_1', type: 'start', name: 'Início' },
    { id: 'Node_4rfpntj', type: 'userTask', name: 'Realizar validação do RH' },
    { id: 'End_1', type: 'end', name: 'Fim' },
  ]
  it('desenho conectado passa', () => {
    expect(
      validarDesenho(nos, [
        { from: 'Start_1', to: 'Node_4rfpntj' },
        { from: 'Node_4rfpntj', to: 'End_1' },
      ]),
    ).toEqual([])
  })
  /* Beco sem saída volta a IMPEDIR a ativação (decisão do PO, 30/10/2026 — desenho livre:
     no desenho, uma etapa que não leva ao Fim costuma ser uma seta esquecida). A frase
     continua nomeando a atividade, sem id interno. */
  it('atividade sem saída IMPEDE ativar — nomeando a atividade', () => {
    const problemas = validarDesenho(nos, [{ from: 'Start_1', to: 'Node_4rfpntj' }])
    const p = problemas.find((x) => x.tipo === 'sem-saida')!
    expect(p.severidade).toBeUndefined()
    expect(p.mensagem).toContain('"Realizar validação do RH"')
    expect(p.mensagem).toContain('o processo não termina por ela')
    expect(p.mensagem).not.toContain('Node_4rfpntj')
    expect(p.mensagem).not.toContain('userTask')
    expect(p.nodeId).toBe('Node_4rfpntj')
    expect(bloqueantes(problemas).map((x) => x.tipo)).toEqual(['sem-saida', 'fim-inalcancavel'])
    expect(avisos(problemas)).toHaveLength(0)
  })
  it('atividade solta (sem chegada nem saída) gera UMA mensagem, de exclusão/conexão', () => {
    const problemas = validarDesenho(nos, [{ from: 'Start_1', to: 'End_1' }])
    expect(problemas).toHaveLength(1)
    expect(problemas[0].mensagem).toMatch(/solta no desenho.*exclua/)
  })
  it('início desligado e fim inalcançável têm mensagens próprias', () => {
    const problemas = validarDesenho(nos, [])
    expect(problemas.some((p) => p.tipo === 'inicio-desligado')).toBe(true)
    expect(problemas.some((p) => p.tipo === 'fim-inalcancavel')).toBe(true)
  })
  it('ação automática e decisão ganham o artigo certo', () => {
    const [p1] = validarDesenho(
      [{ id: 's1', type: 'serviceTask', name: 'Gerar contrato' }],
      [{ from: 'x', to: 's1' }],
    )
    expect(p1.mensagem).toContain('A ação automática "Gerar contrato"')
    const [p2] = validarDesenho(
      [{ id: 'g1', type: 'exclusiveGateway', name: 'Aprovado?' }],
      [{ from: 'x', to: 'g1' }],
    )
    expect(p2.mensagem).toContain('A decisão "Aprovado?"')
    expect(p2.mensagem).toContain('caminhos que ela deve abrir')
    expect(p2.tipo).toBe('gateway-sem-saida')
  })
  it('atividade sem nome não vira id: "Uma atividade sem nome"', () => {
    const [p] = validarDesenho(
      [{ id: 'Node_zzz', type: 'userTask' }],
      [{ from: 'x', to: 'Node_zzz' }],
    )
    expect(p.mensagem).toContain('Uma atividade sem nome')
    expect(p.mensagem).not.toContain('Node_zzz')
  })
})

describe('validarAtividades — o que falta, por atividade', () => {
  it('completa passa', () => {
    expect(
      validarAtividades([{ stepName: 'Aprovar', executor: { papelId: 'p1' }, slaBusinessDays: 2 }]),
    ).toEqual([])
  })
  it('lista o que falta em linguagem natural, apontando o nó', () => {
    const [p] = validarAtividades([{ stepId: 'n1', stepName: 'Aprovar', executor: null }])
    expect(p.mensagem).toBe(
      'A atividade "Aprovar" está sem executor (papel) e prazo. Clique nela e complete a configuração.',
    )
    expect(p.nodeId).toBe('n1')
    expect(p.rotulo).toBe('"Aprovar" — sem executor (papel) e prazo')
  })
  it('sem nome: mensagem não quebra e pede o nome', () => {
    const [p] = validarAtividades([{ executor: { papelId: 'p1' }, slaBusinessHours: 4 }])
    expect(p.mensagem).toContain('Uma atividade está sem nome')
  })
})

describe('formatarProblemas — agregação por tipo', () => {
  const prob = (
    tipo: ProblemaAtivacao['tipo'],
    rotulo: string,
    mensagem = `msg de ${rotulo}`,
  ): ProblemaAtivacao => ({ tipo, rotulo, mensagem })

  it('um problema vai direto, sem cabeçalho', () => {
    expect(formatarProblemas([prob('sem-saida', '"A"', 'Só isso.')])).toBe('Só isso.')
  })
  it('grupo de 1 mantém a mensagem completa; grupo de 2+ agrega com contagem e instrução única', () => {
    const msg = formatarProblemas([
      prob('sem-saida', '"A"'),
      prob('sem-saida', '"B"'),
      prob('decisao-sem-padrao', '"Aprovado?"'),
    ])
    expect(msg).toContain('Ajuste os pontos abaixo')
    expect(msg).toContain('• 2 atividades serão executadas sem terminar o processo: "A" e "B".')
    // grupo de 1 preserva a frase própria (não vira "1 decisões...")
    expect(msg).toContain('• msg de "Aprovado?"')
  })
  it('nomes repetidos ganham contagem em vez de repetir a linha', () => {
    const msg = formatarProblemas([
      prob('decisao-sem-padrao', '"Possui erros?"'),
      prob('decisao-sem-padrao', '"Possui erros?"'),
      prob('decisao-sem-padrao', '"Possui erros?"'),
      prob('decisao-sem-padrao', '"Existem dúvidas?"'),
    ])
    expect(msg).toContain(
      '4 decisões estão sem o caminho "caso contrário": "Possui erros?" (3) e "Existem dúvidas?".',
    )
  })
  it('singulares por natureza (início/fim) sempre usam a própria mensagem', () => {
    const msg = formatarProblemas([
      {
        tipo: 'fim-inalcancavel',
        mensagem:
          'Nenhum caminho chega ao evento de fim — o processo nunca terminaria. Ligue a última atividade a ele.',
      },
      prob('sem-saida', '"A"'),
      prob('sem-saida', '"B"'),
    ])
    expect(msg).toContain('• Nenhum caminho chega ao evento de fim')
  })
})

describe('validarDesenho — caminho até o fim (regra do PO, 2026-08-27)', () => {
  const start = { id: 'Start_1', type: 'start', name: 'Início' }
  const fim = { id: 'End_1', type: 'end', name: 'Fim' }

  it('um ramo que não chega ao fim impede ativar, mesmo havendo outro caminho até ele', () => {
    const problemas = validarDesenho(
      [
        start,
        { id: 'a', type: 'userTask', name: 'Analisar' },
        { id: 'b', type: 'userTask', name: 'Arquivar' },
        fim,
      ],
      [
        { from: 'Start_1', to: 'a' },
        { from: 'a', to: 'End_1' },
        { from: 'a', to: 'b' },
      ],
    )
    const [erro] = bloqueantes(problemas)
    expect(erro.nodeId).toBe('b')
    expect(erro.tipo).toBe('sem-saida')
  })

  it('atividade que tem saída mas cujo caminho NUNCA chega ao fim também impede ativar', () => {
    const problemas = validarDesenho(
      [
        start,
        { id: 'a', type: 'userTask', name: 'Analisar' },
        { id: 'b', type: 'userTask', name: 'Revisar' },
        { id: 'c', type: 'userTask', name: 'Reprocessar' },
        fim,
      ],
      [
        { from: 'Start_1', to: 'a' },
        { from: 'a', to: 'End_1' },
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
        { from: 'c', to: 'b' },
      ],
    )
    expect(
      bloqueantes(problemas)
        .map((p) => p.tipo)
        .sort(),
    ).toEqual(['nao-alcanca-fim', 'nao-alcanca-fim'])
  })

  it('NENHUM caminho chegando ao fim continua barrando a ativação', () => {
    const problemas = validarDesenho(
      [start, { id: 'a', type: 'userTask', name: 'Analisar' }, fim],
      [{ from: 'Start_1', to: 'a' }],
    )
    expect(bloqueantes(problemas).map((p) => p.tipo)).toEqual(['sem-saida', 'fim-inalcancavel'])
    expect(bloqueantes(problemas).find((p) => p.tipo === 'fim-inalcancavel')!.mensagem).toContain(
      'nunca terminaria',
    )
  })

  /* Grau de entrada/saída não bastava: um bloco ligado entre si, longe do início,
     passava na checagem antiga e nunca executaria. */
  it('bloco ligado entre si mas longe do início é ERRO (nunca executa)', () => {
    const problemas = validarDesenho(
      [
        start,
        { id: 'a', type: 'userTask', name: 'Analisar' },
        { id: 'x', type: 'userTask', name: 'Órfã 1' },
        { id: 'y', type: 'userTask', name: 'Órfã 2' },
        fim,
      ],
      [
        { from: 'Start_1', to: 'a' },
        { from: 'a', to: 'End_1' },
        { from: 'x', to: 'y' },
        { from: 'y', to: 'x' },
      ],
    )
    const tipos = bloqueantes(problemas).map((p) => p.tipo)
    expect(tipos).toContain('inalcancavel-do-inicio')
    expect(bloqueantes(problemas).find((p) => p.nodeId === 'y')!.mensagem).toContain(
      'nunca será executada',
    )
  })

  it('junção paralela que espera um ramo inalcançável trava o processo: ERRO', () => {
    const problemas = validarDesenho(
      [
        start,
        { id: 'a', type: 'userTask', name: 'Analisar' },
        { id: 'z', type: 'userTask', name: 'Ramo morto' },
        { id: 'j', type: 'parallelGateway', name: 'Reencontro' },
        fim,
      ],
      [
        { from: 'Start_1', to: 'a' },
        { from: 'a', to: 'j' },
        { from: 'z', to: 'j' },
        { from: 'j', to: 'End_1' },
      ],
    )
    const p = bloqueantes(problemas).find((x) => x.tipo === 'juncao-travada')!
    expect(p.nodeId).toBe('j')
    expect(p.mensagem).toContain('travaria')
  })

  it('desenho conectado de ponta a ponta não gera aviso nenhum', () => {
    expect(
      validarDesenho(
        [start, { id: 'a', type: 'userTask', name: 'Analisar' }, fim],
        [
          { from: 'Start_1', to: 'a' },
          { from: 'a', to: 'End_1' },
        ],
      ),
    ).toEqual([])
  })
})

describe('formatarProblemas — aviso não vira recusa', () => {
  it('só avisos: mensagem vazia (a ativação segue)', () => {
    expect(
      formatarProblemas([
        {
          tipo: 'sem-saida',
          severidade: 'aviso',
          rotulo: '"A"',
          mensagem: 'A executa sem terminar.',
        },
      ]),
    ).toBe('')
  })
  it('erro + aviso: só o erro entra na recusa', () => {
    const msg = formatarProblemas([
      {
        tipo: 'sem-saida',
        severidade: 'aviso',
        rotulo: '"A"',
        mensagem: 'A executa sem terminar.',
      },
      { tipo: 'fim-inalcancavel', mensagem: 'Nenhum caminho chega ao fim.' },
    ])
    expect(msg).toBe('Nenhum caminho chega ao fim.')
  })
})

/* O "caso contrário" é DERIVADO da saída SEM FILTROS (decisão do PO em 2026-08-23).
   A ativação olhava a marca `isDefault`, que só é gravada quando o desenhista ABRE o
   modal do losango — losango legado, ou nunca aberto, era recusado com uma frase que
   mandava fazer o que já estava feito. */
describe('validarDecisoes — caso contrário derivado, sem depender da marca', () => {
  const losango = [{ id: 'g1', type: 'exclusiveGateway', name: 'Aprovação do RH?' }]
  it('saída sem filtros vale como "caso contrário" mesmo SEM isDefault', () => {
    expect(
      validarDecisoes(losango, [
        { from: 'g1', condition: 'contrato.maoDeObra == true' },
        { from: 'g1' },
      ]),
    ).toEqual([])
  })
  it('todas as saídas com filtro: continua faltando o caso contrário', () => {
    const [p] = validarDecisoes(losango, [
      { from: 'g1', condition: 'contrato.maoDeObra == true' },
      { from: 'g1', condition: 'contrato.maoDeObra == false' },
    ])
    expect(p.tipo).toBe('decisao-sem-padrao')
  })
  it('duas saídas sem filtro: diz que sobra caminho, e o que fazer', () => {
    const [p] = validarDecisoes(losango, [{ from: 'g1' }, { from: 'g1' }])
    expect(p.tipo).toBe('decisao-multipadrao')
    expect(p.mensagem).toContain('2 caminhos sem filtros')
    expect(p.mensagem).toContain('todos menos um')
  })
  it('a marca isDefault sozinha (sem filtros nas outras) não inventa aprovação', () => {
    const [p] = validarDecisoes(losango, [{ from: 'g1', isDefault: true }, { from: 'g1' }])
    expect(p.tipo).toBe('decisao-multipadrao')
  })
})

describe('validarTelasDasAtividades — a tela tem que servir ao que a atividade faz', () => {
  const telas = [
    { id: 't1', name: 'Contrato — padrão' },
    { id: 't2', name: 'Contrato — conferência', readOnly: true },
  ]

  it('CRIAR numa tela somente consulta é beco sem saída', () => {
    const [p] = validarTelasDasAtividades(
      [{ stepId: 'a1', stepName: 'Solicitar', screenRef: 't2', entityMode: 'CREATE' }],
      telas,
    )
    expect(p.tipo).toBe('tela-so-consulta')
    expect(p.nodeId).toBe('a1')
    expect(p.mensagem).toContain('precisa criar')
    expect(p.mensagem).toContain('Contrato — conferência')
  })
  it('EDITAR numa tela somente consulta também', () => {
    const [p] = validarTelasDasAtividades(
      [{ stepId: 'a2', stepName: 'Ajustar', screenRef: 't2', entityMode: 'EDIT' }],
      telas,
    )
    expect(p.mensagem).toContain('precisa editar')
  })
  it('CONSULTAR numa tela somente consulta é o par CERTO — não acusa', () => {
    expect(
      validarTelasDasAtividades(
        [{ stepId: 'a3', stepName: 'Conferir', screenRef: 't2', entityMode: 'VIEW' }],
        telas,
      ),
    ).toHaveLength(0)
  })
  it('tela que permite alteração não acusa em nenhum modo', () => {
    expect(
      validarTelasDasAtividades(
        [
          { stepId: 'a1', screenRef: 't1', entityMode: 'CREATE' },
          { stepId: 'a2', screenRef: 't1', entityMode: 'EDIT' },
        ],
        telas,
      ),
    ).toHaveLength(0)
  })
  it('atividade sem tela, e tela desconhecida, não acusam', () => {
    expect(validarTelasDasAtividades([{ stepId: 'a1', entityMode: 'CREATE' }], telas)).toHaveLength(
      0,
    )
    expect(
      validarTelasDasAtividades(
        [{ stepId: 'a1', screenRef: 'sumida', entityMode: 'CREATE' }],
        telas,
      ),
    ).toHaveLength(0)
  })
  it('sem entityMode vale CREATE (padrão histórico) e acusa', () => {
    expect(validarTelasDasAtividades([{ stepId: 'a1', screenRef: 't2' }], telas)).toHaveLength(1)
  })
  it('é BLOQUEANTE (não é aviso)', () => {
    const ps = validarTelasDasAtividades(
      [{ stepId: 'a1', stepName: 'X', screenRef: 't2', entityMode: 'CREATE' }],
      telas,
    )
    expect(bloqueantes(ps)).toHaveLength(1)
  })
})

describe('faltasDaAtividade', () => {
  it('sem nada: falta nome, quem faz e prazo', () => {
    expect(faltasDaAtividade({})).toEqual(['nome', 'quem faz', 'prazo'])
  })
  it('completa: não falta nada', () => {
    expect(
      faltasDaAtividade({ stepName: 'Analisar', executor: { papelId: 'p1' }, slaBusinessDays: 1 }),
    ).toEqual([])
  })
  it('prazo só em horas também conta', () => {
    expect(
      faltasDaAtividade({ stepName: 'Analisar', executor: { papelId: 'p1' }, slaBusinessHours: 4 }),
    ).toEqual([])
  })
})
