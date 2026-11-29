# Rotas e permissões da API

> Arquivo **gerado** a partir dos decorators dos controllers (`@Public`, `@Autenticado`, `@Roles`).
> Não edite à mão: rode `node tools/rotas-e-permissoes.mjs --gerar`. O teste
> `apps/api/src/auth/catalogo-de-rotas.test.ts` reprova quando este arquivo fica desatualizado.

Regras gerais:

- Toda rota declara o acesso. A que não declara é recusada pelo servidor (403).
- Toda rota não pública exige sessão válida, conferida no banco a cada requisição.
- Com senha provisória, só as rotas marcadas com "sim" na coluna "Com senha provisória" funcionam; as demais respondem 403 com `codigo: TROCA_DE_SENHA_OBRIGATORIA`.
- Administrador que ainda não cadastrou o segundo fator (com `AUTH_MFA_ADMIN_OBRIGATORIO` ligada) só usa as rotas marcadas com "sim" na coluna "Admin sem segundo fator"; as demais respondem 403 com `codigo: SEGUNDO_FATOR_OBRIGATORIO`.
- A organização sai sempre da sessão, nunca do pedido.

Total: 149 rotas.

## AuthController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| POST | `/api/auth/change-password` | Qualquer usuário autenticado | sim | sim |
| POST | `/api/auth/forgot-password` | Pública (sem sessão) | sim | sim |
| POST | `/api/auth/login` | Pública (sem sessão) | sim | sim |
| POST | `/api/auth/login/segundo-fator` | Pública (sem sessão) | sim | sim |
| POST | `/api/auth/logout` | Pública (sem sessão) | sim | sim |
| GET | `/api/auth/me` | Qualquer usuário autenticado | sim | sim |
| POST | `/api/auth/refresh` | Pública (sem sessão) | sim | sim |
| POST | `/api/auth/reset-password` | Pública (sem sessão) | sim | sim |

## CatalogsController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/cnae` | Qualquer usuário autenticado | não | não |
| GET | `/api/cnae/all` | Qualquer usuário autenticado | não | não |
| GET | `/api/cnae/by-codes` | Qualquer usuário autenticado | não | não |
| GET | `/api/natureza-juridica` | Qualquer usuário autenticado | não | não |

## CepController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/cep/:cep` | Qualquer usuário autenticado | não | não |

## CnpjController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/cnpj/:cnpj` | Qualquer usuário autenticado | não | não |

## ContractsController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/contracts` | Qualquer usuário autenticado | não | não |
| POST | `/api/contracts` | Qualquer usuário autenticado | não | não |
| GET | `/api/contracts/:id` | Qualquer usuário autenticado | não | não |
| PATCH | `/api/contracts/:id` | Qualquer usuário autenticado | não | não |
| POST | `/api/contracts/:id/arquivar` | Só administrador | não | não |
| GET | `/api/contracts/:id/audit` | Qualquer usuário autenticado | não | não |
| POST | `/api/contracts/:id/restaurar` | Só administrador | não | não |
| GET | `/api/contracts/indices/bcb` | Qualquer usuário autenticado | não | não |
| POST | `/api/contracts/query` | Qualquer usuário autenticado | não | não |

## DashboardController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/dashboard/summary` | Qualquer usuário autenticado | não | não |

## ErrosController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/erros` | Só administrador | não | não |

## FilesController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| POST | `/api/files` | Qualquer usuário autenticado | não | não |
| DELETE | `/api/files/:key` | Qualquer usuário autenticado | não | não |
| GET | `/api/files/:key` | Qualquer usuário autenticado | não | não |

## GroupCompaniesController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/group-companies` | Qualquer usuário autenticado | não | não |
| POST | `/api/group-companies` | Só administrador | não | não |
| DELETE | `/api/group-companies/:id` | Só administrador | não | não |
| GET | `/api/group-companies/:id` | Qualquer usuário autenticado | não | não |
| PATCH | `/api/group-companies/:id` | Só administrador | não | não |

## HealthController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/health` | Pública (sem sessão) | sim | sim |
| GET | `/api/health/diagnostico` | Só administrador | não | não |
| GET | `/api/health/ready` | Pública (sem sessão) | sim | sim |

## ImportController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| POST | `/api/import/:tipo/aplicar` | Só administrador | não | não |
| GET | `/api/import/:tipo/colunas` | Só administrador | não | não |
| POST | `/api/import/:tipo/conferir` | Só administrador | não | não |
| GET | `/api/import/lotes` | Só administrador | não | não |
| POST | `/api/import/lotes/:id/desfazer` | Só administrador | não | não |

## InstancesController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/instances` | Só administrador | não | não |
| POST | `/api/instances` | Qualquer usuário autenticado | não | não |
| GET | `/api/instances/:id` | Qualquer usuário autenticado | não | não |
| PATCH | `/api/instances/:id/cancel` | Qualquer usuário autenticado | não | não |
| GET | `/api/instances/:id/cancel-preview` | Qualquer usuário autenticado | não | não |
| POST | `/api/instances/:id/retry` | Só administrador | não | não |
| PATCH | `/api/instances/:id/uncancel` | Qualquer usuário autenticado | não | não |
| POST | `/api/instances/executor-pessoas` | Só administrador | não | não |
| POST | `/api/instances/executor-preview` | Só administrador | não | não |
| GET | `/api/instances/metrics` | Só administrador | não | não |
| POST | `/api/instances/sweep-overdue` | Só administrador | não | não |
| GET | `/api/instances/tasks` | Qualquer usuário autenticado | não | não |
| PATCH | `/api/instances/tasks/:taskId/assign` | Qualquer usuário autenticado | não | não |
| PATCH | `/api/instances/tasks/:taskId/complete` | Qualquer usuário autenticado | não | não |
| GET | `/api/instances/tasks/:taskId/delegate-candidates` | Qualquer usuário autenticado | não | não |
| GET | `/api/instances/tasks/:taskId/delegate-candidates/all` | Qualquer usuário autenticado | não | não |
| PATCH | `/api/instances/tasks/:taskId/entity` | Qualquer usuário autenticado | não | não |
| GET | `/api/instances/tasks/:taskId/restricao-de-partes` | Qualquer usuário autenticado | não | não |
| POST | `/api/instances/tasks/:taskId/return` | Qualquer usuário autenticado | não | não |
| GET | `/api/instances/tasks/:taskId/return-targets` | Qualquer usuário autenticado | não | não |
| POST | `/api/instances/transfer` | Só administrador | não | não |
| GET | `/api/instances/transfer-preview` | Só administrador | não | não |

## LgpdController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/lgpd/registros` | Só administrador | não | não |
| GET | `/api/lgpd/retencao` | Só administrador | não | não |
| PUT | `/api/lgpd/retencao` | Só administrador | não | não |
| POST | `/api/lgpd/retencao/executar` | Só administrador | não | não |
| POST | `/api/lgpd/titular/parceiros/:id/anonimizacao` | Só administrador | não | não |
| POST | `/api/lgpd/titular/parceiros/:id/correcao` | Só administrador | não | não |
| POST | `/api/lgpd/titular/parceiros/:id/exportacao` | Só administrador | não | não |
| PATCH | `/api/lgpd/usuarios/:id/dados-pessoais` | Só administrador | não | não |

## NotificationsController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/notifications` | Qualquer usuário autenticado | não | não |
| POST | `/api/notifications/:id/read` | Qualquer usuário autenticado | não | não |
| DELETE | `/api/notifications/email-config` | Só administrador | não | não |
| GET | `/api/notifications/email-config` | Só administrador | não | não |
| PUT | `/api/notifications/email-config` | Só administrador | não | não |
| POST | `/api/notifications/email-digest` | Só administrador | não | não |
| GET | `/api/notifications/email-recipients-check` | Só administrador | não | não |
| POST | `/api/notifications/email-test` | Só administrador | não | não |
| POST | `/api/notifications/email-verify` | Só administrador | não | não |
| GET | `/api/notifications/history` | Qualquer usuário autenticado | não | não |
| POST | `/api/notifications/read-all` | Qualquer usuário autenticado | não | não |
| POST | `/api/notifications/run` | Só administrador | não | não |
| POST | `/api/notifications/sweep-orfaos` | Só administrador | não | não |

## OrgUnitsController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/org-units` | Qualquer usuário autenticado | não | não |
| POST | `/api/org-units` | Só administrador | não | não |
| DELETE | `/api/org-units/:id` | Só administrador | não | não |
| GET | `/api/org-units/:id` | Qualquer usuário autenticado | não | não |
| PATCH | `/api/org-units/:id` | Só administrador | não | não |
| GET | `/api/org-units/:id/move-targets` | Qualquer usuário autenticado | não | não |

## OrganizationsController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/organizations/:slug` | Qualquer usuário autenticado | não | não |

## PartnersController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/partners` | Qualquer usuário autenticado | não | não |
| POST | `/api/partners` | Qualquer usuário autenticado | não | não |
| GET | `/api/partners/:id` | Qualquer usuário autenticado | não | não |
| PATCH | `/api/partners/:id` | Qualquer usuário autenticado | não | não |
| POST | `/api/partners/:id/arquivar` | Só administrador | não | não |
| GET | `/api/partners/:id/audit` | Qualquer usuário autenticado | não | não |
| POST | `/api/partners/:id/restaurar` | Só administrador | não | não |
| POST | `/api/partners/query` | Qualquer usuário autenticado | não | não |

## ProcessesController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/processes` | Qualquer usuário autenticado | não | não |
| POST | `/api/processes` | Só administrador | não | não |
| GET | `/api/processes/:id` | Qualquer usuário autenticado | não | não |
| PATCH | `/api/processes/:id` | Só administrador | não | não |
| PATCH | `/api/processes/:id/activate` | Só administrador | não | não |
| POST | `/api/processes/:id/arquivar` | Só administrador | não | não |
| GET | `/api/processes/:id/audit` | Qualquer usuário autenticado | não | não |
| GET | `/api/processes/:id/contratos-para-iniciar` | Qualquer usuário autenticado | não | não |
| PATCH | `/api/processes/:id/inactivate` | Só administrador | não | não |
| GET | `/api/processes/:id/inicio` | Qualquer usuário autenticado | não | não |
| PATCH | `/api/processes/:id/reactivate` | Só administrador | não | não |
| POST | `/api/processes/:id/restaurar` | Só administrador | não | não |
| GET | `/api/processes/:id/versions` | Qualquer usuário autenticado | não | não |
| POST | `/api/processes/:id/versions/:versionId/restore` | Só administrador | não | não |
| GET | `/api/processes/iniciaveis` | Qualquer usuário autenticado | não | não |

## RealtimeController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/realtime/eventos` | Qualquer usuário autenticado | não | não |

## ReportsController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| POST | `/api/reports/contratos` | Qualquer usuário autenticado | não | não |
| GET | `/api/reports/contratos/opcoes` | Qualquer usuário autenticado | não | não |

## RoleAssignmentsController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/role-assignments` | Qualquer usuário autenticado | não | não |
| PUT | `/api/role-assignments` | Qualquer usuário autenticado | não | não |

## ScreensController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/screen-values` | Qualquer usuário autenticado | não | não |
| PUT | `/api/screen-values` | Qualquer usuário autenticado | não | não |
| POST | `/api/screen-values/batch` | Qualquer usuário autenticado | não | não |
| GET | `/api/screens` | Qualquer usuário autenticado | não | não |
| POST | `/api/screens` | Só administrador | não | não |
| DELETE | `/api/screens/:id` | Só administrador | não | não |
| GET | `/api/screens/:id` | Qualquer usuário autenticado | não | não |
| PUT | `/api/screens/:id` | Só administrador | não | não |
| POST | `/api/screens/:id/duplicate` | Só administrador | não | não |
| GET | `/api/screens/uso` | Qualquer usuário autenticado | não | não |

## SegundoFatorController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/auth/segundo-fator` | Qualquer usuário autenticado | não | sim |
| POST | `/api/auth/segundo-fator/cadastro` | Qualquer usuário autenticado | não | sim |
| POST | `/api/auth/segundo-fator/confirmar` | Qualquer usuário autenticado | não | sim |
| POST | `/api/auth/segundo-fator/desativar` | Qualquer usuário autenticado | não | não |

## SettingsController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/settings` | Qualquer usuário autenticado | não | não |
| GET | `/api/settings/:key` | Qualquer usuário autenticado | não | não |
| PUT | `/api/settings/:key` | Qualquer usuário autenticado | não | não |

## UsersController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/users` | Só administrador | não | não |
| POST | `/api/users` | Só administrador | não | não |
| PATCH | `/api/users/:id` | Só administrador | não | não |
| PATCH | `/api/users/:id/password` | Só administrador | não | não |
| POST | `/api/users/:id/segundo-fator/redefinir` | Só administrador | não | não |
| GET | `/api/users/selectable` | Papéis: administrador, usuário | não | não |

## WorkflowCalendarController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/workflow-calendar` | Qualquer usuário autenticado | não | não |
| PUT | `/api/workflow-calendar` | Só administrador | não | não |
| GET | `/api/workflow-calendar/national-holidays` | Qualquer usuário autenticado | não | não |

## WorkflowRolesController

| Verbo | Caminho | Acesso | Com senha provisória | Admin sem segundo fator |
|---|---|---|---|---|
| GET | `/api/workflow-roles` | Qualquer usuário autenticado | não | não |
| POST | `/api/workflow-roles` | Só administrador | não | não |
| DELETE | `/api/workflow-roles/:id` | Só administrador | não | não |
| PATCH | `/api/workflow-roles/:id` | Só administrador | não | não |
