import { Module } from '@nestjs/common'
import { APP_FILTER } from '@nestjs/core'
import { PrismaService } from '../prisma.service'
import { ErrosController } from './erros.controller'
import { FiltroGlobalDeErros, GUARDA_DE_ERROS } from './filtro-global'
import { RegistroDeErrosService } from './registro-de-erros.service'

/* Ponto único de erro da API: o filtro global (APP_FILTER) e a tabela onde o erro
   inesperado fica para o admin consultar. O filtro mora aqui, e não no AppModule, para
   enxergar a guarda sem que o AppModule precise saber dela. */
@Module({
  controllers: [ErrosController],
  providers: [
    PrismaService,
    RegistroDeErrosService,
    { provide: GUARDA_DE_ERROS, useExisting: RegistroDeErrosService },
    { provide: APP_FILTER, useClass: FiltroGlobalDeErros },
  ],
})
export class ErrosModule {}
