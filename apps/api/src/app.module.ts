import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core'
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler'
import { AuthModule } from './auth/auth.module'
import { JwtAuthGuard } from './auth/jwt-auth.guard'
import { RolesGuard } from './auth/roles.guard'
import { TrocaDeSenhaGuard } from './auth/troca-de-senha.guard'
import { SegundoFatorGuard } from './auth/segundo-fator/segundo-fator.guard'
import { HealthController } from './health/health.controller'
import { DiagnosticoService } from './health/diagnostico.service'
import { PrismaService } from './prisma.service'
import { RequestLogMiddleware } from './observability/request-log.middleware'
import { MailSettingsService } from './notifications/mail-settings.service'
import { ProcessesModule } from './processes/processes.module'
import { OrganizationsModule } from './organizations/organizations.module'
import { InstancesModule } from './instances/instances.module'
import { PartnersModule } from './partners/partners.module'
import { LgpdModule } from './lgpd/lgpd.module'
import { ContractsModule } from './contracts/contracts.module'
import { SettingsModule } from './settings/settings.module'
import { OrganizationModule } from './organization/organization.module'
import { FilesModule } from './files/files.module'
import { DashboardModule } from './dashboard/dashboard.module'
import { UsersModule } from './users/users.module'
import { ImportModule } from './import/import.module'
import { ReportsModule } from './reports/reports.module'
import { NotificationsModule } from './notifications/notifications.module'
import { CatalogsModule } from './catalogs/catalogs.module'
import { ScreensModule } from './screens/screens.module'
import { CepModule } from './cep/cep.module'
import { CnpjModule } from './cnpj/cnpj.module'
import { WorkflowRolesModule } from './workflow-roles/workflow-roles.module'
import { RoleAssignmentsModule } from './role-assignments/role-assignments.module'
import { RealtimeModule } from './realtime/realtime.module'
import { RealtimeInterceptor } from './realtime/realtime.interceptor'
import { ErrosModule } from './erros/erros.module'

// Rede de segurança global contra abuso/força-bruta em toda a API. É intencionalmente
// generoso: o login já tem throttle por IP + lockout de conta; aqui o objetivo é só
// cortar rajadas anômalas. Como parte do tráfego chega pelo BFF (um IP só), o teto é
// alto por padrão. Ajustável por env (TTL em segundos, LIMIT em requisições).
const throttleTtl = Number(process.env.THROTTLE_TTL ?? 60)
const throttleLimit = Number(process.env.THROTTLE_LIMIT ?? 300)

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: throttleTtl * 1000, limit: throttleLimit }]),
    RealtimeModule,
    // Ponto único de erro (filtro global + tabela de erros): 4xx com a frase da regra,
    // 500 genérico com a referência.
    ErrosModule,
    AuthModule,
    OrganizationsModule,
    ProcessesModule,
    InstancesModule,
    LgpdModule,
    PartnersModule,
    ContractsModule,
    SettingsModule,
    OrganizationModule,
    FilesModule,
    DashboardModule,
    UsersModule,
    NotificationsModule,
    ImportModule,
    ReportsModule,
    CatalogsModule,
    ScreensModule,
    CepModule,
    CnpjModule,
    WorkflowRolesModule,
    RoleAssignmentsModule,
  ],
  controllers: [HealthController],
  providers: [
    // ThrottlerGuard antes do JwtAuthGuard: o teto vale mesmo para rotas públicas
    // (login/refresh) e para requisições não autenticadas.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // Depois da sessão: toda rota declara o acesso (@Public, @Autenticado, @Roles) e a
    // que não declara é recusada (auth/roles.guard.ts).
    { provide: APP_GUARD, useClass: RolesGuard },
    // Senha provisória: só deixa trocar a senha (auth/troca-de-senha.guard.ts).
    { provide: APP_GUARD, useClass: TrocaDeSenhaGuard },
    // Admin sem segundo fator: só o cadastra (auth/segundo-fator/segundo-fator.guard.ts, S-08).
    { provide: APP_GUARD, useClass: SegundoFatorGuard },
    // Tempo real: toda gravação bem-sucedida avisa os navegadores da organização.
    { provide: APP_INTERCEPTOR, useClass: RealtimeInterceptor },
    DiagnosticoService,
    MailSettingsService,
    PrismaService,
  ],
})
export class AppModule implements NestModule {
  /* Log de acesso em TODAS as rotas: o id de correlação precisa existir desde a
     primeira linha da requisição, senão o rastro começa pela metade. */
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestLogMiddleware).forRoutes('*')
  }
}
