# Resposta a incidentes

O que fazer quando o Nxt para, fica lento, perde ou expõe dados, ou quando há suspeita de acesso indevido. Escrito para ser seguido sob pressão: comece pela seção 2.

> Os campos marcados com ✎ são preenchidos pelo PO e pelo cliente na implantação. Sem eles, esta página não está pronta para produção.

## 1. Quem acionar

| Papel | Nome | Contato | Quando |
|---|---|---|---|
| Responsável pelo incidente (decide e comunica) | ✎ | ✎ | Sempre, primeiro |
| Suporte do Nxt (desenvolvimento) | ✎ | ✎ | Erro do sistema, volta de versão |
| TI do cliente (servidor, rede, nginx, certificado) | ✎ | ✎ | Servidor fora, rede, TLS, disco |
| DBA do cliente (SQL Server, backup) | ✎ | ✎ | Banco fora, restauração |
| Encarregado de dados (LGPD) | ✎ | ✎ | Qualquer suspeita de vazamento de dado pessoal |
| Diretoria / jurídico do cliente | ✎ | ✎ | Vazamento confirmado, comunicação à ANPD e aos titulares |

Prazo para avisar o encarregado em suspeita de vazamento: ✎ (a LGPD pede comunicação à ANPD e aos titulares em prazo razoável; o encarregado define o prazo interno).

## 2. Primeiros 15 minutos

1. **Anote a hora** em que o problema começou e quem percebeu. Abra um registro (seção 8) e escreva nele tudo que fizer, com horário.
2. **Classifique** (seção 3) e acione as pessoas da seção 1.
3. **Confira a saúde**: `GET https://<endereço do Nxt>/api/health` (o nginx publica só esta rota da API). Sem resposta: o problema é servidor, rede, nginx ou serviço.
4. **Confira os serviços**:
   - Windows: `Get-Service nxt-*`
   - Linux: `systemctl status nxt-api nxt-web`
   Serviço parado depois de 5 tentativas é proposital: a causa é permanente (banco fora, migração pendente, segredo ausente). Leia o log antes de reiniciar.
5. **Suspeita de acesso indevido ou vazamento**: não apague nada, não reinicie o servidor antes de copiar os logs (seção 4) e vá para a seção 7.

## 3. Severidade

| Nível | Exemplo | Resposta |
|---|---|---|
| **1 — Crítico** | Sistema fora para todos; dado de um cliente visto por outro; suspeita de vazamento; perda de dados | Imediata, todos da seção 1 |
| **2 — Alto** | Função principal quebrada (salvar contrato, concluir tarefa) sem contorno; lentidão que impede o uso | Mesmo dia |
| **3 — Médio** | Função secundária quebrada, com contorno; erro para uma pessoa só | Próxima versão de correção |

## 4. Onde estão os logs

| O quê | Windows | Linux |
|---|---|---|
| API (saída e erros) | `C:\nxt\logs\nxt-api.out.log`, `nxt-api.err.log` | `journalctl -u nxt-api` |
| Web | `C:\nxt\logs\nxt-web.*.log` | `journalctl -u nxt-web` |
| nginx | pasta de logs do nginx do cliente (`access.log`, `error.log`) | `/var/log/nginx/` |
| Rotinas de backup | Agendador de Tarefas (`nxt-backup`, `nxt-restore-teste`) e a saída dos scripts em `deploy/backup/` | `cron` / `journalctl` |

No banco:

- **Entradas no sistema** (`login_events`): sucesso, falha, bloqueio, IP e navegador de cada tentativa.
- **Trilha de alterações** de contratos, parceiros e processos (tabelas `*_audit_logs`): quem mudou o quê e quando. A trilha não se altera nem se apaga ([decisão 003](decisoes/003-exclusao-logica-e-trilha-imutavel.md)).

Cada requisição da API tem um identificador (`req` no log, `x-request-id` na resposta). Quando alguém relatar um erro, peça a hora e, se a tela mostrar, o código de referência: ele leva à linha certa do log.

**Copie antes de mexer**: em incidente de segurança, copie os logs e um backup do banco para um local fora do servidor antes de reiniciar ou corrigir. Logs são dados pessoais (IP, e-mail): guarde com acesso restrito.

## 5. Voltar à versão anterior

Use quando o problema começou logo depois de uma atualização.

1. Avise que o sistema vai ficar fora alguns minutos.
2. Pare os serviços (`Stop-Service nxt-web, nxt-api` / `systemctl stop nxt-web nxt-api`).
3. Leia a nota técnica da versão nova em `docs/versoes/X.Y.Z.md`, seção "Dados e migrações":
   - **Sem migração de banco**: reinstale a versão anterior com o instalador (`deploy/README.md`, "Instalação em um comando"), apontando para o pacote da versão anterior. Segredos e configuração são preservados.
   - **Com migração**: o banco não volta sozinho. Restaure o backup feito **antes** da atualização (seção 6) e depois reinstale a versão anterior. O que foi gravado entre a atualização e a volta se perde — registre isso no incidente.
4. Suba os serviços, confira `/api/health`, entre no sistema e abra um contrato.
5. Registre a versão que voltou e o motivo; a correção sai numa versão nova, nunca editando a publicada.

## 6. Restaurar o banco

Os scripts estão em `deploy/backup/` e a explicação completa em `deploy/README.md`, seção "Backup".

1. **Escolha o backup**: o último anterior ao problema. O backup diário roda às 2h; a cópia externa está no destino configurado em `-CopiaPara` / `COPIA_PARA`.
2. **Teste primeiro** num banco paralelo com `test-restore` — ele restaura em `<banco>_restore_teste`, confere e remove. Nunca restaure direto em produção sem esse passo.
3. **Restaure** com `restore-sqlserver.sql`. Ele recusa o banco de produção como destino, a menos que se passe `PERMITIR_PRODUCAO="sim"`, porque derruba o destino antes de restaurar. Com os serviços parados.
4. **Anexos**: restaure a pasta de anexos do mesmo backup. Banco sem os anexos deixa links para arquivos que não existem.
5. Suba os serviços e confira contratos, anexos e a última tarefa conhecida.

## 7. Trocar segredos

Troque quando houver suspeita de que um segredo saiu do servidor (arquivo de configuração copiado, chamado com `api.env` anexado, acesso indevido ao servidor).

Os segredos ficam em `C:\nxt\config\api.env` (Windows) ou `/etc/nxt/api.env` (Linux), com acesso restrito. Nunca envie esse arquivo por e-mail ou chamado.

| Segredo | Como trocar | Efeito |
|---|---|---|
| `AUTH_JWT_SECRET` (assinatura das sessões) | Apague a linha no `api.env` e rode o instalador de novo (ele gera outro), ou troque por um valor aleatório de 64+ caracteres; reinicie a API | **Todas as sessões caem**; todo mundo entra de novo |
| `MAIL_ENCRYPTION_KEY` (cifra da senha do e-mail) | Com a API parada: `node tools/rotate-mail-key.mjs --gerar` e depois `--nova "<chave>"`, que recifra a senha guardada e confere antes de gravar; então troque no `api.env` e suba a API | Nenhum, se feito pelo script. Trocar à mão torna a senha do e-mail ilegível |
| Senha do usuário de banco (`DATABASE_URL`) | O DBA troca no SQL Server; atualize o `api.env` (ou rode o instalador com o novo `-DatabaseUrl`); reinicie a API | API fora até a troca nos dois lados |
| Senha do SMTP | Troque no provedor e em Configurações › E-mail | Avisos por e-mail param até a troca |
| Senha de uma pessoa | Administrador redefine em Configurações › Usuários (a pessoa troca na próxima entrada) | — |

Depois de trocar por suspeita de vazamento: confira em `login_events` as entradas do período e as contas de administrador.

## 8. Depois do incidente

Em até 5 dias úteis, um registro curto, sem procurar culpado:

- o que aconteceu, quando começou, quando foi percebido, quando terminou;
- quem foi afetado e quais dados;
- o que foi feito, na ordem;
- a causa;
- o que muda para não acontecer de novo (com responsável e prazo) — o que for código vira item no CHANGELOG da versão de correção; o que for risco aceito entra em "Riscos residuais" no [SECURITY.md](../SECURITY.md).

Onde guardar os registros: ✎.
