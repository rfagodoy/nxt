import { Controller, Get, Query, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentOrg } from '../auth/current-org.decorator'
import { Roles } from '../auth/roles.decorator'
import { RolesGuard } from '../auth/roles.guard'
import { RegistroDeErrosService } from './registro-de-erros.service'

/* Tela Sistema › Erros: o admin procura pelo código de referência que o usuário leu na
   tela e vê o que aconteceu, sem precisar de acesso ao servidor. Só a organização dele. */
@ApiTags('erros')
@ApiBearerAuth()
@Controller('erros')
export class ErrosController {
  constructor(private readonly registro: RegistroDeErrosService) {}

  @Get()
  @Roles('admin')
  @UseGuards(RolesGuard)
  @ApiOperation({
    summary: 'Erros inesperados registrados na organização, mais novos primeiro — admin',
  })
  listar(
    @CurrentOrg() org: string,
    @Query('referencia') referencia?: string,
    @Query('pagina') pagina?: string,
    @Query('porPagina') porPagina?: string,
  ) {
    return this.registro.listar(org, {
      referencia,
      pagina: Number(pagina) || 1,
      porPagina: Number(porPagina) || 50,
    })
  }
}
