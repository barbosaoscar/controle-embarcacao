-- =========================================================
-- Chief Mate Routine – banco de dados (Supabase)
-- Cole este arquivo inteiro no SQL Editor e clique em RUN.
-- Pode rodar de novo sem problema (é idempotente).
-- =========================================================

-- ---------- Perfis de acesso ----------
create table if not exists public.perfis (
  user_id uuid primary key references auth.users(id) on delete cascade,
  papel   text not null check (papel in ('admin','bordo'))
);
alter table public.perfis enable row level security;

create or replace function public.meu_papel() returns text
language sql stable security definer set search_path = public as $$
  select papel from public.perfis where user_id = auth.uid()
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.meu_papel() = 'admin', false)
$$;
create or replace function public.is_bordo() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.meu_papel() in ('admin','bordo'), false)
$$;

drop policy if exists perfis_self on public.perfis;
create policy perfis_self on public.perfis for select using (user_id = auth.uid());

-- ---------- Configurações gerais ----------
create table if not exists public.config (
  chave text primary key,
  valor jsonb not null,
  atualizado_em timestamptz default now()
);
alter table public.config enable row level security;
drop policy if exists config_admin on public.config;
create policy config_admin on public.config for all using (public.is_admin()) with check (public.is_admin());

insert into public.config (chave, valor) values
  ('escala', '{"ancora_embarque":"2026-11-18","dias_bordo":28,"dias_folga":28}'),
  ('embarcacao', '{"nome":"Stim Star Brasil","turma":"B"}'),
  ('bodi_link', '""'),
  ('mnc_rotacao', '["José Viriato","Lourival Wilbert","Rodrigo Rodrigues","Zemir Gomes"]')
on conflict (chave) do nothing;

-- ---------- Embarques (ajustes de data, ex.: dobra ou atraso) ----------
create table if not exists public.embarques (
  id bigserial primary key,
  inicio date not null,
  fim date not null,
  embarcacao text default 'Stim Star Brasil',
  turma text default 'B',
  obs text,
  criado_em timestamptz default now()
);
alter table public.embarques enable row level security;
drop policy if exists embarques_admin on public.embarques;
create policy embarques_admin on public.embarques for all using (public.is_admin()) with check (public.is_admin());

-- ---------- Tripulantes ----------
create table if not exists public.tripulantes (
  id text primary key,               -- ex.: gustavo-batista-lima
  nome text not null,
  cargo text not null,
  categoria text,
  turma text default 'B',
  embarcacao text default 'Stim Star Brasil',
  a_bordo boolean default true,
  ativo boolean default true,
  cpf text, rg text, nascimento date,
  pendencias text,
  ordem int default 99,
  criado_em timestamptz default now()
);
alter table public.tripulantes enable row level security;
drop policy if exists trip_admin on public.tripulantes;
create policy trip_admin on public.tripulantes for all using (public.is_admin()) with check (public.is_admin());

-- Visão do barco: sem CPF/RG/nascimento completos
create or replace view public.tripulantes_bordo as
  select id, nome, cargo, categoria, turma, embarcacao, a_bordo, ativo, ordem,
         case when cpf is null or length(cpf) < 4 then null
              else '***.***.' || right(regexp_replace(cpf,'\D','','g'),5) end as cpf_mascarado
  from public.tripulantes
  where public.is_bordo();
grant select on public.tripulantes_bordo to authenticated;

-- ---------- Planilha de certificados (Controle Geral) ----------
create table if not exists public.certificados (
  id bigserial primary key,
  tripulante_id text not null references public.tripulantes(id) on delete cascade,
  coluna text not null,              -- coluna da planilha (ex.: Z)
  grupo text,                        -- ex.: Bram Academy / NRs
  certificado text not null,         -- nome da coluna
  valor text,                        -- 'Indeter.', '-', ou data dd/mm/aaaa
  validade date,
  arquivo text,                      -- caminho do PDF no storage (futuro)
  atualizado_em timestamptz default now(),
  unique (tripulante_id, coluna)
);
alter table public.certificados enable row level security;
drop policy if exists cert_ler on public.certificados;
create policy cert_ler on public.certificados for select using (public.is_bordo());
drop policy if exists cert_gravar on public.certificados;
create policy cert_gravar on public.certificados for insert with check (public.is_bordo());
drop policy if exists cert_alterar on public.certificados;
create policy cert_alterar on public.certificados for update using (public.is_bordo());
drop policy if exists cert_apagar on public.certificados;
create policy cert_apagar on public.certificados for delete using (public.is_admin());

create table if not exists public.planilha_colunas (
  coluna text primary key,
  ordem int,
  grupo text,
  certificado text,
  sem_validade boolean default false
);
alter table public.planilha_colunas enable row level security;
drop policy if exists pc_ler on public.planilha_colunas;
create policy pc_ler on public.planilha_colunas for select using (public.is_bordo());
drop policy if exists pc_admin on public.planilha_colunas;
create policy pc_admin on public.planilha_colunas for all using (public.is_admin()) with check (public.is_admin());

create table if not exists public.planilha_meta (
  chave text primary key,
  valor text
);
alter table public.planilha_meta enable row level security;
drop policy if exists pm_ler on public.planilha_meta;
create policy pm_ler on public.planilha_meta for select using (public.is_bordo());
drop policy if exists pm_gravar on public.planilha_meta;
create policy pm_gravar on public.planilha_meta for all using (public.is_bordo()) with check (public.is_bordo());

-- ---------- Assinaturas (só o Oscar) ----------
create table if not exists public.assinaturas (
  id bigserial primary key,
  tripulante_id text not null references public.tripulantes(id) on delete cascade,
  tipo text not null,                -- assinatura, assinatura_carimbo, rubrica...
  caminho text not null,             -- caminho no bucket 'assinaturas'
  unique (tripulante_id, caminho)
);
alter table public.assinaturas enable row level security;
drop policy if exists ass_admin on public.assinaturas;
create policy ass_admin on public.assinaturas for all using (public.is_admin()) with check (public.is_admin());

-- ---------- Rotinas marcadas como feitas ----------
create table if not exists public.rotinas_feitas (
  id bigserial primary key,
  rotina_id text not null,
  data_ref date not null,
  feito_em timestamptz default now(),
  unique (rotina_id, data_ref)
);
alter table public.rotinas_feitas enable row level security;
drop policy if exists rf_admin on public.rotinas_feitas;
create policy rf_admin on public.rotinas_feitas for all using (public.is_admin()) with check (public.is_admin());

-- ---------- Formulários gerados ----------
create table if not exists public.formularios (
  id bigserial primary key,
  codigo text not null,              -- 4425, 6302, 1791, 2085
  titulo text,
  data_ref date not null,            -- sexta da semana
  semana int,
  arquivo text,                      -- caminho no bucket 'formularios'
  status text default 'pedido' check (status in ('pedido','gerando','pronto','erro')),
  pedido jsonb default '{}',         -- ajustes pedidos no app (data, nomes)
  erro text,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
alter table public.formularios enable row level security;
drop policy if exists form_admin on public.formularios;
create policy form_admin on public.formularios for all using (public.is_admin()) with check (public.is_admin());

-- ---------- Notificações (iPhone) ----------
create table if not exists public.push_subs (
  id bigserial primary key,
  endpoint text unique not null,
  sub jsonb not null,
  criado_em timestamptz default now()
);
alter table public.push_subs enable row level security;
drop policy if exists push_admin on public.push_subs;
create policy push_admin on public.push_subs for all using (public.is_admin()) with check (public.is_admin());

-- ---------- Arquivos (Storage) ----------
insert into storage.buckets (id, name, public) values
  ('assinaturas','assinaturas', false),
  ('formularios','formularios', false),
  ('certificados','certificados', false)
on conflict (id) do nothing;

drop policy if exists st_assinaturas on storage.objects;
create policy st_assinaturas on storage.objects for all
  using (bucket_id = 'assinaturas' and public.is_admin())
  with check (bucket_id = 'assinaturas' and public.is_admin());

drop policy if exists st_formularios on storage.objects;
create policy st_formularios on storage.objects for all
  using (bucket_id = 'formularios' and public.is_admin())
  with check (bucket_id = 'formularios' and public.is_admin());

drop policy if exists st_cert_ler on storage.objects;
create policy st_cert_ler on storage.objects for select
  using (bucket_id = 'certificados' and public.is_bordo());
drop policy if exists st_cert_gravar on storage.objects;
create policy st_cert_gravar on storage.objects for insert
  with check (bucket_id = 'certificados' and public.is_bordo());
drop policy if exists st_cert_alterar on storage.objects;
create policy st_cert_alterar on storage.objects for update
  using (bucket_id = 'certificados' and public.is_bordo());

-- =========================================================
-- DEPOIS de criar os 2 usuários em Authentication → Users,
-- troque os e-mails abaixo e rode só este bloco:
-- =========================================================
-- insert into public.perfis (user_id, papel)
--   select id, 'admin' from auth.users where email = 'SEU-EMAIL@exemplo.com'
-- on conflict (user_id) do update set papel = excluded.papel;
-- insert into public.perfis (user_id, papel)
--   select id, 'bordo' from auth.users where email = 'bordo@controle-bordo.app'
-- on conflict (user_id) do update set papel = excluded.papel;
