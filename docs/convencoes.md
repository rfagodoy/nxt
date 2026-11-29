# Convenções do Nxt

Como o código do Nxt se organiza e se nomeia. Vale para todo código **novo**; o que já existe fica como está (decisão do PO de 29/11/2026, item A-08 da análise de aderência). Quando esta página e o código discordarem, o código manda, e esta página é corrigida.

## Idioma

- **Português no código novo**: nomes de função, variável, tipo, arquivo, pasta, teste e comentário. Exemplos: `focarPrimeiroErro`, `tamanhoDaPagina`, `ordem-da-lista.ts`.
- **Exceções**, por imposição do framework ou de um nome que já existe:
  - decorators e convenções do NestJS: `@Controller`, `@Injectable`, `*.module.ts`, `*.controller.ts`, `*.service.ts`, `dto/`;
  - convenções do Next.js: `page.tsx`, `layout.tsx`, `route.ts`, `GET`/`POST`, `middleware.ts`;
  - models, campos e enums do Prisma que já existem (`Contract`, `Partner`, `organizationId`, `status: 'ACTIVE'`);
  - nomes de bibliotecas, protocolos e cabeçalhos (`requestId`, `x-forwarded-for`).
- **Nada existente é renomeado** só para trocar o idioma. Renomear junto com uma mudança de comportamento é aceitável quando o arquivo já vai ser reescrito.
- Mensagens para quem usa: português, sem termo técnico, dizendo o que aconteceu e o que fazer.

## Pastas

| Onde | O que fica |
|---|---|
| `apps/api/src/<assunto>/` | Um módulo Nest por assunto (`contracts`, `partners`, `instances`…): `*.module.ts`, `*.controller.ts`, `*.service.ts`, `dto/`, e as regras puras do assunto com o teste ao lado |
| `apps/web/src/app/` | Rotas do Next (App Router). `(app)/` são as telas com login; `(auth)/` as de entrada; `api/` e `bff/` os route handlers do servidor do web |
| `apps/web/src/components/<assunto>/` | Componentes React por assunto. `ui/` são as peças genéricas (botão, diálogo, seleção); `forms/` o que todo formulário usa |
| `apps/web/src/lib/` | Funções do web (regras de tela, formatação, chamadas ao BFF). Arquivos com `import 'server-only'` não chegam ao navegador |
| `apps/web/src/hooks/` | Hooks React (`use-*.ts`) |
| `packages/*-core/` | Regra de negócio **pura**, usada pela tela e pelo servidor: `contracts-core` (contrato, CPF/CNPJ, numeração), `workflow-core` (motor), `screens-core` (Telas). Sem React, sem Prisma, sem relógio implícito |
| `packages/database/` | `schema.prisma`, migrações e seeds |
| `packages/types/` | Tipos compartilhados |
| `tools/` | Scripts de desenvolvimento e de CI (`check-*.mjs`, `smoke/`) |
| `deploy/` | Instaladores, serviços, nginx e backup |
| `docs/` | Documentação; `docs/decisoes/` (decisões), `docs/versoes/` (notas técnicas), `docs/seguranca/` (relatórios), `docs/superpowers/` (specs e planos) |

Regra que decide o lugar: se a tela e o servidor precisam da mesma regra, ela vai para um `*-core` (exemplo: a validação de CPF/CNPJ, que antes tinha uma cópia em cada lado).

## Arquivos e sufixos

| Sufixo | Uso |
|---|---|
| `*.test.ts` | Teste Vitest, **ao lado** do arquivo testado (nos `*-core`, em `test/`) |
| `*.dto.ts` | Corpo de requisição validado pelo `ValidationPipe` (lista branca) |
| `*.controller.ts` / `*.service.ts` / `*.module.ts` | NestJS |
| `use-*.ts` | Hook React |
| `*.mjs` em `tools/` | Script Node sem build |
| `.ps1` (com BOM UTF-8) / `.sh` (com LF) | Scripts de implantação — conferidos por `tools/check-deploy-scripts.mjs` |

Nomes de arquivo em minúsculas, com hífen: `consulta-da-listagem.ts`, `aviso-campos-faltantes.tsx`.

## Código

- Função de regra é pura e recebe o que precisa por parâmetro (inclusive "hoje"); o service orquestra banco e chama a regra.
- Comentário explica o **porquê** e a origem da decisão (data, PO, item da análise), não o que a linha faz.
- Tipagem estrita; `any` e desligar regra de lint só com comentário dizendo o motivo.
- Toda consulta da API é escopada pelo `organizationId` do token, nunca do corpo do pedido.
- Lista paginada no servidor, com teto de página e **desempate por `id`** em toda ordenação.

## Banco de dados

| O quê | Padrão | Exemplo |
|---|---|---|
| Model Prisma | PascalCase, em inglês nos que já existem | `Contract`, `ProcessInstance` |
| Tabela | `@@map` em snake_case, plural | `contracts`, `process_instances` |
| Campo | camelCase | `organizationId`, `terminoVigencia` |
| JSON | `String @db.NVarChar(Max)` com o comentário `// [JSON]`, (de)serializado pelo `prisma.service.ts` | `aditivos`, `partes` |
| Migração | pasta `AAAAMMDDHHMMSS_nome_em_snake_case`, em transação, idempotente | `20261123140000_codigo_das_telas` |

Mudança de esquema só por migração; migração publicada não se edita. Ver [docs/decisoes/002-sql-server-json-em-texto.md](decisoes/002-sql-server-json-em-texto.md).

## Avisos ao usuário (padrão único, item F-06)

O Nxt **não usa toast**. Um aviso que some sozinho no canto da tela some antes de a pessoa ler, e não é anunciado de forma confiável pelo leitor de tela.

| Situação | Componente |
|---|---|
| Campo obrigatório faltando ao salvar | `AvisoCamposFaltantes` (`components/forms/aviso-campos-faltantes.tsx`), no topo do formulário, com `role="alert"`, e foco no primeiro campo que falta (`focarPrimeiroErro`, `lib/foco-no-erro.ts`) |
| Erro de gravação ou de regra | Caixa de erro **inline** perto de onde a pessoa está, com `role="alert"`, dizendo o que aconteceu e o que fazer |
| Confirmar ação com consequência (arquivar, cancelar, sair sem salvar) | `ConfirmDialog` (`components/ui/confirm-dialog.tsx`); `tone="danger"` para ação destrutiva |
| Informar algo que exige leitura | `NoticeDialog` (mesmo arquivo) |
| Gravação automática | `save-status.tsx` (indicador "Salvando…/Salvo") |

`confirm()` e `alert()` do navegador não são usados. O teste `lib/varredura-acessibilidade.test.ts` reprova a volta de uma biblioteca de toast.

## Acessibilidade

- `lang="pt-BR"` no `<html>`.
- Campo de formulário dentro de `Field` (`contract-fields.tsx`, `partner-fields.tsx`): o rótulo é ligado ao controle e o campo que falta ganha `aria-invalid="true"`.
- Botão só com ícone leva `aria-label` com verbo e objeto ("Remover sócio", "Fechar"). O teste de varredura reprova botão novo sem nome.
- Contraste AA (4,5:1) nos 8 temas, conferido por `lib/contraste.test.ts`. Cor nova de texto ou de fundo entra nesse teste.

## Commits, branches e versões

- Uma branch por assunto; nada direto no `master`. Mensagem de commit em português, no formato `tipo(escopo): o quê (itens)`, com `tipo` entre `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `chore`.
- Versão e CHANGELOG: [docs/versionamento.md](versionamento.md).
