import { Module } from '@nestjs/common'
import { NotificationsController } from './notifications.controller'
import { NotificationsService } from './notifications.service'
import { ContractSchedulerService } from './contract-scheduler.service'
import { WorkflowNotifierService } from './workflow-notifier.service'
import { MailerService } from './mailer.service'
import { MailSettingsService } from './mail-settings.service'
import { MailDigestService } from './mail-digest.service'
import { ContractAlertsMailService } from './contract-alerts-mail.service'
import { SettingsModule } from '../settings/settings.module'
import { ContractsModule } from '../contracts/contracts.module'
import { FilesModule } from '../files/files.module'
import { PrismaService } from '../prisma.service'

@Module({
  imports: [SettingsModule, ContractsModule, FilesModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    ContractSchedulerService,
    WorkflowNotifierService,
    MailerService,
    MailSettingsService,
    MailDigestService,
    ContractAlertsMailService,
    PrismaService,
  ],
  // o motor de workflow (InstancesModule) emite avisos por aqui; o agendador dele
  // também roda o expurgo do histórico (NotificationsService.purgeOld)
  // MailerService sai daqui para o AuthModule usar na recuperação de senha.
  exports: [WorkflowNotifierService, NotificationsService, MailerService],
})
export class NotificationsModule {}
