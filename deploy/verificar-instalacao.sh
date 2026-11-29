#!/usr/bin/env bash
# Confere a instalação do Nxt no Linux e termina com um resultado único: TUDO CERTO
# ou a lista do que falhou (D-11). Equivalente ao verificar-instalacao.ps1.
#
# Quem instala não é quem desenvolveu. A saída pode ir para o chamado de suporte — por
# isso NUNCA mostra valor de .env, só o nome do que falta.
#
# Confere: serviços (ativos, habilitados, usuário), permissões (a mesma tabela que o
# instalador aplica), variáveis obrigatórias, portas só em 127.0.0.1, /api/health e o
# web, versão, retenção do log, cron de backup, último backup e último teste de
# restauração.
#
# Uso:  sudo /opt/nxt/deploy/verificar-instalacao.sh [--root /opt/nxt] [--versao-esperada 3.0.0]
# Código de saída: 0 = tudo certo (avisos não reprovam), 1 = alguma falha.

set -uo pipefail

ROOT=/opt/nxt
CONFIG_DIR=/etc/nxt
USUARIO=nxt
VERSAO_ESPERADA=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --root) ROOT="$2"; shift 2 ;;
    --usuario) USUARIO="$2"; shift 2 ;;
    --versao-esperada) VERSAO_ESPERADA="$2"; shift 2 ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) echo "Opção desconhecida: $1" >&2; exit 2 ;;
  esac
done

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=linux/nxt-comum.sh
. "$AQUI/linux/nxt-comum.sh"

FALHAS=0
AVISOS=0
item_ok()    { printf '  [OK]    %s\n' "$1"; }
item_falha() { FALHAS=$((FALHAS + 1)); printf '  [FALHA] %s\n' "$1"; }
item_aviso() { AVISOS=$((AVISOS + 1)); printf '  [AVISO] %s\n' "$1"; }
secao()      { printf '\n%s\n' "$1"; }

[[ $EUID -eq 0 ]] || { echo 'Rode como root: os arquivos de configuração só são legíveis por root.' >&2; exit 1; }

echo "Verificação da instalação do Nxt em $ROOT — $(date '+%F %H:%M')"

# ── Serviços ───────────────────────────────────────────────────────────────────
secao 'Serviços'
for svc in nxt-api nxt-web; do
  if ! systemctl cat "$svc" >/dev/null 2>&1; then item_falha "$svc não está instalado"; continue; fi
  if systemctl is-active --quiet "$svc"; then item_ok "$svc ativo"; else item_falha "$svc está $(systemctl is-active "$svc")"; fi
  if systemctl is-enabled --quiet "$svc"; then item_ok "$svc inicia com o sistema"; else item_aviso "$svc não está habilitado no boot"; fi
  u="$(systemctl show -p User --value "$svc")"
  if [[ "$u" == "$USUARIO" ]]; then item_ok "$svc roda como $u"; else item_falha "$svc roda como '${u:-root}' (esperado $USUARIO)"; fi
done

# ── Permissões ─────────────────────────────────────────────────────────────────
secao 'Permissões'
GRUPO_SQL=""
getent group mssql >/dev/null 2>&1 && GRUPO_SQL=mssql
while read -r caminho dono modo; do
  if [[ ! -e "$caminho" ]]; then item_falha "$caminho não existe"; continue; fi
  atual="$(stat -c '%U:%G %a' "$caminho")"
  if [[ "$atual" == "$dono $modo" ]]; then item_ok "$caminho ($atual)"; else item_falha "$caminho está $atual, esperado $dono $modo"; fi
done < <(permissoes_esperadas "$ROOT" "$CONFIG_DIR" "$USUARIO" "$GRUPO_SQL")
GRAVAVEIS="$(find "$ROOT/apps" "$ROOT/packages" "$ROOT/node_modules" "$ROOT/deploy" -maxdepth 3 \( ! -user root -o -perm /022 \) \
  ! -path "$ROOT/apps/web/.next/cache*" 2>/dev/null | head -5)"
if [[ -z "$GRAVAVEIS" ]]; then item_ok 'aplicação só gravável por root'
else item_falha "há arquivo da aplicação gravável por outro usuário (ex.: $(printf '%s' "$GRAVAVEIS" | head -1))"; fi

# ── Configuração ───────────────────────────────────────────────────────────────
secao 'Configuração (só nomes, nunca valores)'
FALTAS="$(avaliar_env_api "$CONFIG_DIR/api.env"; avaliar_env_web "$CONFIG_DIR/web.env")"
URL_MIGR="$(ler_env "$CONFIG_DIR/backup.env" DATABASE_URL_MIGRACAO)"
if [[ -z "$URL_MIGR" ]]; then
  FALTAS+=$'\nbackup.env sem DATABASE_URL_MIGRACAO (login de manutenção)'
else
  ler_conexao_sql "$URL_MIGR" 2>/dev/null; U_MIGR="$SQL_USUARIO"
  ler_conexao_sql "$(ler_env "$CONFIG_DIR/api.env" DATABASE_URL)" 2>/dev/null
  [[ "$SQL_USUARIO" != "$U_MIGR" ]] || FALTAS+=$'\napi.env e backup.env usam o MESMO login do banco (a aplicação deve usar o nxt_app, sem DDL)'
fi
FALTAS="$(printf '%s\n' "$FALTAS" | sed '/^$/d')"
if [[ -z "$FALTAS" ]]; then item_ok 'api.env, web.env e backup.env com o obrigatório'
else while IFS= read -r f; do item_falha "$f"; done <<< "$FALTAS"; fi
if [[ -n "$(ler_env "$CONFIG_DIR/backup.env" BACKUP_COPIA_PARA)" ]]; then item_ok 'cópia externa do backup configurada'
elif [[ "$(ler_env "$CONFIG_DIR/backup.env" BACKUP_SEM_COPIA_EXTERNA)" == sim ]]; then item_aviso 'cópia externa do backup DISPENSADA (aceitável só em homologação/teste)'
else item_falha 'sem cópia externa do backup e sem dispensa'; fi
if [[ -n "$(ler_env "$CONFIG_DIR/backup.env" BACKUP_CERTIFICADO)" ]]; then item_ok 'backup cifrado (certificado configurado)'
else item_aviso 'backup sem cifra (BACKUP_CERTIFICADO vazio)'; fi
if [[ -f /etc/systemd/journald@nxt.conf ]]; then item_ok 'retenção do log: /etc/systemd/journald@nxt.conf'
else item_aviso 'sem /etc/systemd/journald@nxt.conf (vale a retenção geral do journald)'; fi

# ── Rede e resposta ────────────────────────────────────────────────────────────
secao 'Rede e resposta'
PORTA_API="$(ler_env "$CONFIG_DIR/api.env" PORT)"; PORTA_API="${PORTA_API:-3001}"
PORTA_WEB="$(ler_env "$CONFIG_DIR/web.env" PORT)"; PORTA_WEB="${PORTA_WEB:-3000}"
for p in "$PORTA_API" "$PORTA_WEB"; do
  mapfile -t ENDS < <(ss -ltnH "sport = :$p" 2>/dev/null | awk '{print $4}' | sed 's/:[0-9]*$//; s/^\[//; s/\]$//' | sort -u)
  if [[ ${#ENDS[@]} -eq 0 ]]; then item_falha "nada ouvindo na porta $p"; continue; fi
  PROB="$(avaliar_escuta "${ENDS[@]}")"
  if [[ -z "$PROB" ]]; then item_ok "porta $p só em ${ENDS[*]}"; else item_falha "porta $p $(printf '%s' "$PROB" | paste -sd';' -)"; fi
done
C="$(curl_codigo "http://127.0.0.1:$PORTA_API/api/health")"
[[ "$C" == 200 ]] && item_ok '/api/health respondeu 200' || item_falha "/api/health respondeu ${C:-nada}"
C="$(curl_codigo "http://127.0.0.1:$PORTA_WEB/")"
[[ "$C" =~ ^[23][0-9][0-9]$ ]] && item_ok "web respondeu $C" || item_falha "web respondeu ${C:-nada}"

# ── Versão ─────────────────────────────────────────────────────────────────────
secao 'Versão'
V="$(versao_da_pasta "$ROOT")"
if [[ -z "$V" ]]; then item_falha "não consegui ler a versão em $ROOT/package.json"
elif [[ -n "$VERSAO_ESPERADA" && "$(comparar_versao "$V" "$VERSAO_ESPERADA")" != 0 ]]; then item_falha "versão instalada $V, esperada $VERSAO_ESPERADA"
else item_ok "versão instalada: $V"; fi

# ── Backup ─────────────────────────────────────────────────────────────────────
secao 'Backup'
if [[ -f /etc/cron.d/nxt-backup ]] && grep -q 'backup-nxt.sh' /etc/cron.d/nxt-backup && grep -q 'test-restore.sh' /etc/cron.d/nxt-backup; then
  item_ok 'backup e teste de restauração agendados (/etc/cron.d/nxt-backup)'
else item_falha 'backup não agendado (/etc/cron.d/nxt-backup)'; fi

conferir_estado() {
  local arquivo="$1" nome="$2" horas="$3" resultado quando mensagem idade
  [[ -f "$arquivo" ]] || { item_falha "$nome nunca rodou ($arquivo não existe)"; return; }
  resultado="$(sed -n 's/^[[:space:]]*"resultado": "\(.*\)",\{0,1\}$/\1/p' "$arquivo" | head -1)"
  quando="$(sed -n 's/^[[:space:]]*"quando": "\(.*\)",\{0,1\}$/\1/p' "$arquivo" | head -1)"
  mensagem="$(sed -n 's/^[[:space:]]*"mensagem": "\(.*\)",\{0,1\}$/\1/p' "$arquivo" | head -1)"
  idade=$(( ($(date +%s) - $(date -d "$quando" +%s 2>/dev/null || echo 0)) / 3600 ))
  if [[ "$resultado" == falha ]]; then item_falha "último $nome FALHOU em $quando: $mensagem"
  elif (( idade > horas )); then item_falha "último $nome há $idade h (limite $horas h)"
  elif [[ "$resultado" == aviso ]]; then item_aviso "último $nome com aviso: $mensagem"
  else item_ok "último $nome ok em $quando"; fi
}
conferir_estado "$ROOT/logs/backup-estado.json" backup 26
conferir_estado "$ROOT/logs/restore-estado.json" 'teste de restauração' $((24 * 35))

# ── Resultado ──────────────────────────────────────────────────────────────────
echo ''
if [[ $FALHAS -gt 0 ]]; then
  echo "FALHOU: $FALHAS item(ns) com falha, $AVISOS aviso(s)."
  exit 1
fi
if [[ $AVISOS -gt 0 ]]; then echo "TUDO CERTO, com $AVISOS aviso(s)."; else echo 'TUDO CERTO.'; fi
exit 0
