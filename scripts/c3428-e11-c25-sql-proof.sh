#!/usr/bin/env bash
# Prova SQL da C25 (#3428 E11: biblioteca de cartilhas e documentos) num Postgres LOCAL descartável, com auth e storage simulados.
# Uso: scripts/c3428-e11-c25-sql-proof.sh [porta]   ·   MUTA=1 roda as quebras de propósito.
set -euo pipefail
PORT="${1:-55925}"; BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | sort -V | tail -1)")"; ROOT="$(cd "$(dirname "$0")/.." && pwd)"; D="/var/tmp/dizevolv-ops/pg-c3428c25-$$"
mkdir -p "$D" && chown postgres "$D"
trap 'su postgres -s /bin/bash -c "$BIN/pg_ctl -D $D/data -m immediate stop >/dev/null 2>&1 || true"; rm -rf "$D"' EXIT
ss -ltn | grep -q ":$PORT " && { echo "porta $PORT ocupada" >&2; exit 2; }
su postgres -s /bin/bash -c "$BIN/initdb -D $D/data -A trust -U postgres -E UTF8 >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D -c listen_addresses=127.0.0.1' -l $D/log -w start >/dev/null"
P=(psql -h 127.0.0.1 -p "$PORT" -U postgres -q -v ON_ERROR_STOP=1); M="$ROOT/supabase/migrations"; NEW="$M/20261224260000_c3428_e11_biblioteca_cartilhas.sql"; G="$M/20261217150000_c3183_guia_ic.sql"
export PGOPTIONS="-c client_min_messages=warning"
{ cat <<'SQL'
create role anon; create role authenticated; create role service_role; create schema private; create schema storage; grant usage on schema private, storage, public to anon, authenticated;
create table public.profiles (id uuid primary key, full_name text);
create table public.clinics (id uuid primary key, name text, owner_profile_id uuid);
create table public.professionals (id uuid primary key default gen_random_uuid(), clinic_id uuid, profile_id uuid, status text);
create table public.clinic_staff_roles (professional_id uuid, clinic_id uuid, role text);
create table public.schema_migration_log (version text primary key, filename text, description text, session text);
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb);
alter table storage.objects enable row level security; grant select, insert on storage.objects to authenticated;
create function private.current_profile_id() returns uuid language sql stable as $$ select nullif(current_setting('test.profile', true), '')::uuid $$;
create function private.is_clinic_admin(p_clinic uuid) returns boolean language sql stable security definer as $$ select exists (select 1 from public.clinics c where c.id = p_clinic and c.owner_profile_id = private.current_profile_id()) $$;
create function private.fin_has_role(p_clinic uuid, p_roles text[], p_unit uuid default null) returns boolean language sql stable security definer as $$ select exists (select 1 from public.professionals pr join public.clinic_staff_roles r on r.professional_id = pr.id where pr.profile_id = private.current_profile_id() and r.clinic_id = p_clinic and r.role = any (p_roles)) $$;
insert into public.profiles values ('00000000-0000-0000-0000-0000000000f1','Admin A'),('00000000-0000-0000-0000-0000000000f2','Pro A'),('00000000-0000-0000-0000-0000000000f3','Recepção A'),('00000000-0000-0000-0000-0000000000f4','Admin B');
insert into public.clinics values ('00000000-0000-0000-0000-0000000000a1','A','00000000-0000-0000-0000-0000000000f1'),('00000000-0000-0000-0000-0000000000b1','B','00000000-0000-0000-0000-0000000000f4');
insert into public.professionals (id, clinic_id, profile_id) values ('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000f2'),('00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000f3');
insert into public.clinic_staff_roles values ('00000000-0000-0000-0000-0000000000e3','00000000-0000-0000-0000-0000000000a1','recepcao');
SQL
sed -n '/^create or replace function private.library_clinical_staff/,/^\$\$;/p' "$M/20261204100000_c2055_e1_biblioteca_mobilidade.sql"
sed -n '/^create or replace function private.guide_library_valid/,/^end \$\$;/p;/^create table if not exists public.guide_library_models/,/^create policy guide_library_models_select/p' "$G"
sed -n '/^insert into public.guide_library_models/,/\$seed\$::jsonb/p' "$G" | sed '$s/$/ from public.clinics c where c.name = '"'A'"';/'
} > "$D/base.sql"; chmod 755 "$D"; chmod 644 "$D/base.sql"
"${P[@]}" -c "create database base template template0 encoding 'UTF8'"; "${P[@]}" -d base -f "$D/base.sql"
run() { "${P[@]}" -c "drop database if exists $1" -c "create database $1 template base"; "${P[@]}" -d "$1" -f "$2" && "${P[@]}" -d "$1" -f "$2" || return 1; OUT="$("${P[@]}" -d "$1" -1 -At -f "$ROOT/scripts/c3428-e11-c25-proof.sql" 2>&1)" || return 1; tail -1 <<<"$OUT" | grep -q '^FIM|.*|0$'; }
if run t "$NEW"; then echo "PROVA SQL OK (C25): $(tail -1 <<<"$OUT")"; else echo "PROVA COM FALHAS"; tail -20 <<<"${OUT:-}"; exit 1; fi
[ "${MUTA:-0}" = 1 ] || exit 0
mut() { python3 - "$NEW" "$D/m.sql" "$2" "$3" <<'PY'
import sys
s=open(sys.argv[1]).read(); assert sys.argv[3] in s, sys.argv[3]; open(sys.argv[2],'w').write(s.replace(sys.argv[3], sys.argv[4]))
PY
OUT=""; if run m "$D/m.sql" >/dev/null 2>&1; then echo "QUEBRA NÃO PEGA: $1"; exit 1; else echo "quebra pega: $1"; fi; }
mut "qualquer um muda" "select p_clinic is not null and private.current_profile_id() is not null and (" "select true or ("
mut "outra clínica lê arquivos" "using (bucket_id = 'clinic-library' and private.booklet_reader(private.booklet_path_clinic(name)))" "using (true)"
mut "Recepção lê documentos" "for select to authenticated using (private.booklet_reader(clinic_id))" "for select to authenticated using (true)"
mut "texto sem limite" "and char_length(a) <= greatest(ceil(char_length(b) * 1.3)::int, char_length(b) + 30)" ""
mut "referência editável" "'essenciais_titulo','conforme_titulo'" "'essenciais_titulo','conforme_titulo','referencias'"
mut "duas versões ativas" "set active = false, updated_at" "set updated_at"
mut "arquivo inexistente aceito" "if v_size is null then raise exception 'FILE_NOT_FOUND' using errcode = '22023'; end if;" "v_size := coalesce(v_size, 1);"
