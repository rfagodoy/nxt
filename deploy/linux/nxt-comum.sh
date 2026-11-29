#!/usr/bin/env bash
# Funções comuns dos scripts de implantação do Linux (instalador, backup, volta e
# verificação). Equivalente ao deploy/windows/nxt-comum.ps1.
#
# Por que existe: a lógica que decide alguma coisa — comparar versões, montar o .env,
# ler a conexão do banco — ficava no meio do instalador, onde só dava para testar
# instalando. Aqui ela é pequena e tem teste (testes/nxt-comum.testes.sh).
#
# Uso: . "$(dirname "$0")/nxt-comum.sh"     (não executa nada sozinho)

# ── Versão ─────────────────────────────────────────────────────────────────────

# Compara duas versões X.Y.Z e imprime -1, 0 ou 1. Aceita "v" na frente e sufixo de
# codinome ("3.0.0-codd"). Falha (código 2) se não for versão: comparar texto inválido
# como se fosse zero deixaria instalar por cima de qualquer coisa.
comparar_versao() {
  local re='^v?([0-9]+)\.([0-9]+)\.([0-9]+)'
  local a1 a2 a3 b1 b2 b3
  [[ "$1" =~ $re ]] || { echo "Versão inválida: '$1' (esperado X.Y.Z)." >&2; return 2; }
  a1=${BASH_REMATCH[1]}; a2=${BASH_REMATCH[2]}; a3=${BASH_REMATCH[3]}
  [[ "$2" =~ $re ]] || { echo "Versão inválida: '$2' (esperado X.Y.Z)." >&2; return 2; }
  b1=${BASH_REMATCH[1]}; b2=${BASH_REMATCH[2]}; b3=${BASH_REMATCH[3]}
  local pa=("$a1" "$a2" "$a3") pb=("$b1" "$b2" "$b3") i
  for i in 0 1 2; do
    if (( 10#${pa[$i]} < 10#${pb[$i]} )); then echo -1; return 0; fi
    if (( 10#${pa[$i]} > 10#${pb[$i]} )); then echo 1; return 0; fi
  done
  echo 0
}

# Versão do package.json da raiz de uma instalação ou de uma origem (vazio se não há).
versao_da_pasta() {
  local pkg="$1/package.json"
  [[ -f "$pkg" ]] || return 0
  sed -n 's/^.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$pkg" | head -1
}

# ── Arquivos .env ──────────────────────────────────────────────────────────────

# Valor de uma variável num .env (a última ocorrência vence, como no systemd).
ler_env() {
  [[ -f "$1" ]] || return 0
  grep -E "^$2=" "$1" | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true
}

# Define (ou troca) uma variável num .env, preservando o resto do arquivo.
definir_env() {
  local arquivo="$1" chave="$2" valor="$3" tmp
  tmp="$(mktemp)"
  [[ -f "$arquivo" ]] && grep -Ev "^$chave=" "$arquivo" > "$tmp" || true
  printf '%s=%s\n' "$chave" "$valor" >> "$tmp"
  cat "$tmp" > "$arquivo"
  rm -f "$tmp"
}

# Ajusta o web.env da instalação, no lugar:
#  · NXT_API_URL: endereço interno da API, lido pelo servidor do Next em tempo de
#    execução. O navegador nunca fala com a API direto (decisão do PO, 29/11/2026).
#  · Remove toda chave NEXT_PUBLIC_*: elas são embutidas no bundle no BUILD; num .env
#    de execução não fazem nada além de confundir quem lê.
# Imprime os nomes removidos (um por linha), para o instalador avisar.
ajustar_web_env() {
  local arquivo="$1" porta_api="${2:-3001}" tmp
  [[ -f "$arquivo" ]] || : > "$arquivo"
  grep -E '^NEXT_PUBLIC_[A-Za-z0-9_]*=' "$arquivo" | cut -d= -f1 || true
  tmp="$(mktemp)"
  grep -Ev '^NEXT_PUBLIC_[A-Za-z0-9_]*=' "$arquivo" > "$tmp" || true
  cat "$tmp" > "$arquivo"
  rm -f "$tmp"
  definir_env "$arquivo" NODE_ENV production
  [[ -n "$(ler_env "$arquivo" PORT)" ]] || definir_env "$arquivo" PORT 3000
  definir_env "$arquivo" NXT_API_URL "http://127.0.0.1:$porta_api"
}

# ── Segredos ───────────────────────────────────────────────────────────────────

novo_segredo() { head -c 48 /dev/urandom | base64 | tr -d '\n'; }

# ── Permissões (D-08) ──────────────────────────────────────────────────────────

# Tabela "caminho dono:grupo modo" do que a instalação precisa ter. Pura: o instalador
# aplica, a verificação confere, o teste lê — os três usam a mesma lista.
#   $1 raiz (/opt/nxt)  $2 pasta de config (/etc/nxt)  $3 usuário do serviço (nxt)
#   $4 grupo do SQL Server local que grava o .bak (mssql), vazio se o banco é remoto
# A aplicação é de root e ninguém mais grava nela; o usuário do serviço grava só em
# storage (anexos) e no cache do Next. Backup sem o usuário do serviço: o .bak tem
# todos os dados. backup.env (credencial de migração e backup) só root lê.
permissoes_esperadas() {
  local raiz="$1" config="$2" usuario="$3" grupo_sql="${4:-}"
  printf '%s root:root 755\n' "$raiz"
  printf '%s %s:%s 750\n' "$raiz/storage" "$usuario" "$usuario"
  printf '%s %s:%s 750\n' "$raiz/apps/web/.next/cache" "$usuario" "$usuario"
  printf '%s root:root 750\n' "$raiz/logs"
  if [[ -n "$grupo_sql" ]]; then
    printf '%s root:%s 770\n' "$raiz/backup" "$grupo_sql"
  else
    printf '%s root:root 700\n' "$raiz/backup"
  fi
  printf '%s root:%s 750\n' "$config" "$usuario"
  printf '%s root:%s 640\n' "$config/api.env" "$usuario"
  printf '%s root:%s 640\n' "$config/web.env" "$usuario"
  printf '%s root:root 600\n' "$config/backup.env"
}

# ── Banco ──────────────────────────────────────────────────────────────────────

# Lê a DATABASE_URL do Prisma (sqlserver://host:porta;database=…;user=…;password=…)
# para SQL_SERVIDOR, SQL_BANCO, SQL_USUARIO e SQL_SENHA, no formato do sqlcmd:
#  · porta: "host:1433" vira "host,1433" (com dois-pontos o sqlcmd procura instância);
#  · senha com ";" ou "=": as {chaves} que o Prisma exige não fazem parte da senha.
ler_conexao_sql() {
  local u="$1"
  u="${u#\"}"; u="${u%\"}"
  [[ "$u" == sqlserver://* ]] || { echo 'A conexão não é do SQL Server (esperado sqlserver://...).' >&2; return 2; }
  u="${u#sqlserver://}"
  local alvo="${u%%;*}" resto=""
  [[ "$u" == *";"* ]] && resto="${u#*;}"
  SQL_SERVIDOR="$alvo"; SQL_BANCO=""; SQL_USUARIO=""; SQL_SENHA=""
  [[ "$alvo" =~ ^(.+):([0-9]+)$ ]] && SQL_SERVIDOR="${BASH_REMATCH[1]},${BASH_REMATCH[2]}"
  local nome="" valor="" lendo=0 chave=0 i ch
  resto="$resto;"
  for (( i = 0; i < ${#resto}; i++ )); do
    ch="${resto:$i:1}"
    if (( chave > 0 )); then
      if [[ "$ch" == "}" ]]; then chave=$((chave - 1)); else valor+="$ch"; fi
      continue
    fi
    if [[ "$ch" == ";" ]]; then
      case "${nome,,}" in
        database) SQL_BANCO="$valor" ;;
        user|username) SQL_USUARIO="$valor" ;;
        password) SQL_SENHA="$valor" ;;
      esac
      nome=""; valor=""; lendo=0
    elif (( lendo == 0 )) && [[ "$ch" == "=" ]]; then
      lendo=1
    elif (( lendo == 1 )) && [[ "$ch" == "{" && -z "$valor" ]]; then
      chave=$((chave + 1))
    elif (( lendo == 1 )); then
      valor+="$ch"
    else
      nome+="$ch"
    fi
  done
  [[ -n "$SQL_BANCO" ]] || { echo 'A conexão não informa o banco (database=...).' >&2; return 2; }
}

# ── Estado das rotinas (backup, restauração) ───────────────────────────────────

json_texto() {
  # Barra invertida e aspas escapadas; quebras de linha e tabulação viram espaço (a
  # mensagem é de uma linha só, e assim o JSON nunca fica inválido).
  printf '"%s"' "$(printf '%s' "$1" | tr '\r\n\t' '   ' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')"
}

# gravar_estado ARQUIVO ok|aviso|falha MENSAGEM [chave=valor ...]
# Resultado da última execução em JSON — o que o verificar-instalacao lê e o que um
# monitoramento externo pode olhar. Falha que só aparece num .log não é aviso.
gravar_estado() {
  local arquivo="$1" resultado="$2" mensagem="$3"; shift 3
  case "$resultado" in ok|aviso|falha) ;; *) echo "Resultado inválido: $resultado" >&2; return 2 ;; esac
  local par k v corpo nl=$'\n'
  corpo="  \"resultado\": $(json_texto "$resultado"),$nl  \"quando\": $(json_texto "$(date '+%Y-%m-%dT%H:%M:%S%z')"),$nl  \"mensagem\": $(json_texto "$mensagem")"
  for par in "$@"; do
    k="${par%%=*}"; v="${par#*=}"
    [[ "${k,,}" =~ senha|password|secret|chave ]] && { echo "O estado não guarda credencial ($k)." >&2; return 2; }
    corpo+=",$nl  $(json_texto "$k"): $(json_texto "$v")"
  done
  mkdir -p "$(dirname "$arquivo")"
  printf '{\n%s\n}\n' "$corpo" > "$arquivo"
}

# ── Cópia do backup fora do servidor (B-19) ────────────────────────────────────

# decidir_copia_externa PARAMETRO GUARDADO SEM_COPIA(0|1) [SEM_COPIA_GUARDADO(sim)]
# Define COPIA_DECIDIDA e SEM_COPIA_DECIDIDA (sim|nao). O parâmetro vale mais que o
# guardado; sem parâmetro, o guardado continua (atualização não apaga a cópia). Sem
# destino nenhum, só com dispensa explícita — senão falha com a mensagem de produção.
decidir_copia_externa() {
  local parametro="$1" guardado="$2" sem="${3:-0}" sem_guardado="${4:-}"
  COPIA_DECIDIDA="${parametro:-$guardado}"
  SEM_COPIA_DECIDIDA=nao
  [[ -n "$COPIA_DECIDIDA" ]] && return 0
  if [[ "$sem" == "1" || "$sem_guardado" == "sim" ]]; then SEM_COPIA_DECIDIDA=sim; return 0; fi
  cat >&2 <<'MSG'
Produção exige cópia do backup FORA deste servidor: backup que mora na mesma máquina
não sobrevive à perda dela. Passe --backup-copia-para /mnt/nas/nxt (montado no boot,
pelo fstab) ou, só em homologação/teste, confirme com --sem-copia-externa.
MSG
  return 2
}

# ── Instalação e atualização (B-08, D-09) ──────────────────────────────────────

# Imprime os problemas da pasta de origem (nada = serve). Aceita a pasta construída e a
# do PACOTE de produção (mesmo layout). O Prisma CLI é exigido porque a migração roda
# com ele, local: sem ele o `npx` iria buscar na internet.
validar_origem() {
  local p="$1" v
  [[ -d "$p/apps/api/dist" ]] || echo "sem build da API ($p/apps/api/dist): rode 'npm run build' ou use o pacote de produção"
  [[ -d "$p/apps/web/.next" ]] || echo "sem build do web ($p/apps/web/.next): rode 'npm run build' ou use o pacote de produção"
  v="$(versao_da_pasta "$p")"
  { [[ -n "$v" ]] && comparar_versao "$v" 0.0.0 >/dev/null 2>&1; } || echo "sem versão válida no $p/package.json"
  [[ -f "$p/node_modules/prisma/build/index.js" ]] || echo "sem o Prisma CLI ($p/node_modules/prisma): o pacote precisa trazê-lo para aplicar as migrações sem internet"
  return 0
}

# Código HTTP de uma URL, sem seguir redirecionamento ("000" se não conectou).
curl_codigo() { curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$1" 2>/dev/null || true; }

# aguardar_resposta URL SEGUNDOS — repete até 2xx/3xx ou estourar o prazo. CURL e
# INTERVALO são injetáveis (teste).
aguardar_resposta() {
  local url="$1" segundos="$2" consultar="${CURL:-curl_codigo}" intervalo="${INTERVALO:-3}" codigo limite
  limite=$(( $(date +%s) + segundos ))
  while :; do
    codigo="$("$consultar" "$url")"
    [[ "$codigo" =~ ^[23][0-9][0-9]$ ]] && return 0
    (( $(date +%s) >= limite )) && return 1
    sleep "$intervalo"
  done
}

# Separa a saída do seed (stdin): a senha gerada do administrador vem uma única vez,
# entre linhas de "====". separar_senha_do_seed bloco|resto imprime a parte pedida. O
# instalador guarda o bloco só numa variável, para repeti-lo no fim — nunca em arquivo.
separar_senha_do_seed() {
  awk -v parte="$1" '
    { linhas[NR] = $0 }
    /^[[:space:]]*====+[[:space:]]*$/ && !fechado { if (dentro) { dentro = 0; fechado = 1; fim = NR } else { dentro = 1; ini = NR } }
    END {
      if (!fechado) { ini = 0; fim = -1 }
      for (i = 1; i <= NR; i++) {
        no_bloco = (i >= ini && i <= fim)
        if ((parte == "bloco" && no_bloco) || (parte == "resto" && !no_bloco)) print linhas[i]
      }
    }'
}

# ── Verificação pós-instalação (D-11) ──────────────────────────────────────────
# As mensagens citam só o NOME da variável: a saída do verificar-instalacao vai para
# chamado de suporte, e valor de .env não pode ir junto.

avaliar_env_api() {
  local f="$1" k s
  for k in DATABASE_URL MAIL_ENCRYPTION_KEY WEB_URL; do
    [[ -n "$(ler_env "$f" "$k")" ]] || echo "api.env sem $k"
  done
  s="$(ler_env "$f" AUTH_JWT_SECRET)"
  if [[ -z "$s" ]]; then echo 'api.env sem AUTH_JWT_SECRET'
  elif [[ ${#s} -lt 32 ]]; then echo 'api.env: AUTH_JWT_SECRET curto demais (mínimo 32 caracteres)'; fi
  [[ "$(ler_env "$f" NODE_ENV)" == production ]] || echo 'api.env: NODE_ENV não é production'
  return 0
}

avaliar_env_web() {
  local f="$1" u k
  u="$(ler_env "$f" NXT_API_URL)"
  if [[ -z "$u" ]]; then echo 'web.env sem NXT_API_URL'
  elif ! [[ "$u" =~ ^http://(127\.0\.0\.1|localhost|\[::1\])(:[0-9]+)?/?$ ]]; then echo 'web.env: NXT_API_URL não aponta para esta máquina (127.0.0.1)'; fi
  if [[ -f "$f" ]]; then
    while IFS= read -r k; do [[ -z "$k" ]] || echo "web.env: $k não vale em execução (remova)"; done \
      < <(grep -E '^NEXT_PUBLIC_[A-Za-z0-9_]*=' "$f" | cut -d= -f1 || true)
  fi
  return 0
}

# avaliar_escuta END1 END2 ... — endereço fora do loopback é problema.
avaliar_escuta() {
  local e
  for e in "$@"; do
    [[ -z "$e" || "$e" == 127.0.0.1 || "$e" == ::1 || "$e" == '[::1]' ]] || echo "ouvindo em $e (deveria ser só 127.0.0.1)"
  done
  return 0
}
