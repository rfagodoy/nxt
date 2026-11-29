import { BadRequestException, Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common'
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger'
import { ImportService, MAX_LINHAS, type ModoImport } from './import.service'
import { colunasDe, type TipoImport } from './import-core'
import { ehSha256 } from './lote-de-importacao'
import { CurrentOrg } from '../auth/current-org.decorator'
import { CurrentUser, CurrentUserData } from '../auth/current-user.decorator'
import { Roles } from '../auth/roles.decorator'
import { RolesGuard } from '../auth/roles.guard'

interface CorpoImport {
  linhas: Record<string, unknown>[]
  modo?: ModoImport
  /** O arquivo enviado: nome e SHA-256 dos bytes, calculado na tela (L-09). */
  arquivo?: { nome?: unknown; sha256?: unknown }
}

@ApiTags('import')
@ApiBearerAuth()
@Controller('import')
export class ImportController {
  constructor(private readonly svc: ImportService) {}

  /** Colunas esperadas — alimenta o modelo baixável e o mapeamento na tela. */
  @Get(':tipo/colunas')
  @Roles('admin')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Colunas esperadas na planilha — admin' })
  colunas(@Param('tipo') tipo: string) {
    return colunasDe(this.tipoValido(tipo))
  }

  /** Confere sem gravar nada. */
  @Post(':tipo/conferir')
  @Roles('admin')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Confere a planilha e diz o que aconteceria, sem gravar — admin' })
  conferir(@Param('tipo') tipo: string, @Body() body: CorpoImport, @CurrentOrg() org: string) {
    return this.svc.avaliar(
      this.tipoValido(tipo),
      this.linhasValidas(body),
      org,
      body.modo ?? 'CRIAR',
    )
  }

  /** Grava. Só depois de conferir — a tela obriga, e aqui a conferência roda de novo:
   *  entre uma etapa e outra o banco pode ter mudado, e o que vale é o estado de agora. */
  @Post(':tipo/aplicar')
  @Roles('admin')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Importa de verdade — admin' })
  aplicar(
    @Param('tipo') tipo: string,
    @Body() body: CorpoImport,
    @CurrentOrg() org: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.svc.aplicar(
      this.tipoValido(tipo),
      this.linhasValidas(body),
      org,
      body.modo ?? 'CRIAR',
      this.autor(user),
      this.arquivoValido(body),
    )
  }

  /** Importações feitas, para conferir e desfazer. */
  @Get('lotes')
  @Roles('admin')
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Importações feitas (lotes) — admin' })
  lotes(@CurrentOrg() org: string) {
    return this.svc.listarLotes(org)
  }

  /** Desfaz um lote: o que ele criou é arquivado, o que atualizou volta ao "antes". */
  @Post('lotes/:id/desfazer')
  @Roles('admin')
  @UseGuards(RolesGuard)
  @ApiOperation({
    summary:
      'Desfaz uma importação (arquiva o que criou, devolve o antes do que atualizou) — admin',
  })
  desfazer(
    @Param('id') id: string,
    @CurrentOrg() org: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.svc.desfazer(id, org, this.autor(user))
  }

  private autor(user: CurrentUserData) {
    return { nome: user.name ?? user.email ?? 'Usuário do sistema', id: user.sub }
  }

  private arquivoValido(body: CorpoImport): { nome: string; sha256: string } {
    const nome = typeof body?.arquivo?.nome === 'string' ? body.arquivo.nome.trim() : ''
    const sha256 =
      typeof body?.arquivo?.sha256 === 'string' ? body.arquivo.sha256.toLowerCase() : ''
    if (!nome || !ehSha256(sha256))
      throw new BadRequestException(
        'Envie o nome e o resumo (SHA-256) do arquivo importado. Recarregue a tela e importe de novo.',
      )
    return { nome, sha256 }
  }

  private tipoValido(tipo: string): TipoImport {
    if (tipo === 'parceiros' || tipo === 'contratos') return tipo
    throw new BadRequestException('Tipo de importação inválido. Use "parceiros" ou "contratos".')
  }

  private linhasValidas(body: CorpoImport): Record<string, unknown>[] {
    if (!Array.isArray(body?.linhas)) throw new BadRequestException('Envie as linhas da planilha.')
    if (body.linhas.length > MAX_LINHAS) {
      throw new BadRequestException(
        `A planilha tem ${body.linhas.length} linhas e o limite por importação é ${MAX_LINHAS}. ` +
          'Divida em partes — assim um erro de mapeamento aparece cedo, e não depois de milhares de linhas.',
      )
    }
    return body.linhas
  }
}
