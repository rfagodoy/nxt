# Inventário dos dados pessoais (rascunho técnico)

> **Situação:** rascunho escrito pela equipe técnica em 29/11/2026 (Etapa 6 da aderência, itens P-01 e P-05).
> As **bases legais são sugestões** e os **prazos de retenção estão em aberto**: os dois dependem do
> encarregado de dados (DPO) e do jurídico da empresa que usa o Nxt. O que espera essa validação está em
> [decisoes.md](decisoes.md).

O Nxt é instalado na rede da empresa (on-premise). Cada empresa que instala é a **controladora** dos dados que
cadastra; o Nxt é a ferramenta. Este inventário diz o que o sistema guarda, onde, para quê e quem enxerga.

## 1. Quem é titular de dados no Nxt

| Titular | Onde aparece |
|---|---|
| Parceiro pessoa física (PF brasileira ou estrangeira) | Cadastro de parceiros, partes dos contratos, processos |
| Pessoas de contato e sócios de parceiros PJ | Contatos e sócios do parceiro, sócios trazidos da consulta de CNPJ |
| Pessoas de contato e sócios das empresas do grupo | Estrutura organizacional |
| Usuários do sistema | Usuários, sessões, registros de entrada, autoria das trilhas, tarefas |

## 2. Dados, tabelas e finalidade

Legenda das bases legais (art. 7º da LGPD): **contrato** = execução de contrato ou de procedimentos
preliminares (inc. V); **obrigação** = cumprimento de obrigação legal ou regulatória (inc. II);
**exercício** = exercício regular de direitos em processo (inc. VI); **legítimo** = legítimo interesse (inc. IX).

### 2.1 Parceiros (`partners`)

| Dado | Coluna | Finalidade | Base legal sugerida | Restrito por permissão? |
|---|---|---|---|---|
| Nome / razão social | `razaoSocial`, `nomeFantasia` | Identificar a parte do contrato | contrato | Não (precisa aparecer em listas e contratos) |
| CPF (PF) / documento estrangeiro (PF) | `documento` com `categoria` `PF_BR`/`PF_EST` | Identificar a pessoa, emitir e conferir contrato e pagamento | contrato; obrigação (fiscal) | **Sim** |
| CNPJ (PJ) | `documento` com `categoria` `PJ_BR`/`PJ_EST` | Identificar a empresa | — (não é dado pessoal) | Não |
| RG e órgão expedidor | `rg`, `orgaoExpedidor` | Qualificação da pessoa no contrato | contrato | **Sim** |
| Data de nascimento | `dataNascimento` | Qualificação da pessoa | contrato | **Sim** |
| País de origem | `paisOrigem` | Regra de documento (BR × estrangeiro) | contrato | Não |
| IE, IM | `ie`, `im` | Fiscal | obrigação | Não |
| Contatos (nome, e-mail, telefone, celular, cargo, site) | `contatos` (JSON) | Falar com o parceiro | contrato; legítimo | **Sim** |
| Endereços | `enderecos` (JSON) | Qualificação e correspondência | contrato | **Sim** (também de PJ, por decisão do PO) |
| Dados bancários (banco, agência, conta, PIX) | `bancos` (JSON) | Pagamento | contrato | **Sim** |
| Sócios (nome, documento, participação, cargo) | `socios` (JSON) | Conhecer quem responde pela PJ | legítimo; obrigação (prevenção a fraude, quando houver) | **Sim** |
| Data da anonimização | `anonimizadoEm` | Saber que os dados foram eliminados | — | — |

A regra de quem é pessoa física é o campo `categoria`. Ela está em código em
`apps/api/src/lgpd/dados-pessoais.ts` (`ehPessoaFisica`).

### 2.2 Trilha de alterações de parceiros (`partner_audit_logs`)

| Dado | Coluna | Finalidade | Base legal sugerida |
|---|---|---|---|
| Valor anterior e novo de cada campo alterado (inclui os dados da 2.1) | `changes` (JSON) | Responder "quem mudou o quê e quando" | legítimo; exercício |
| Nome e id do autor | `user`, `userId` | Autoria | legítimo |

Quem não tem a permissão vê os campos pessoais da trilha como "(oculto)". A trilha é imutável
(Etapa 4); eliminar dado dela é procedimento do DBA ([retencao.md](retencao.md)).

### 2.3 Contratos (`contracts`, `contract_audit_logs`)

| Dado | Coluna | Finalidade | Base legal sugerida |
|---|---|---|---|
| Nome e documento das partes (cópia tirada ao escolher a parte) | `partes` (JSON) | O contrato mostra quem são as partes | contrato |
| Anexos (o contrato assinado costuma ter CPF, RG, endereço e assinatura) | `documentos`, `aditivos`, `pagamentos`… (chaves); arquivos em `STORAGE_DIR` | Guardar o documento do contrato | contrato; obrigação; exercício |
| Trilha | `contract_audit_logs.changes` | Auditoria | legítimo |

> As partes do contrato **não** passam pela máscara desta etapa — ver [decisoes.md](decisoes.md), item 6.

### 2.4 Empresas do grupo e organograma (`group_companies`, `org_units`)

| Dado | Coluna | Finalidade | Base legal sugerida |
|---|---|---|---|
| Contatos e sócios das empresas do grupo | `contatos`, `socios` (JSON) | Cadastro interno | legítimo |
| Pessoas da unidade | `org_units.usuarios` (ids de usuários) | Distribuir tarefas | legítimo |

### 2.5 Usuários e acesso

| Dado | Tabela / coluna | Finalidade | Base legal sugerida |
|---|---|---|---|
| Nome, e-mail, papel, situação | `users` | Dar acesso ao sistema | legítimo; contrato de trabalho |
| Senha (hash bcrypt, nunca a senha) | `users.passwordHash` | Autenticação | legítimo |
| Último acesso, tentativas, bloqueio | `users.lastLoginAt`, `failedLoginAttempts`, `lockedUntil` | Segurança | legítimo |
| Permissão de ver dados pessoais | `users.podeVerDadosPessoais` | Controle de acesso (P-03) | legítimo |
| IP e navegador das sessões | `refresh_tokens.ipAddress`, `userAgent` | Segurança da sessão | legítimo |
| Entradas e falhas de entrada (e-mail, IP, navegador) | `login_events` | Detectar ataque e responder incidente | legítimo |
| Pedidos de troca de senha (IP) | `password_reset_tokens.ipAddress` | Segurança | legítimo |
| Avisos e leituras | `notifications.userId`, `notification_reads` | Avisar a pessoa | legítimo |
| Autoria em tarefas, processos e trilhas | `workflow_tasks`, `process_instances`, `*_audit_logs` | Auditoria e execução do processo | legítimo |

### 2.6 Campos personalizados das Telas (`screen_field_values`)

O administrador pode criar campos livres no cadastro de parceiros e contratos. O sistema não sabe se um campo
personalizado guarda dado pessoal; eles **não** estão cobertos pela máscara. Ver [decisoes.md](decisoes.md), item 5.

### 2.7 Registro de LGPD (`lgpd_registros`) e prazos (`lgpd_retencao`)

| Dado | Finalidade |
|---|---|
| Quem concedeu ou retirou a permissão de ver dados pessoais, de quem e quando | Prestar contas do controle de acesso |
| Pedidos do titular (exportar, corrigir, eliminar): protocolo, quem pediu, quando, quem atendeu | Provar o atendimento (art. 18) |
| Rodadas da rotina de retenção e mudanças de prazo | Provar que a retenção roda |

O registro não guarda o dado pessoal em si — só o id do parceiro/usuário e o que foi feito. É imutável (trigger).

## 3. Quem acessa

| Perfil | O que vê |
|---|---|
| Administrador | Tudo, inclusive dados pessoais; concede e retira a permissão; atende o titular; configura a retenção |
| Usuário com "ver dados pessoais" | Os dados pessoais de parceiros, na tela, lista, filtros, histórico e exportação |
| Usuário sem a permissão (padrão) | Nome, CNPJ, categoria e situação; o resto aparece como "(oculto)" em todas as saídas, inclusive filtro, ordenação, histórico e Excel |
| DBA / TI da empresa | O banco inteiro e os backups (fora do controle do sistema) |

A regra é aplicada **no servidor** (`apps/api/src/partners/partners.controller.ts` + `apps/api/src/lgpd/`).

## 4. Por onde o dado trafega (P-05)

| Trecho | Proteção | Observação |
|---|---|---|
| Navegador → nginx | HTTPS (TLS), configurado em `deploy/nginx/nxt.conf` | Só o web é publicado (Etapa 1) |
| nginx → web → API | Mesma máquina (127.0.0.1) | Não sai do servidor |
| API → SQL Server | `encrypt=true` na `DATABASE_URL` | Ver `deploy/README.md` |
| API → disco de anexos | Pasta `STORAGE_DIR` no servidor (ACL na Etapa 3) | Com `STORAGE_DRIVER=r2`, os anexos vão para um armazenamento externo (Cloudflare R2/S3): **dado pessoal saindo da empresa** — só com aval do encarregado |
| API → **BrasilAPI** (`brasilapi.com.br`) | HTTPS | Ao buscar um CNPJ, envia **só o CNPJ**. Recebe dados públicos da empresa e o quadro de sócios (nomes e CPF parcialmente mascarado pela Receita) |
| API → **ReceitaWS** (`receitaws.com.br`) | HTTPS | Só quando a BrasilAPI não traz e-mail; envia **só o CNPJ** |
| API → **ViaCEP** (`viacep.com.br`) | HTTPS | Envia **só o CEP**, sem nome nem número |
| API → servidor de e-mail (SMTP) | TLS quando o servidor oferece | Avisos levam nome do contrato/tarefa e o e-mail do destinatário (usuário) |
| Backup | Arquivo `.bak` no servidor e cópia externa (`deploy/backup/`) | Cifrado na Etapa 3 (P-10) |

Nenhum dado de parceiro PF é enviado a serviço externo: as consultas de CNPJ e CEP mandam só o número consultado.

## 5. Retenção

| Conjunto | Hoje | Mecanismo pronto (Etapa 6) | Prazo |
|---|---|---|---|
| Parceiro inativo | Para sempre | Anonimização automática depois de X dias sem alteração | **em branco** |
| Trilhas de alteração (parceiro, contrato, processo) | Para sempre | A rotina conta o que passou do prazo; a eliminação é procedimento do DBA (a trilha é imutável) | **em branco** |
| Anexos de contratos encerrados | Para sempre | A rotina conta; a eliminação é procedimento do DBA | **em branco** |
| Avisos lidos | 365 dias (`notifications.service.ts`) | Já existia | 365 dias |
| Eventos de tempo real | 10 minutos | Já existia | 10 minutos |
| Registros de entrada (`login_events`), sessões vencidas | Para sempre | Não coberto nesta etapa | a decidir |
| Backups | Retenção do script de backup | Etapa 3 | ver `deploy/README.md` |

Como ligar e o que a rotina faz: [retencao.md](retencao.md).

## 6. Ambientes de desenvolvimento e teste

`tools/seed-demo.mjs` gera dados sintéticos. Não se copia banco de produção para desenvolvimento (P-06).
