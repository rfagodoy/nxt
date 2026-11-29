# Nota técnica — Versão X.Y.Z — Codinome

> Copie este arquivo para `docs/versoes/X.Y.Z.md`, preencha e apague esta citação e as instruções entre parênteses. O `CHANGELOG.md` conta a versão para quem **usa**; esta nota é para quem **instala e mantém**. Não escreva senha, chave, token nem endereço de conexão aqui.

| Campo | Valor |
|---|---|
| Versão | X.Y.Z — Codinome |
| Data | AAAA-MM-DD |
| Tipo | MAJOR · MINOR · PATCH |
| Versão anterior | X.Y.Z |
| Commit / tag | `vX.Y.Z-codinome` |
| PRs | #N, #N |
| Validada na homologação por | (nome) em (data) |

## O que muda

(Por assunto, em poucas linhas cada: o que muda para quem instala, administra ou integra. Incompatibilidades primeiro, marcadas com **Atenção**.)

- **Atenção:** …
- …

## Dados e migrações

| Migração | O que faz | Tempo esperado | Volta |
|---|---|---|---|
| `AAAAMMDDHHMMSS_nome` | (tabela, coluna, índice, trigger; se reescreve dados existentes) | (segundos / minutos com N registros) | (só restaurando o backup / script de volta em …) |

- Dados existentes que mudam: (ex.: "todos os usuários passam a trocar a senha na próxima entrada").
- Sem migração nesta versão: (diga explicitamente, se for o caso — é o que decide como voltar).

## Como atualizar

1. Ler esta nota inteira e a seção "Limitações".
2. Avisar os usuários da janela de atualização.
3. **Backup do banco e dos anexos** antes de tudo (`deploy/backup/`), conferido.
4. Rodar o instalador com o pacote desta versão (`deploy/README.md`, "Instalação em um comando").
5. (Passos próprios desta versão: variável nova no `api.env`/`web.env`, ajuste no nginx, tarefa agendada…)
6. Conferir `GET /api/health` e a seção abaixo.

Para voltar: `docs/incidentes.md`, seção "Voltar à versão anterior".

## O que conferir depois

- [ ] `/api/health` responde.
- [ ] Entrar no sistema com um usuário comum e com um administrador.
- [ ] Abrir, salvar e exportar um contrato e um parceiro.
- [ ] Concluir uma tarefa de workflow.
- [ ] (O que esta versão mudou e precisa ser visto funcionando.)

## Configuração nova ou alterada

| Variável / arquivo | Onde | Obrigatória | O que faz |
|---|---|---|---|
| `NOME_DA_VARIAVEL` | `api.env` | sim/não | … |

(Só o nome. O valor nunca vai nesta nota.)

## Limitações conhecidas

- (O que a versão ainda não faz ou faz pela metade, e o risco residual correspondente no `SECURITY.md`, se houver.)

## O que não foi testado

- (Ambientes, volumes, navegadores, integrações ou caminhos que ninguém exercitou. "Tudo foi testado" não é uma resposta aceita.)

## Verificações da versão

| Verificação | Resultado |
|---|---|
| Tipos (`tsc --noEmit`, api e web) | |
| Lint | |
| Testes unitários (quantidade) | |
| Migrações aplicadas duas vezes num banco vazio | |
| E2E | |
| `npm audit --omit=dev` (alta/crítica) | |
| Varredura de segurança (ZAP), quando houver | |
