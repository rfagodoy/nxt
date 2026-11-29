import { Global, Module } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { PermissaoDadosPessoaisService } from './permissao-dados-pessoais.service'
import { RegistroLgpdService } from './registro-lgpd.service'
import { LgpdUsuariosService } from './lgpd-usuarios.service'
import { LgpdController } from './lgpd.controller'

/** LGPD (Etapa 6): permissão de dados pessoais, registro, retenção e titular. Global
 *  para os módulos de cadastro perguntarem "pode ver?" sem importar nada. */
@Global()
@Module({
  controllers: [LgpdController],
  providers: [PermissaoDadosPessoaisService, RegistroLgpdService, LgpdUsuariosService, PrismaService],
  exports: [PermissaoDadosPessoaisService, RegistroLgpdService],
})
export class LgpdModule {}
