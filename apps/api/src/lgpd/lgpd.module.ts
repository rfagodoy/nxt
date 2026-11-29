import { Global, Module } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { PermissaoDadosPessoaisService } from './permissao-dados-pessoais.service'
import { RegistroLgpdService } from './registro-lgpd.service'
import { LgpdUsuariosService } from './lgpd-usuarios.service'
import { LgpdController } from './lgpd.controller'
import { RetencaoService } from './retencao.service'
import { RetencaoAgendadorService } from './retencao-agendador.service'
import { TitularService } from './titular.service'

/** LGPD (Etapa 6): permissão de dados pessoais, registro, retenção e titular. Global
 *  para os módulos de cadastro perguntarem "pode ver?" sem importar nada. */
@Global()
@Module({
  controllers: [LgpdController],
  providers: [
    PermissaoDadosPessoaisService,
    RegistroLgpdService,
    LgpdUsuariosService,
    RetencaoService,
    RetencaoAgendadorService,
    TitularService,
    PrismaService,
  ],
  exports: [PermissaoDadosPessoaisService, RegistroLgpdService],
})
export class LgpdModule {}
