import { ConflictException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { fraseDoErro } from '../erros/frase-do-erro'
import { requestIdAtual } from '../observability/structured-logger'
import { dinheiroParaGravar } from '../contracts/dinheiro-do-contrato'
import { conflitoDeDuplicado } from '../database/duplicado'
import { dadosDeArquivar, mudancasDoArquivamento } from '../database/arquivamento'
import { ConferenciaTelaService, type SujeitoTela } from '../screens/conferencia-tela.service'
import type { CurrentUserData } from '../auth/current-user.decorator'
import type { Screen } from '@nxt/screens-core'
import {
  avaliarContrato,
  avaliarParceiro,
  colunasDe,
  linhaVazia,
  marcarDuplicadasNoArquivo,
  type ContratoImportado,
  type EnderecoImportado,
  type LinhaAvaliada,
  type ParceiroImportado,
  type ProblemaLinha,
  type TipoImport,
} from './import-core'
import {
  CAMPOS_DO_CONTRATO,
  CAMPOS_DO_PARCEIRO,
  emPacotes,
  fotografia,
  fraseDosBloqueados,
  mudancasDaImportacao,
  planoDoDesfazer,
  sha256DoConteudo,
  type RegistroDoLote,
} from './lote-de-importacao'

/* Import de planilha: confronta o arquivo com o banco e grava.
 *
 * O fluxo é sempre em DUAS etapas — conferir e depois confirmar. Import de carga
 * inicial mexe na base inteira de um cliente novo: deixar isso acontecer num clique,
 * sem que ninguém veja o que vai entrar, é como aplicar uma migração sem olhar o SQL.
 *
 * A conferência é feita com os MESMOS dados que a confirmação vai gravar, para que o
 * que se vê na tela seja o que acontece — e não uma simulação parecida. Ela inclui as
 * regras da tela padrão (S-22): a linha que a tela recusaria aparece como ERRO.
 *
 * A gravação é um LOTE auditado e reversível (L-09/E-05, ver lote-de-importacao.ts):
 * pacotes de linhas, cada pacote numa transação com registro + trilha + antes/depois.
 */

export type ModoImport = 'CRIAR' | 'CRIAR_E_ATUALIZAR'

export interface LinhaResultado {
  linha: number
  acao: 'CRIAR' | 'ATUALIZAR' | 'IGNORAR' | 'ERRO'
  identificacao: string
  detalhe?: string
  problemas: ProblemaLinha[]
}

export interface ResultadoImport {
  tipo: TipoImport
  modo: ModoImport
  total: number
  criar: number
  atualizar: number
  ignorar: number
  erro: number
  linhas: LinhaResultado[]
  /** Só na confirmação. */
  aplicado?: { criados: number; atualizados: number; falhas: number }
  /** Só na confirmação: o lote gravado (para desfazer). */
  loteId?: string
}

/** Teto de linhas por arquivo. Não é limitação técnica: é para o usuário descobrir um
 *  problema de mapeamento em 500 linhas e não em 50 mil, e para uma conferência não
 *  segurar a API por minutos. Acima disso, orientamos dividir a planilha. */
export const MAX_LINHAS = 5000

export interface Autor {
  nome: string
  id?: string
}
export interface ArquivoEnviado {
  nome: string
  sha256: string
}

type Obj = Record<string, unknown>

/** O que a gravação vai fazer em cada linha aprovada. */
interface ItemDoLote {
  linha: number
  acao: 'CRIAR' | 'ATUALIZAR'
  /** dados que vão para o banco (sem organizationId) */
  dados: Obj
  /** registro existente (ATUALIZAR) */
  alvoId?: string
  resultado: LinhaResultado
}

const ROTULO_PARCEIRO: Record<string, string> = {
  categoria: 'Tipo',
  razaoSocial: 'Razão social',
  documento: 'CNPJ/CPF',
  nomeFantasia: 'Nome fantasia',
  ie: 'Inscrição estadual',
  im: 'Inscrição municipal',
  dataAbertura: 'Data de abertura',
  dataNascimento: 'Data de nascimento',
  status: 'Situação',
  paisOrigem: 'País de origem',
  contatos: 'Contatos',
  enderecos: 'Endereços',
}
const ROTULO_CONTRATO: Record<string, string> = {
  numero: 'Número',
  titulo: 'Título',
  tipo: 'Tipo',
  natureza: 'Natureza',
  situacao: 'Situação',
  inicioVigencia: 'Início da vigência',
  terminoVigencia: 'Término da vigência',
  prazoIndeterminado: 'Prazo indeterminado',
  valorTotal: 'Valor total',
  moeda: 'Moeda',
  dataAssinatura: 'Data de assinatura',
  objeto: 'Objeto',
  observacoes: 'Observações',
  partes: 'Partes',
}

const ATOR_DO_SISTEMA = {
  sub: '',
  name: 'Importação de planilha',
  roles: [],
} as unknown as CurrentUserData

/** O que a gravação do lote usa do client (o de fora ou o da transação). */
type Db = Pick<
  PrismaService,
  | 'partner'
  | 'contract'
  | 'partnerAuditLog'
  | 'contractAuditLog'
  | 'importacaoRegistro'
  | 'importacaoLote'
>

@Injectable()
export class ImportService {
  private readonly logger = new Logger('Import')

  constructor(
    private readonly prisma: PrismaService,
    /* opcional só para os testes de unidade; no Nest sempre vem (ScreensModule) */
    @Optional() private readonly conferencia?: ConferenciaTelaService,
  ) {}

  colunas(tipo: TipoImport) {
    return colunasDe(tipo)
  }

  async avaliar(
    tipo: TipoImport,
    linhas: Obj[],
    organizationId: string,
    modo: ModoImport,
  ): Promise<ResultadoImport> {
    return (await this.planejar(tipo, linhas, organizationId, modo)).resultado
  }

  /** Conferência completa: o resultado que a tela mostra + os itens que a gravação usa. */
  private async planejar(
    tipo: TipoImport,
    linhas: Obj[],
    organizationId: string,
    modo: ModoImport,
  ) {
    const uteis = linhas
      .map((bruta, i) => ({ bruta, linha: i + 2 })) // +2: linha 1 é o cabeçalho
      .filter(({ bruta }) => !linhaVazia(bruta))

    const avaliadas = uteis.map(({ bruta, linha }) =>
      tipo === 'parceiros' ? avaliarParceiro(bruta, linha) : avaliarContrato(bruta, linha),
    )
    const semDuplicadas = marcarDuplicadasNoArquivo(avaliadas as LinhaAvaliada<unknown>[])

    const plano =
      tipo === 'parceiros'
        ? await this.confrontarParceiros(
            semDuplicadas as LinhaAvaliada<ParceiroImportado>[],
            organizationId,
            modo,
          )
        : await this.confrontarContratos(
            semDuplicadas as LinhaAvaliada<ContratoImportado>[],
            organizationId,
            modo,
          )

    await this.conferirRegrasDaTela(
      tipo === 'parceiros' ? 'FORNECEDOR' : 'CONTRATO',
      organizationId,
      plano.itens,
      plano.existentes,
    )
    const itens = plano.itens.filter((i) => i.resultado.acao !== 'ERRO')
    return { resultado: this.resumir(tipo, modo, plano.linhas), itens }
  }

  /** S-22: a linha que a tela padrão recusaria (obrigatórios) vira ERRO na conferência.
   *  A tela é lida uma vez para o arquivo inteiro. */
  private async conferirRegrasDaTela(
    subject: SujeitoTela,
    organizationId: string,
    itens: ItemDoLote[],
    existentes: Map<string, Obj>,
  ) {
    if (!this.conferencia || !itens.length) return
    const tela = (await this.conferencia.telaPadrao(organizationId, subject)) as Screen | null
    for (const item of itens) {
      const antes = item.alvoId ? (existentes.get(item.alvoId) ?? null) : null
      try {
        await this.conferencia.conferir({
          organizationId,
          subject,
          actor: ATOR_DO_SISTEMA,
          origem: {},
          modo: 'sistema',
          telaPadrao: tela,
          entidadeId: item.alvoId ?? null,
          antes,
          depois: item.dados,
        })
      } catch (e) {
        /* Nada é dispensado: desde 29/11/2026 a planilha de parceiros tem as colunas de
           endereço, e o endereço que a tela exige para ativar vale aqui também (PO). */
        const resposta = (e as { getResponse?: () => { message?: string } }).getResponse?.()
        item.resultado.acao = 'ERRO'
        item.resultado.problemas = [
          { linha: item.linha, mensagem: resposta?.message ?? (e as Error).message },
        ]
      }
    }
  }

  /* ── parceiros ─────────────────────────────────────────────────────────────── */

  private async confrontarParceiros(
    linhas: LinhaAvaliada<ParceiroImportado>[],
    organizationId: string,
    modo: ModoImport,
  ) {
    const documentos = linhas.map((l) => l.dados?.documento).filter((d): d is string => !!d)
    /* registros inteiros: são o "antes" da conferência da tela (S-22) */
    const existentes = documentos.length
      ? await this.prisma.partner.findMany({
          where: { organizationId, documento: { in: documentos } },
        })
      : []
    const porDocumento = new Map(existentes.map((p) => [p.documento ?? '', p]))
    const itens: ItemDoLote[] = []

    const resultado: LinhaResultado[] = linhas.map((l) => {
      const identificacao = l.dados
        ? `${l.dados.razaoSocial}${l.dados.documento ? ` (${l.dados.documento})` : ''}`
        : `linha ${l.linha}`
      if (!l.dados) return { linha: l.linha, acao: 'ERRO', identificacao, problemas: l.problemas }

      const jaExiste = l.dados.documento ? porDocumento.get(l.dados.documento) : undefined
      let r: LinhaResultado
      if (!jaExiste) r = { linha: l.linha, acao: 'CRIAR', identificacao, problemas: [] }
      else if (modo === 'CRIAR_E_ATUALIZAR')
        r = {
          linha: l.linha,
          acao: 'ATUALIZAR',
          identificacao,
          detalhe: `já cadastrado como "${jaExiste.razaoSocial}"`,
          problemas: [],
        }
      else
        return {
          linha: l.linha,
          acao: 'IGNORAR',
          identificacao,
          detalhe: `já cadastrado como "${jaExiste.razaoSocial}"`,
          problemas: [],
        }
      if (jaExiste?.arquivadoEm) {
        r.acao = 'ERRO'
        r.problemas = [
          {
            linha: l.linha,
            mensagem: 'Este parceiro está arquivado. Restaure-o antes de importar por cima.',
          },
        ]
        return r
      }
      itens.push({
        linha: l.linha,
        acao: r.acao as 'CRIAR' | 'ATUALIZAR',
        dados: this.dadosDoParceiro(l.dados, l.linha, jaExiste?.enderecos),
        alvoId: jaExiste?.id,
        resultado: r,
      })
      return r
    })
    return {
      linhas: resultado,
      itens,
      existentes: new Map(existentes.map((p) => [p.id, p as unknown as Obj])),
    }
  }

  /** E-mail e telefone da planilha viram o primeiro CONTATO: são colunas JSON no modelo, e
   *  deixá-los de fora faria o cliente importar uma base de parceiros com quem ninguém
   *  consegue falar. O endereço vira o primeiro ENDERECO (ver `enderecosDaImportacao`).
   *  `enderecosGravados`: os do parceiro que a linha vai atualizar. */
  private dadosDoParceiro(p: ParceiroImportado, linha: number, enderecosGravados?: unknown): Obj {
    const enderecos = p.endereco
      ? enderecosDaImportacao(p.endereco, enderecosGravados, linha)
      : undefined
    const contatos =
      p.email || p.telefone
        ? [
            {
              id: `imp_${Date.now()}_${linha}`,
              nome: p.razaoSocial,
              email: p.email ?? '',
              telefone: p.telefone ?? '',
              cargo: '',
              principal: true,
            },
          ]
        : undefined
    return {
      categoria: p.categoria,
      razaoSocial: p.razaoSocial,
      documento: p.documento || null,
      nomeFantasia: p.nomeFantasia ?? null,
      ie: p.ie ?? null,
      im: p.im ?? null,
      dataAbertura: p.dataAbertura ?? null,
      dataNascimento: p.dataNascimento ?? null,
      status: p.status,
      /* só quando a planilha traz: reimportar com o modelo antigo não apaga o gravado */
      ...(p.paisOrigem ? { paisOrigem: p.paisOrigem } : {}),
      ...(contatos ? { contatos } : {}),
      ...(enderecos ? { enderecos } : {}),
    }
  }

  /* ── contratos ─────────────────────────────────────────────────────────────── */

  private async confrontarContratos(
    linhas: LinhaAvaliada<ContratoImportado>[],
    organizationId: string,
    modo: ModoImport,
  ) {
    const numeros = linhas.map((l) => l.dados?.numero).filter((n): n is string => !!n)
    const docsParceiro = linhas
      .map((l) => l.dados?.documentoParceiro)
      .filter((d): d is string => !!d)

    const [existentes, parceiros] = await Promise.all([
      numeros.length
        ? this.prisma.contract.findMany({ where: { organizationId, numero: { in: numeros } } })
        : Promise.resolve([]),
      docsParceiro.length
        ? this.prisma.partner.findMany({
            where: { organizationId, documento: { in: docsParceiro }, arquivadoEm: null },
            select: { id: true, documento: true, razaoSocial: true },
          })
        : Promise.resolve([]),
    ])
    const porNumero = new Map(existentes.map((c) => [c.numero, c]))
    const porDocumento = new Map(parceiros.map((p) => [p.documento ?? '', p]))
    const itens: ItemDoLote[] = []

    const resultado: LinhaResultado[] = linhas.map((l) => {
      const identificacao = l.dados ? `${l.dados.numero} — ${l.dados.titulo}` : `linha ${l.linha}`
      if (!l.dados) return { linha: l.linha, acao: 'ERRO', identificacao, problemas: l.problemas }

      /* O vínculo é o que separa import útil de import inútil: contrato sem parceiro
         entra órfão e alguém vai ter que ligar os dois à mão depois, um por um. */
      const parceiro = porDocumento.get(l.dados.documentoParceiro)
      if (!parceiro) {
        return {
          linha: l.linha,
          acao: 'ERRO',
          identificacao,
          problemas: [
            {
              linha: l.linha,
              coluna: 'CNPJ/CPF do parceiro',
              mensagem: `Não existe parceiro cadastrado com o documento ${l.dados.documentoParceiro}. Importe os parceiros primeiro.`,
            },
          ],
        }
      }

      const jaExiste = porNumero.get(l.dados.numero)
      let r: LinhaResultado
      if (!jaExiste)
        r = {
          linha: l.linha,
          acao: 'CRIAR',
          identificacao,
          detalhe: `parceiro: ${parceiro.razaoSocial}`,
          problemas: [],
        }
      else if (modo === 'CRIAR_E_ATUALIZAR')
        r = {
          linha: l.linha,
          acao: 'ATUALIZAR',
          identificacao,
          detalhe: `número já usado por "${jaExiste.titulo}"`,
          problemas: [],
        }
      else
        return {
          linha: l.linha,
          acao: 'IGNORAR',
          identificacao,
          detalhe: `número já usado por "${jaExiste.titulo}"`,
          problemas: [],
        }
      if (jaExiste?.arquivadoEm) {
        r.acao = 'ERRO'
        r.problemas = [
          {
            linha: l.linha,
            mensagem: 'Este contrato está arquivado. Restaure-o antes de importar por cima.',
          },
        ]
        return r
      }
      itens.push({
        linha: l.linha,
        acao: r.acao as 'CRIAR' | 'ATUALIZAR',
        dados: this.dadosDoContrato(l.dados, parceiro, l.linha),
        alvoId: jaExiste?.id,
        resultado: r,
      })
      return r
    })
    return {
      linhas: resultado,
      itens,
      existentes: new Map(existentes.map((c) => [c.id, c as unknown as Obj])),
    }
  }

  private dadosDoContrato(
    c: ContratoImportado,
    parceiro: { id: string; razaoSocial: string; documento: string | null },
    linha: number,
  ): Obj {
    return {
      numero: c.numero,
      titulo: c.titulo,
      tipo: c.tipo ?? '',
      natureza: c.natureza ?? null,
      situacao: c.situacao,
      inicioVigencia: c.inicioVigencia ?? null,
      terminoVigencia: c.terminoVigencia ?? null,
      /* Sem término e sem indeterminado explícito, o contrato ficaria sem prazo nenhum
         e sumiria dos avisos. Planilha sem data de término quase sempre É contrato de
         prazo indeterminado — assumimos isso e mostramos na conferência. */
      prazoIndeterminado: !c.terminoVigencia,
      valorTotal: c.valorTotal,
      moeda: c.moeda,
      dataAssinatura: c.dataAssinatura ?? null,
      objeto: c.objeto ? [c.objeto] : [],
      observacoes: c.observacoes ?? null,
      partes: [
        {
          id: `imp_${Date.now()}_${linha}`,
          papel: 'CONTRATADO',
          ref_tipo: 'PARCEIRO',
          ref_id: parceiro.id,
          nome: parceiro.razaoSocial,
          documento: parceiro.documento ?? '',
        },
      ],
    }
  }

  private resumir(tipo: TipoImport, modo: ModoImport, linhas: LinhaResultado[]): ResultadoImport {
    const conta = (a: LinhaResultado['acao']) => linhas.filter((l) => l.acao === a).length
    return {
      tipo,
      modo,
      total: linhas.length,
      criar: conta('CRIAR'),
      atualizar: conta('ATUALIZAR'),
      ignorar: conta('IGNORAR'),
      erro: conta('ERRO'),
      linhas,
    }
  }

  /* ── gravação em lote ──────────────────────────────────────────────────────── */

  /** Aplica o que a conferência aprovou, como um LOTE auditado.
   *
   *  Linha com erro é PULADA, não aborta o lote: numa carga de mil contratos, três
   *  linhas com data errada não podem impedir as outras 997 de entrar — o usuário
   *  corrige as três e reimporta, e a chave natural evita duplicar o que já entrou.
   *  As linhas boas vão em pacotes, um pacote por transação; se o pacote falha, ele é
   *  refeito linha a linha para isolar quem falhou (e só ela vira ERRO). */
  async aplicar(
    tipo: TipoImport,
    linhas: Obj[],
    organizationId: string,
    modo: ModoImport,
    autor: Autor,
    arquivo: ArquivoEnviado,
  ): Promise<ResultadoImport> {
    const inicio = Date.now()
    const { resultado: previa, itens } = await this.planejar(tipo, linhas, organizationId, modo)

    const lote = await this.prisma.importacaoLote.create({
      data: {
        organizationId,
        tipo,
        modo,
        arquivoNome: arquivo.nome.slice(0, 255),
        arquivoSha256: arquivo.sha256,
        conteudoSha256: sha256DoConteudo(linhas),
        autor: autor.nome,
        autorId: autor.id ?? null,
        iniciadoEm: new Date(inicio),
      },
    })

    let criados = 0,
      atualizados = 0,
      falhas = 0
    const gravar = (db: Db, item: ItemDoLote) =>
      tipo === 'parceiros'
        ? this.gravarParceiro(db, item, organizationId, autor, lote.id)
        : this.gravarContrato(db, item, organizationId, autor, lote.id)
    const contar = (item: ItemDoLote) => {
      if (item.acao === 'CRIAR') criados++
      else atualizados++
    }

    for (const pacote of emPacotes(itens)) {
      try {
        await this.prisma.$transaction(
          async (tx) => {
            for (const item of pacote) await gravar(tx as unknown as Db, item)
          },
          { timeout: 60_000 },
        )
        pacote.forEach(contar)
      } catch {
        /* uma linha derrubou o pacote: refaz uma a uma, cada uma na sua transação */
        for (const item of pacote) {
          try {
            await this.prisma.$transaction(async (tx) => {
              await gravar(tx as unknown as Db, item)
            })
            contar(item)
          } catch (e) {
            falhas++
            item.resultado.acao = 'ERRO'
            const dup = conflitoDeDuplicado(
              e,
              String(item.dados.numero ?? item.dados.documento ?? ''),
            )
            // A tela mostra a frase do duplicado, da regra ou a genérica com a referência;
            // o texto do banco vai só para o log (S-43).
            const msg = dup
              ? (dup.getResponse() as { message: string }).message
              : fraseDoErro(e, requestIdAtual())
            item.resultado.problemas = [{ linha: item.linha, mensagem: `Falhou ao gravar: ${msg}` }]
            this.logger.error(`import ${tipo} linha ${item.linha}: ${String(e)}`)
          }
        }
      }
    }

    const final = this.resumir(tipo, modo, previa.linhas)
    await this.prisma.importacaoLote.update({
      where: { id: lote.id },
      data: {
        concluidoEm: new Date(),
        duracaoMs: Date.now() - inicio,
        total: final.total,
        criados,
        atualizados,
        ignorados: final.ignorar,
        erros: final.erro,
      },
    })
    this.logger.log(
      `import ${tipo} lote ${lote.id}: ${criados} criado(s), ${atualizados} atualizado(s), ${falhas} falha(s), por ${autor.nome}`,
    )
    return { ...final, aplicado: { criados, atualizados, falhas }, loteId: lote.id }
  }

  /* A trilha registra a ORIGEM: seis meses depois, "de onde veio este cadastro?" é a
     primeira pergunta quando um dado parece estranho. Registro, trilha e o antes/depois
     do lote vão juntos, na transação do pacote. */
  private async gravarParceiro(
    db: Db,
    item: ItemDoLote,
    organizationId: string,
    autor: Autor,
    loteId: string,
  ) {
    let antes: Obj | null = null
    let salvo: Obj & { id: string; updatedAt: Date }
    if (item.acao === 'ATUALIZAR' && item.alvoId) {
      const atual = await db.partner.findFirst({ where: { id: item.alvoId, organizationId } })
      if (!atual) throw new Error('o parceiro não existe mais')
      antes = fotografia(atual as unknown as Obj, CAMPOS_DO_PARCEIRO)
      salvo = (await db.partner.update({
        where: { id: item.alvoId },
        data: item.dados as never,
      })) as never
    } else {
      salvo = (await db.partner.create({
        data: { ...item.dados, organizationId } as never,
      })) as never
    }
    const depois = fotografia(salvo, CAMPOS_DO_PARCEIRO)
    await db.partnerAuditLog.create({
      data: {
        partnerId: salvo.id,
        user: autor.nome,
        userId: autor.id ?? null,
        event: antes ? 'ALTERADO' : 'EM_CADASTRAMENTO',
        motivo: antes
          ? 'Atualizado por importação de planilha'
          : 'Criado por importação de planilha',
        changes: mudancasDaImportacao(antes, depois, ROTULO_PARCEIRO) as never,
      },
    })
    await this.registrar(db, loteId, item, 'PARCEIRO', salvo, antes, depois)
  }

  private async gravarContrato(
    db: Db,
    item: ItemDoLote,
    organizationId: string,
    autor: Autor,
    loteId: string,
  ) {
    const dados = dinheiroParaGravar(item.dados)
    let antes: Obj | null = null
    let salvo: Obj & { id: string; updatedAt: Date }
    if (item.acao === 'ATUALIZAR' && item.alvoId) {
      const atual = await db.contract.findFirst({ where: { id: item.alvoId, organizationId } })
      if (!atual) throw new Error('o contrato não existe mais')
      antes = fotografia(atual as unknown as Obj, CAMPOS_DO_CONTRATO)
      salvo = (await db.contract.update({
        where: { id: item.alvoId },
        data: dados as never,
      })) as never
    } else {
      salvo = (await db.contract.create({ data: { ...dados, organizationId } as never })) as never
    }
    const depois = fotografia(salvo, CAMPOS_DO_CONTRATO)
    await db.contractAuditLog.create({
      data: {
        contractId: salvo.id,
        user: autor.nome,
        userId: autor.id ?? null,
        event: antes ? 'ATUALIZADO' : 'CRIADO',
        motivo: antes
          ? 'Atualizado por importação de planilha'
          : 'Criado por importação de planilha',
        changes: mudancasDaImportacao(antes, depois, ROTULO_CONTRATO) as never,
      },
    })
    await this.registrar(db, loteId, item, 'CONTRATO', salvo, antes, depois)
  }

  private registrar(
    db: Db,
    loteId: string,
    item: ItemDoLote,
    entidadeTipo: 'CONTRATO' | 'PARCEIRO',
    salvo: { id: string; updatedAt: Date },
    antes: Obj | null,
    depois: Obj,
  ) {
    return db.importacaoRegistro.create({
      data: {
        loteId,
        linha: item.linha,
        entidadeTipo,
        entidadeId: salvo.id,
        acao: item.acao,
        antes: antes as never,
        depois: depois as never,
        versaoDepois: salvo.updatedAt,
      },
    })
  }

  /* ── lotes e desfazer ──────────────────────────────────────────────────────── */

  /** Importações feitas (as mais recentes primeiro). */
  listarLotes(organizationId: string) {
    return this.prisma.importacaoLote.findMany({
      where: { organizationId },
      orderBy: { iniciadoEm: 'desc' },
      take: 50,
    })
  }

  /** Desfaz o lote: o que ele criou é ARQUIVADO (nada é apagado); o que ele atualizou volta
   *  ao "antes". Tudo numa transação: ou o lote inteiro volta, ou nada muda. Se algum
   *  registro foi alterado depois da importação, recusa (409) dizendo quais. */
  async desfazer(loteId: string, organizationId: string, autor: Autor) {
    const lote = await this.prisma.importacaoLote.findFirst({
      where: { id: loteId, organizationId },
    })
    if (!lote) throw new NotFoundException('Importação não encontrada')
    if (lote.desfeitoEm)
      throw new ConflictException(
        `Esta importação já foi desfeita por ${lote.desfeitoPor ?? 'alguém'} em ${lote.desfeitoEm.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`,
      )
    if (!lote.concluidoEm)
      throw new ConflictException(
        'Esta importação ainda está em andamento. Espere terminar para desfazer.',
      )

    const registros = (await this.prisma.importacaoRegistro.findMany({
      where: { loteId },
    })) as unknown as RegistroDoLote[]
    const ids = registros.map((r) => r.entidadeId)
    const ehContrato = lote.tipo === 'contratos'
    const atuais = new Map<string, { updatedAt: Date; arquivadoEm: Date | null }>()
    for (const pacote of emPacotes(ids, 1000)) {
      const rows = ehContrato
        ? await this.prisma.contract.findMany({
            where: { organizationId, id: { in: pacote } },
            select: { id: true, updatedAt: true, arquivadoEm: true },
          })
        : await this.prisma.partner.findMany({
            where: { organizationId, id: { in: pacote } },
            select: { id: true, updatedAt: true, arquivadoEm: true },
          })
      for (const r of rows) atuais.set(r.id, r)
    }
    const { desfazer, bloqueados } = planoDoDesfazer(registros, atuais)
    if (bloqueados.length) throw new ConflictException(fraseDosBloqueados(bloqueados))

    const agora = new Date()
    await this.prisma.$transaction(
      async (txBruto) => {
        const tx = txBruto as unknown as Db
        for (const r of desfazer) {
          const dados =
            r.acao === 'CRIAR'
              ? dadosDeArquivar({ nome: autor.nome, id: autor.id }, agora)
              : ehContrato
                ? dinheiroParaGravar(r.antes ?? {})
                : (r.antes ?? {})
          const onde = { id: r.entidadeId, organizationId, updatedAt: new Date(r.versaoDepois) }
          const feito = ehContrato
            ? await tx.contract.updateMany({ where: onde, data: dados as never })
            : await tx.partner.updateMany({ where: onde, data: dados as never })
          if (feito.count !== 1) throw new ConflictException(fraseDosBloqueados([r]))
          const changes =
            r.acao === 'CRIAR'
              ? mudancasDoArquivamento('ARQUIVADO', { arquivadoEm: null }, agora, {
                  nome: autor.nome,
                })
              : mudancasDaImportacao(
                  r.depois,
                  r.antes ?? {},
                  ehContrato ? ROTULO_CONTRATO : ROTULO_PARCEIRO,
                )
          const trilha = {
            user: autor.nome,
            userId: autor.id ?? null,
            event: 'IMPORTACAO_DESFEITA',
            motivo: `Importação de ${lote.iniciadoEm.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} (${lote.arquivoNome}) desfeita`,
            changes: changes as never,
          }
          if (ehContrato)
            await tx.contractAuditLog.create({ data: { contractId: r.entidadeId, ...trilha } })
          else await tx.partnerAuditLog.create({ data: { partnerId: r.entidadeId, ...trilha } })
        }
        await tx.importacaoLote.update({
          where: { id: loteId },
          data: { desfeitoEm: agora, desfeitoPor: autor.nome, desfeitoPorId: autor.id ?? null },
        })
      },
      { timeout: 120_000 },
    )

    this.logger.log(
      `import lote ${loteId} desfeito por ${autor.nome}: ${desfazer.length} registro(s)`,
    )
    return this.prisma.importacaoLote.findFirst({ where: { id: loteId } })
  }
}

/** O endereço da planilha vira o PRIMEIRO de `enderecos` — o principal, o único que a tela
 *  exige para ativar —, com o id no formato da tela (`e_<instante>_<n>`).
 *
 *  Na reimportação (CRIAR_E_ATUALIZAR), quando a planilha TRAZ endereço, ele substitui o
 *  principal gravado, mantendo o id dele (a tela e a trilha continuam vendo o mesmo item) e
 *  os demais endereços como estão. Quando a planilha NÃO traz, quem chama nem passa por aqui
 *  e o gravado fica intacto: uma coluna vazia não apaga o que foi cadastrado na tela. */
export function enderecosDaImportacao(
  endereco: EnderecoImportado,
  gravados: unknown,
  linha: number,
): Obj[] {
  const lista = Array.isArray(gravados) ? (gravados as Obj[]) : []
  const id = typeof lista[0]?.id === 'string' ? lista[0].id : `e_${Date.now()}_${linha}`
  return [{ id, ...endereco }, ...lista.slice(1)]
}
