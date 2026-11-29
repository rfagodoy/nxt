import { Module } from '@nestjs/common'
import { ImportController } from './import.controller'
import { ImportService } from './import.service'
import { PrismaService } from '../prisma.service'
import { ScreensModule } from '../screens/screens.module'

/* ScreensModule: a conferência da tela padrão vale também na importação (S-22). */
@Module({
  imports: [ScreensModule],
  controllers: [ImportController],
  providers: [ImportService, PrismaService],
})
export class ImportModule {}
