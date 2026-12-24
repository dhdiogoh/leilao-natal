#!/usr/bin/env bash
# Sobe um Postgres descartável na porta 54329 e aplica stubs + migrations.
set -e
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
DADOS=/var/lib/leilao-pg
if ! $BIN/pg_isready -q -p 54329 -h 127.0.0.1; then
  rm -rf $DADOS && mkdir -p $DADOS && chown postgres $DADOS
  su postgres -c "$BIN/initdb -D $DADOS/d -A trust -E UTF8 >/dev/null"
  su postgres -c "$BIN/pg_ctl -D $DADOS/d -o '-p 54329 -c listen_addresses=127.0.0.1 -c max_connections=200 -k $DADOS' -l $DADOS/log start >/dev/null"
fi
PSQL="psql -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 54329 -U postgres"
$PSQL -d postgres -c "drop database if exists leilao with (force)" -c "create database leilao"
$PSQL -d leilao -f "$RAIZ/scripts/local/stubs.sql"
for f in "$RAIZ"/supabase/migrations/*.sql; do $PSQL -d leilao -f "$f"; done
$PSQL -d leilao -c "insert into auth.users values ('00000000-0000-0000-0000-0000000000aa','admin@teste.local'), ('00000000-0000-0000-0000-0000000000bb','intruso@teste.local'); insert into public.admins values ('00000000-0000-0000-0000-0000000000aa');"
echo "Banco local pronto"
