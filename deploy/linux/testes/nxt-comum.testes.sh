#!/usr/bin/env bash
# Testes das funções de deploy/linux/nxt-comum.sh.
#
# Sem framework (bats etc.): o servidor do cliente não tem, e um teste que só roda na
# máquina de quem escreveu não protege nada. Uso:
#   bash deploy/linux/testes/nxt-comum.testes.sh
# (ou node tools/testar-deploy.mjs, que roda este e os do Windows)

set -uo pipefail

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../nxt-comum.sh
. "$AQUI/../nxt-comum.sh"

FALHAS=0
TOTAL=0
TMP_TESTES="$(mktemp -d)"
trap 'rm -rf "$TMP_TESTES"' EXIT

deve() {
  local nome="$1"; shift
  TOTAL=$((TOTAL + 1))
  if ( "$@" ) >/dev/null 2>&1; then
    printf '  ok  %s\n' "$nome"
  else
    FALHAS=$((FALHAS + 1))
    printf '  XX  %s\n' "$nome"
  fi
}

nao_deve() {
  local nome="$1"; shift
  TOTAL=$((TOTAL + 1))
  if ( "$@" ) >/dev/null 2>&1; then
    FALHAS=$((FALHAS + 1))
    printf '  XX  %s (deveria falhar)\n' "$nome"
  else
    printf '  ok  %s\n' "$nome"
  fi
}

echo 'comparar_versao'
t_menor()   { [[ "$(comparar_versao 2.3.0 3.0.0)" == "-1" ]]; }
t_igual()   { [[ "$(comparar_versao v3.0.0-codd 3.0.0)" == "0" ]]; }
t_numero()  { [[ "$(comparar_versao 3.0.10 3.0.9)" == "1" ]]; }
t_patch()   { [[ "$(comparar_versao 3.0.0 3.0.1)" == "-1" ]]; }
t_invalida() { comparar_versao abc 1.0.0; }
deve 'menor' t_menor
deve 'igual com v e codinome' t_igual
deve 'compara número, não texto' t_numero
deve 'menor no patch' t_patch
nao_deve 'recusa texto que não é versão' t_invalida

echo 'versao_da_pasta'
t_versao() {
  local p="$TMP_TESTES/v"; mkdir -p "$p"
  printf '{\n  "name": "nxt",\n  "version": "3.0.0",\n  "private": true\n}\n' > "$p/package.json"
  [[ "$(versao_da_pasta "$p")" == "3.0.0" ]]
}
t_sem_versao() { [[ -z "$(versao_da_pasta "$TMP_TESTES/nao-existe")" ]]; }
deve 'lê o package.json' t_versao
deve 'pasta sem package.json devolve vazio' t_sem_versao

echo 'ajustar_web_env'
t_web_url() {
  local f="$TMP_TESTES/web1.env"
  printf 'PORT=3100\n' > "$f"
  ajustar_web_env "$f" 3005 >/dev/null
  grep -qx 'NXT_API_URL=http://127.0.0.1:3005' "$f" && grep -qx 'PORT=3100' "$f" && grep -qx 'NODE_ENV=production' "$f"
}
t_web_porta() {
  local f="$TMP_TESTES/web2.env"; : > "$f"
  ajustar_web_env "$f" 3001 >/dev/null
  grep -qx 'PORT=3000' "$f"
}
t_web_publicas() {
  local f="$TMP_TESTES/web3.env"
  printf '%s\nOUTRA=fica\n' "NEXT_PUBLIC_""X=/api" > "$f"
  local removidas; removidas="$(ajustar_web_env "$f" 3001)"
  ! grep -q '^NEXT_PUBLIC_' "$f" && grep -qx 'OUTRA=fica' "$f" && [[ "$removidas" == "NEXT_PUBLIC_""X" ]]
}
t_web_novo() {
  local f="$TMP_TESTES/web4.env"; rm -f "$f"
  ajustar_web_env "$f" 3001 >/dev/null
  grep -qx 'NXT_API_URL=http://127.0.0.1:3001' "$f"
}
deve 'grava NXT_API_URL com a porta da API e preserva PORT' t_web_url
deve 'porta padrão do web é 3000' t_web_porta
deve 'remove toda chave NEXT_PUBLIC_ e devolve as removidas' t_web_publicas
deve 'cria o arquivo quando não existe' t_web_novo

echo 'ler_env'
t_ler_env() {
  local f="$TMP_TESTES/a.env"
  printf 'A=x=y\nB="2"\n' > "$f"
  [[ "$(ler_env "$f" A)" == "x=y" && "$(ler_env "$f" B)" == "2" && -z "$(ler_env "$f" C)" ]]
}
deve 'lê valor com = e tira aspas' t_ler_env

echo 'novo_segredo'
t_segredo() { local s; s="$(novo_segredo)"; [[ ${#s} -eq 64 ]]; }
t_segredos() { [[ "$(novo_segredo)" != "$(novo_segredo)" ]]; }
deve '48 bytes em base64 (64 caracteres)' t_segredo
deve 'duas chamadas, dois segredos' t_segredos

echo 'permissoes_esperadas'
t_perm_raiz() { permissoes_esperadas /opt/nxt /etc/nxt nxt | grep -qx '/opt/nxt root:root 755'; }
t_perm_escrita() {
  # Só storage e o cache do Next são do usuário do serviço.
  [[ "$(permissoes_esperadas /opt/nxt /etc/nxt nxt | awk '$2 ~ /^nxt:/ {print $1}' | paste -sd, -)," == "/opt/nxt/storage,/opt/nxt/apps/web/.next/cache," ]]
}
t_perm_backup() {
  permissoes_esperadas /opt/nxt /etc/nxt nxt | grep -qx '/opt/nxt/backup root:root 700' &&
    permissoes_esperadas /opt/nxt /etc/nxt nxt mssql | grep -qx '/opt/nxt/backup root:mssql 770'
}
t_perm_backup_env() { permissoes_esperadas /opt/nxt /etc/nxt nxt | grep -qx '/etc/nxt/backup.env root:root 600'; }
t_perm_outros() {
  # Nenhum modo dá nada a "outros" fora a raiz (755: listar e executar).
  [[ -z "$(permissoes_esperadas /opt/nxt /etc/nxt nxt | awk '$1 != "/opt/nxt" && $3 !~ /0$/')" ]]
}
deve 'raiz de root, 755' t_perm_raiz
deve 'usuário do serviço grava só em storage e no cache do Next' t_perm_escrita
deve 'backup sem o usuário do serviço; com o grupo do SQL Server local' t_perm_backup
deve 'backup.env só root' t_perm_backup_env
deve 'nada para outros fora a raiz' t_perm_outros

echo 'ler_conexao_sql'
t_conexao() {
  ler_conexao_sql 'sqlserver://srv:1433;database=nxt;user=nxt_migrate;password={a;b};encrypt=true'
  [[ "$SQL_SERVIDOR" == "srv,1433" && "$SQL_BANCO" == "nxt" && "$SQL_USUARIO" == "nxt_migrate" && "$SQL_SENHA" == "a;b" ]]
}
t_conexao_inst() {
  ler_conexao_sql 'sqlserver://srv\INST;database=x;username=u;password=p'
  [[ "$SQL_SERVIDOR" == 'srv\INST' && "$SQL_USUARIO" == "u" && "$SQL_SENHA" == "p" ]]
}
t_conexao_sem_banco() { ler_conexao_sql 'sqlserver://s;user=u;password=p'; }
deve 'porta vira vírgula e a senha perde as chaves do Prisma' t_conexao
deve 'instância nomeada e username' t_conexao_inst
nao_deve 'recusa URL sem banco' t_conexao_sem_banco

echo 'gravar_estado'
t_estado() {
  local f="$TMP_TESTES/estado.json"
  gravar_estado "$f" falha 'Backup "falhou"' arquivo=x.bak cifrado=nao
  grep -q '"resultado": "falha"' "$f" && grep -q '"mensagem": "Backup \\"falhou\\""' "$f" &&
    grep -q '"arquivo": "x.bak"' "$f" && grep -Eq '"quando": "[0-9]{4}-[0-9]{2}-[0-9]{2}T' "$f"
}
t_estado_invalido() { gravar_estado "$TMP_TESTES/e2.json" talvez x; }
t_estado_senha() { gravar_estado "$TMP_TESTES/e3.json" ok x senha=1; }
deve 'grava JSON com resultado, quando e os extras (com escape)' t_estado
nao_deve 'recusa resultado fora de ok/aviso/falha' t_estado_invalido
nao_deve 'recusa extra com nome de senha' t_estado_senha

echo 'decidir_copia_externa'
t_copia_guardada() { decidir_copia_externa '' /mnt/nas 0 && [[ "$COPIA_DECIDIDA" == /mnt/nas && "$SEM_COPIA_DECIDIDA" == nao ]]; }
t_copia_param() { decidir_copia_externa /mnt/a /mnt/b 0 && [[ "$COPIA_DECIDIDA" == /mnt/a ]]; }
t_copia_dispensa() { decidir_copia_externa '' '' 1 && [[ -z "$COPIA_DECIDIDA" && "$SEM_COPIA_DECIDIDA" == sim ]]; }
t_copia_dispensa_guardada() { decidir_copia_externa '' '' 0 sim && [[ "$SEM_COPIA_DECIDIDA" == sim ]]; }
t_copia_anula_dispensa() { decidir_copia_externa /mnt/a '' 0 sim && [[ "$COPIA_DECIDIDA" == /mnt/a && "$SEM_COPIA_DECIDIDA" == nao ]]; }
t_copia_recusa() { decidir_copia_externa '' '' 0; }
deve 'sem parâmetro, preserva o destino guardado' t_copia_guardada
deve 'parâmetro vence o guardado' t_copia_param
deve 'dispensa explícita aceita sem destino' t_copia_dispensa
deve 'dispensa guardada continua valendo' t_copia_dispensa_guardada
deve 'destino informado anula a dispensa guardada' t_copia_anula_dispensa
nao_deve 'sem destino e sem dispensa: recusa' t_copia_recusa

echo 'validar_origem'
t_origem_vazia() { [[ "$(validar_origem "$TMP_TESTES/vazia" | wc -l)" -eq 4 ]]; }
t_origem_ok() {
  local p="$TMP_TESTES/origem"
  mkdir -p "$p/apps/api/dist" "$p/apps/web/.next" "$p/node_modules/prisma/build"
  : > "$p/node_modules/prisma/build/index.js"
  printf '{ "version": "3.0.0" }\n' > "$p/package.json"
  [[ -z "$(validar_origem "$p")" ]]
}
mkdir -p "$TMP_TESTES/vazia"
deve 'pasta vazia: aponta os quatro problemas' t_origem_vazia
deve 'pasta construída ou pacote com o mínimo: nenhum problema' t_origem_ok

echo 'aguardar_resposta'
curl_falso() { # imprime o próximo código da fila em $TMP_TESTES/fila
  local c; c="$(head -1 "$TMP_TESTES/fila")"; sed -i '1d' "$TMP_TESTES/fila"; printf '%s' "${c:-000}"
}
t_espera() { printf '503\n000\n200\n' > "$TMP_TESTES/fila"; CURL=curl_falso INTERVALO=0 aguardar_resposta http://x 10; }
t_desiste() { printf '503\n503\n503\n503\n' > "$TMP_TESTES/fila"; CURL=curl_falso INTERVALO=1 aguardar_resposta http://x 1; }
deve 'espera até responder 2xx (000 = sem conexão ainda)' t_espera
nao_deve 'desiste quando o prazo estoura' t_desiste

echo 'separar_senha_do_seed'
SAIDA_SEED=$'Organização provisionada
====================
Senha inicial: Xy7-segredo
Troque no primeiro acesso.
====================
Admin provisionado'
t_seed_bloco() { local b; b="$(printf '%s
' "$SAIDA_SEED" | separar_senha_do_seed bloco)"; [[ "$b" == *Xy7-segredo* && "$(printf '%s
' "$b" | wc -l)" -eq 4 ]]; }
t_seed_resto() { local r; r="$(printf '%s
' "$SAIDA_SEED" | separar_senha_do_seed resto)"; [[ "$r" != *Xy7-segredo* && "$(printf '%s
' "$r" | wc -l)" -eq 2 ]]; }
t_seed_aberto() { [[ "$(printf '====
x
' | separar_senha_do_seed resto | wc -l)" -eq 2 ]]; }
deve 'a senha fica só no bloco' t_seed_bloco
deve 'o resto não tem a senha' t_seed_resto
deve 'bloco sem fechamento: nada é escondido' t_seed_aberto

echo 'avaliar_env_api / avaliar_env_web / avaliar_escuta'
SEG="$(printf 'a%.0s' $(seq 64))"
API_OK="$TMP_TESTES/api-ok.env"
printf 'NODE_ENV=production\nDATABASE_URL=sqlserver://s;database=d\nAUTH_JWT_SECRET=%s\nMAIL_ENCRYPTION_KEY=%s\nWEB_URL=https://nxt.empresa.com.br\n' "$SEG" "$SEG" > "$API_OK"
t_api_ok() { [[ -z "$(avaliar_env_api "$API_OK")" ]]; }
t_api_curto() {
  local f="$TMP_TESTES/api-curto.env" s
  sed 's/^AUTH_JWT_SECRET=.*/AUTH_JWT_SECRET=curto-XYZ/' "$API_OK" > "$f"
  s="$(avaliar_env_api "$f")"
  [[ "$(printf '%s\n' "$s" | wc -l)" -eq 1 && "$s" == *AUTH_JWT_SECRET* && "$s" != *curto-XYZ* ]]
}
t_api_duas() {
  local f="$TMP_TESTES/api-2.env"
  grep -v '^DATABASE_URL=' "$API_OK" | sed 's/^NODE_ENV=.*/NODE_ENV=development/' > "$f"
  [[ "$(avaliar_env_api "$f" | wc -l)" -eq 2 ]]
}
t_web_ok() { printf 'NXT_API_URL=http://127.0.0.1:3001\n' > "$TMP_TESTES/w1.env"; [[ -z "$(avaliar_env_web "$TMP_TESTES/w1.env")" ]]; }
t_web_ruim() {
  printf 'NXT_API_URL=http://127.0.0.1:3001\n%s\n' "NEXT_PUBLIC_""X=/api" > "$TMP_TESTES/w2.env"
  printf 'NXT_API_URL=http://10.0.0.5:3001\n' > "$TMP_TESTES/w3.env"
  : > "$TMP_TESTES/w4.env"
  [[ "$(avaliar_env_web "$TMP_TESTES/w2.env" | wc -l)" -eq 1 && "$(avaliar_env_web "$TMP_TESTES/w3.env" | wc -l)" -eq 1 && "$(avaliar_env_web "$TMP_TESTES/w4.env" | wc -l)" -eq 1 ]]
}
t_escuta() {
  [[ -z "$(avaliar_escuta 127.0.0.1 ::1)" && "$(avaliar_escuta 127.0.0.1 0.0.0.0 | wc -l)" -eq 1 && "$(avaliar_escuta '*' | wc -l)" -eq 1 ]]
}
deve 'api.env completo: nenhuma falta' t_api_ok
deve 'segredo curto: aponta o NOME, nunca o valor' t_api_curto
deve 'faltando banco e fora de produção: duas faltas' t_api_duas
deve 'web.env certo: nenhuma falta' t_web_ok
deve 'web.env com NEXT_PUBLIC_, API fora da máquina ou sem NXT_API_URL: aponta' t_web_ruim
deve 'porta ouvindo fora de 127.0.0.1/::1 é problema' t_escuta

echo 'units do systemd'
UNITS="$AQUI/.."
t_unit_web_host() { grep -q '^ExecStart=/usr/bin/npm run start -- -H 127.0.0.1$' "$UNITS/nxt-web.service"; }
t_unit_web_cache() { grep -q '^ReadWritePaths=/opt/nxt/apps/web/.next/cache$' "$UNITS/nxt-web.service"; }
t_unit_api_rw() { grep -q '^ReadWritePaths=/opt/nxt/storage$' "$UNITS/nxt-api.service"; }
deve 'web ouve só em 127.0.0.1' t_unit_web_host
deve 'web grava só no cache do Next' t_unit_web_cache
deve 'API grava só em storage' t_unit_api_rw
t_unit_namespace() { grep -qx 'LogNamespace=nxt' "$UNITS/nxt-api.service" && grep -qx 'LogNamespace=nxt' "$UNITS/nxt-web.service"; }
t_journald() {
  grep -qx 'Storage=persistent' "$UNITS/journald-nxt.conf" && grep -qx 'MaxRetentionSec=90day' "$UNITS/journald-nxt.conf" &&
    grep -Eq '^SystemMaxUse=[0-9]+[MG]$' "$UNITS/journald-nxt.conf"
}
deve 'log do Nxt num namespace próprio do journald' t_unit_namespace
deve 'retenção de 90 dias, persistente e com teto de disco (L-02)' t_journald

echo ''
if [[ $FALHAS -gt 0 ]]; then
  echo "REPROVADO: $FALHAS de $TOTAL teste(s)"
  exit 1
fi
echo "OK: $TOTAL teste(s)"
