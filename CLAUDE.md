# Nxt

## Projeto

- **O que é:** sistema web de gestão de contratos (contratos, parceiros, aditivos, reajustes, lançamentos, avisos e workflows de aprovação), usado pelas equipes de contratos, jurídico e financeiro de cada organização cliente. Visão geral, estrutura e comandos: [README.md](README.md).
- **Stack:** TypeScript; Next.js 15 + React 19 com BFF (`apps/web`); NestJS 11 (`apps/api`); Prisma 6 + SQL Server; regras puras em `packages/*-core`; Vitest.
- **Como subir:** `npm run dev` (depois do passo a passo do README: `.env` a partir dos modelos, `npm run db:deploy`, seed).
- **Conferir antes de entregar:** `npm run type-check` · `npm run lint` · `npx vitest run` em cada pacote mexido (ou `npm test`) · `node tools/check-deploy-scripts.mjs` · `npm run build`.
- **Testes com banco:** banco local próprio (seed + `tools/seed-demo.mjs`), com `node tools/smoke/run-with-env.mjs <script>`; nunca o banco de homologação ou de produção.
- **Idioma:** respostas, comentários, mensagens de tela, documentos e **código novo** em português, exceto o que o framework impõe; nada existente é renomeado ([docs/convencoes.md](docs/convencoes.md)).

## Versões

O Nxt usa SemVer com um codinome por MAJOR (1 Ada, 2 Boole, 3 Codd…). As tags seguem o formato `v1.1.0-ada` e o histórico fica em `CHANGELOG.md`.

Antes de gerar, numerar ou publicar uma versão, leia **[docs/versionamento.md](docs/versionamento.md)**. Ele tem a ordem dos codinomes, quando subir cada número, o passo a passo e a regra de não enviar tags ou releases sem confirmação do PO.

## Estrutura

- Pastas por assunto do negócio: na API, um módulo Nest por assunto (`apps/api/src/<assunto>/`); no web, `components/<assunto>/`. Regras, serviço e teste de um assunto ficam juntos.
- Código que fala com o banco ou lê segredo fica na API ou em arquivo do web com `import 'server-only'`. Nada disso chega ao navegador. O navegador fala só com o BFF (`/bff/*`, `/api/auth/*`) — [decisão 001](docs/decisoes/001-bff-token-so-no-cookie.md).
- Regra de negócio e validação em função pura, com o teste ao lado. Se a tela e o servidor precisam dela, vai para um `packages/*-core` (ex.: CPF/CNPJ e numeração de contrato em `@nxt/contracts-core`).
- Use os módulos centrais: `PrismaService` (que já (de)serializa os campos JSON), os guards e decorators de `auth/`, o `ValidationPipe` com lista branca, `apiFetch`/`apiJson` no web, `AvisoCamposFaltantes`, `ConfirmDialog` e `NoticeDialog` para avisos (sem toast). Não crie um caminho paralelo.
- O que aparece em mais de um lugar (versão, variáveis de ambiente) tem uma fonte única: a versão nos `package.json` (todos iguais), as variáveis nos `.env.example`.
- Decisões de arquitetura em `docs/decisoes/`: leia antes de desfazer uma.

## Segurança

- Toda rota da API declara a permissão que exige (`@Roles('admin')`, rota autenticada ou `@Public()`). Rota pública diz que é pública.
- O servidor não confia na tela: DTO com só os campos que a operação pode alterar, cada valor validado.
- Toda consulta é escopada pelo `organizationId` do token (`@CurrentOrg()`), nunca do corpo. Em operação sobre o próprio usuário, o id vem da sessão (`@CurrentUser()`).
- Todo valor vai ao banco como parâmetro (Prisma). Nome de coluna ou ordenação dinâmicos passam por lista de permitidos (ex.: `SORT_FIELD`, `COLUNAS_DA_LEITURA_LEVE`).
- Conteúdo de usuário entra na página só como texto; sem `dangerouslySetInnerHTML` com dado do usuário.
- Anexo é conferido pelo conteúdo, com limite de tamanho; download só da organização dona e com `Content-Type` de lista permitida.
- Redirecionamento com destino vindo de fora aceita só caminho interno.
- Erro inesperado: frase genérica com código de referência para o usuário; detalhe só no log (com `requestId`).
- Senha só com `scrypt` e sal; mesma resposta para usuário inexistente e senha errada.
- Sessão: refresh opaco, só o hash no banco, cookie `httpOnly`, `SameSite` e `Secure` em produção.

## Banco de dados

- Mudança de esquema só por migração numerada em `packages/database/prisma/migrations/`, em transação, que possa rodar duas vezes sem mudar nada. Migração publicada não se edita.
- Integridade no banco: chave primária, estrangeira e restrições com nomes padronizados; índice para o que se filtra.
- Dinheiro em decimal de precisão fixa; dentro de JSON, como texto decimal. Nunca `float`.
- Operações que valem juntas rodam numa transação; a trilha de auditoria é gravada na mesma transação da alteração e não se altera nem se apaga ([decisão 003](docs/decisoes/003-exclusao-logica-e-trilha-imutavel.md)).
- Campo novo em JSON (`String @db.NVarChar(Max)` com `// [JSON]`) entra em `JSON_FIELDS` do `prisma.service.ts`.
- Listas grandes paginadas no servidor, com teto de página e desempate por `id` em toda ordenação.

## Código

- Tipagem estrita. Sem `any` e sem desligar regra de lint sem um comentário que diga o motivo.
- Comentário explica o porquê e a origem da decisão (data, PO, item da análise); não repete o código.
- Recusa esperada usa a exceção do Nest com o status certo (`BadRequestException`, `NotFoundException`, `ForbiddenException`…). Não engula erro em silêncio.
- Mensagem para o usuário diz o que aconteceu e o que fazer, sem termo técnico.
- Dado pessoal só aparece para quem tem permissão, em todas as saídas: tela, exportação, filtro e histórico.
- Formulário: campo dentro de `Field` (rótulo ligado e `aria-invalid`), foco no primeiro erro (`focarPrimeiroErro`), botão só com ícone com `aria-label`. Cores novas entram no teste de contraste.

## Testes

- Regra nova ou alterada vem com teste unitário. Defeito corrigido vem com o teste que o reproduz. Nenhum teste existente é apagado para a entrega passar.
- O que depende do banco é testado contra banco real (smokes em `tools/smoke/`), inclusive o caminho de falha.
- Roteiro de teste cria os próprios dados e apaga só o que criou, pelo identificador exato.
- Antes de dizer que terminou, rode os comandos de conferência e informe o resultado de cada um. Diga também o que não foi testado.

## Entrega

- Trabalhe em branch própria; nada direto no `master`. Uma entrega por assunto. Commit em português: `tipo(escopo): o quê (itens)`.
- Só faça commit, push, PR, tag ou release quando for pedido.
- Mudança que afeta instalação, dados ou comportamento entra no `CHANGELOG.md` (para quem usa) e na nota técnica `docs/versoes/X.Y.Z.md` (para quem instala: o que muda, dados, como atualizar, o que conferir, limitações).
- A versão é instalada e validada na homologação antes de ser publicada ([docs/versionamento.md](docs/versionamento.md)).

## Nunca faça

- Nunca escreva senha, chave, token ou endereço de conexão em código, teste, documento, mensagem de commit ou resposta.
- Nunca leia nem mostre o conteúdo de `.env` / `.env.local` / `api.env`. Use os modelos `.env.example`.
- Nunca registre em log ou na trilha de auditoria senha, hash, token ou segredo.
- Nunca monte consulta concatenando entrada de usuário.
- Nunca crie rota da API sem declarar a permissão.
- Nunca desligue uma verificação, um teste ou uma regra de lint para a entrega passar. Corrija a causa ou pare e avise.
- Nunca altere o esquema do banco fora de uma migração, nem edite uma migração já publicada.
- Nunca rode comando destrutivo (apagar dados, recriar banco, `git push --force`, `npm audit fix --force`) sem confirmação explícita.
- Nunca use o banco de homologação ou de produção em teste automático, nem dado pessoal real em exemplo.
- Nunca apague em teste por padrão amplo (`LIKE`, faixa de ids, prefixo). Apague só o que o teste criou.
- Nunca teste a segurança de um ambiente que não seja o local sem autorização por escrito.
- Nunca adicione dependência sem dizer por que ela é necessária e sem conferir se tem vulnerabilidade conhecida.
- Nunca envie tag ou release sem confirmação do PO.
- Nunca afirme que algo funciona sem ter executado. Se não deu para testar, diga.

## Antes de produção

Confira o sistema com o `CHECKLIST-DE-QUALIDADE` do padrão e com o checklist do [SECURITY.md](SECURITY.md). Item obrigatório pendente impede a publicação, a não ser que a exceção esteja registrada em "Riscos residuais" do `SECURITY.md`, com o risco e quem aceitou.
