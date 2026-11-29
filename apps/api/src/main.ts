import { NestFactory } from '@nestjs/core'
import { ValidationPipe } from '@nestjs/common'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import helmet from 'helmet'
import { json, urlencoded } from 'express'
import { AppModule } from './app.module'
import { assertJwtSecret } from './auth/secret'
import { conferirAmbiente } from './config/ambiente'
import { PrismaService } from './prisma.service'
import { assertMigrations } from './database/migrations-guard'
import { StructuredLogger } from './observability/structured-logger'
import { semCache } from './observability/sem-cache'
import { excecaoDeValidacao } from './erros/mensagens-de-validacao'
import { tokenAntesDoCorpo } from './http/token-antes-do-corpo'

async function bootstrap() {
  /* Fail-fast de AMBIENTE: todas as variáveis conferidas de uma vez, antes de qualquer
     módulo tentar usá-las (A-05, D-04). O .env já foi lido pelo ConfigModule.forRoot(),
     que roda quando o AppModule é importado. */
  conferirAmbiente()

  /* Logger próprio desde o create(): assim TODA linha — inclusive as que o Nest emite
     sozinho no boot e nos erros — sai no mesmo formato. Em produção, JSON de uma linha
     por evento, porque log de produção é lido por ferramenta, não por gente. */
  /* bodyParser: false para configurar os limites à mão logo abaixo — o padrão do
     Express (100 kB) inviabiliza o import de planilha. */
  const app = await NestFactory.create(AppModule, {
    logger: new StructuredLogger(),
    bodyParser: false,
  })

  /* Limite de corpo POR ROTA.
   *
   * O import envia a planilha inteira como JSON: 100 kB (padrão do Express) morre em
   * ~400 linhas de contrato, com um "413 Payload Too Large" que não explica nada — e o
   * teto anunciado pelo próprio import é de 5000 linhas. Era promessa falsa, encontrada
   * no teste de escala.
   *
   * O limite maior vale SÓ para /api/import: subir o teto global aumentaria de graça a
   * memória que uma requisição qualquer pode consumir. Esta rota é de admin e o volume
   * é esperado; as outras não têm por que receber megabytes.
   *
   * Ordem importa: o parser específico entra ANTES do geral, senão o geral consome o
   * corpo primeiro e o específico nunca é aplicado.
   *
   * S-35: no /api/import a assinatura do token é conferida ANTES do parser grande — sem
   * login, a requisição recebe 401 sem que os 12 MB sejam lidos. */
  app.use('/api/import', tokenAntesDoCorpo, json({ limit: '12mb' }))
  app.use(json({ limit: '1mb' }))
  app.use(urlencoded({ extended: true, limit: '1mb' }))

  // Fail-fast: não sobe com segredo de auth ausente/fraco em produção.
  // (Depois do create() para o ConfigModule já ter carregado o .env.)
  assertJwtSecret()

  // Fail-fast de SCHEMA: subir contra um banco atrasado faz a API quebrar na
  // primeira consulta que tocar a coluna nova — em produção, na frente do usuário.
  // Melhor não subir e dizer o comando que resolve.
  await assertMigrations(app.get(PrismaService))

  // Cabeçalhos de segurança (HSTS, no-sniff, sem framing, sem referrer vazando).
  // A API é JSON-only e serve o Swagger só fora de produção; a CSP restritiva do
  // helmet não atrapalha JSON e é afrouxada apenas quando os docs sobem (dev).
  const docsEnabled = process.env.NODE_ENV !== 'production'
  app.use(
    helmet({
      contentSecurityPolicy: docsEnabled ? false : undefined,
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  )

  // Dado de organização não fica em cache de navegador nem de proxy (E-03).
  app.use(semCache)

  app.setGlobalPrefix('api')

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      // Frases em português, sem o "must be a string" da biblioteca (F-01).
      exceptionFactory: excecaoDeValidacao,
    }),
  )

  // Sem CORS: o navegador nunca chama a API (só o servidor do Next, pelo BFF), então
  // nenhuma origem de navegador precisa de permissão para ler as respostas.

  // Swagger só fora de produção: em produção o mapa da API não deve ficar exposto.
  if (docsEnabled) {
    const config = new DocumentBuilder()
      .setTitle('Nxt API')
      .setDescription('API do Nxt — plataforma de processos BPMN com módulos dinâmicos')
      .setVersion('1.0')
      .addBearerAuth()
      .build()

    const document = SwaggerModule.createDocument(app, config)
    SwaggerModule.setup('api/docs', app, document)
  }

  // Só na própria máquina por padrão: a API não é publicada (o nginx publica só o
  // web) e o IP do cliente só é aceito vindo de loopback. HOST muda isso de propósito.
  const port = process.env.PORT || 3001
  const host = process.env.HOST || '127.0.0.1'
  await app.listen(port, host)
  console.log(`Nxt API rodando em http://${host}:${port}`)
  if (docsEnabled) console.log(`Swagger docs em http://${host}:${port}/api/docs`)
}

bootstrap()
