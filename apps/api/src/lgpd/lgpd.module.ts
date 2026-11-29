import { Global, Module } from '@nestjs/common'
import { PrismaService } from '../prisma.service'
import { PermissaoDadosPessoaisService } from './permissao-dados-pessoais.service'

/** LGPD (Etapa 6): permissão de dados pessoais, registro, retenção e titular. Global
 *  para os módulos de cadastro perguntarem "pode ver?" sem importar nada. */
@Global()
@Module({
  providers: [PermissaoDadosPessoaisService, PrismaService],
  exports: [PermissaoDadosPessoaisService],
})
export class LgpdModule {}
