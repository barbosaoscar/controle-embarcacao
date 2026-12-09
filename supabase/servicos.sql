-- =========================================================
-- Serviços de bordo (programação diária, estadias, fotos)
-- Cole no SQL Editor e clique em RUN (pode rodar de novo).
-- =========================================================
create table if not exists public.estadias (
  id bigserial primary key,
  tipo text not null check (tipo in ('Porto','Fundeio')),
  local text,
  inicio date not null,
  fim date,
  criado_em timestamptz default now()
);
alter table public.estadias enable row level security;
drop policy if exists est_admin on public.estadias;
create policy est_admin on public.estadias for all using (public.is_admin()) with check (public.is_admin());

create table if not exists public.servicos (
  id bigserial primary key,
  data date not null,
  titulo text not null,
  categoria text,
  executor text not null default 'BRAM' check (executor in ('BRAM','Terceirizada')),
  empresa text,
  status text not null default 'programado' check (status in ('programado','andamento','concluido','cancelado')),
  obs text,
  grupo uuid,                      -- serviços criados juntos com "repetir"
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create index if not exists servicos_data on public.servicos (data);
alter table public.servicos enable row level security;
drop policy if exists serv_admin on public.servicos;
create policy serv_admin on public.servicos for all using (public.is_admin()) with check (public.is_admin());

create table if not exists public.servico_fotos (
  id bigserial primary key,
  servico_id bigint not null references public.servicos(id) on delete cascade,
  caminho text not null,
  criado_em timestamptz default now()
);
alter table public.servico_fotos enable row level security;
drop policy if exists sf_admin on public.servico_fotos;
create policy sf_admin on public.servico_fotos for all using (public.is_admin()) with check (public.is_admin());

insert into storage.buckets (id, name, public) values ('servicos','servicos', false)
on conflict (id) do nothing;
drop policy if exists st_servicos on storage.objects;
create policy st_servicos on storage.objects for all
  using (bucket_id = 'servicos' and public.is_admin())
  with check (bucket_id = 'servicos' and public.is_admin());

-- ---------- v1.6: situação "Fora de barra", itens automáticos e salvatagem ----------
alter table public.estadias drop constraint if exists estadias_tipo_check;
alter table public.estadias add constraint estadias_tipo_check check (tipo in ('Porto','Fundeio'));
alter table public.servicos add column if not exists auto text;   -- 'limpeza' | 'carga' (criados pelo app)
drop index if exists public.servicos_auto_dia;
create unique index if not exists servicos_auto_unico on public.servicos (data, auto);  -- NULL não conflita

-- Itens da planilha de segurança e salvatagem (vencimentos)
create table if not exists public.itens_seguranca (
  id bigserial primary key,
  item text not null,
  local text,
  tipo text,
  validade date,
  obs text,
  atualizado_em timestamptz default now()
);
alter table public.itens_seguranca enable row level security;
drop policy if exists seg_admin on public.itens_seguranca;
create policy seg_admin on public.itens_seguranca for all using (public.is_admin()) with check (public.is_admin());

-- ---------- v1.7: vencimentos da embarcação (resumo geral) + segurança e salvatagem ----------
alter table public.itens_seguranca add column if not exists origem text not null default 'seguranca';  -- 'embarcacao' | 'seguranca'

-- ---------- v1.9: situação por dia (fora de barra / fundeado / atracado) ----------
-- Cada linha vale a partir daquele dia, até a próxima mudança.
create table if not exists public.situacoes (
  data date primary key,
  tipo text not null check (tipo in ('fora','Fundeio','Porto')),
  local text,
  atualizado_em timestamptz default now()
);
alter table public.situacoes enable row level security;
drop policy if exists sit_admin on public.situacoes;
create policy sit_admin on public.situacoes for all using (public.is_admin()) with check (public.is_admin());
-- traz o que já foi marcado na versão anterior
insert into public.situacoes (data, tipo, local)
  select inicio, tipo, local from public.estadias on conflict (data) do nothing;
insert into public.situacoes (data, tipo)
  select fim + 1, 'fora' from public.estadias where fim is not null on conflict (data) do nothing;

-- ---------- v1.11: situação "Docagem" (também serve para fora de contrato) ----------
alter table public.situacoes drop constraint if exists situacoes_tipo_check;
alter table public.situacoes add constraint situacoes_tipo_check check (tipo in ('fora','Fundeio','Porto','Docagem'));

-- ---------- v1.13: certificados da embarcação importados do sistema da empresa ----------
alter table public.itens_seguranca add column if not exists categoria text;
alter table public.itens_seguranca add column if not exists emissor text;
alter table public.itens_seguranca add column if not exists numero text;
alter table public.itens_seguranca add column if not exists pasta text;
alter table public.itens_seguranca add column if not exists emissao date;

-- ---------- v1.13: resumo de manuais e procedimentos (revisões Unisea) ----------
create table if not exists public.manuais (
  doc_no text primary key,
  nome text,
  secao text,
  tipo text,
  rev text,
  data_rev date,
  dono text,
  aplica text,
  status text,
  rev_ant text,
  data_ant date,
  mudou_em date,
  novo boolean default false,
  acompanhar boolean default false
);
alter table public.manuais enable row level security;
drop policy if exists manuais_admin on public.manuais;
create policy manuais_admin on public.manuais for all using (public.is_admin()) with check (public.is_admin());

-- ---------- v1.15: PDFs dos certificados da tripulação ----------
-- Arquivos ficam no bucket privado 'certificados': entrada/<arquivo> enquanto é lido, depois <tripulante>/<coluna>/<arquivo>.
create table if not exists public.cert_arquivos (
  id bigserial primary key,
  tripulante_id text not null references public.tripulantes(id) on delete cascade,
  coluna text not null,
  caminho text not null,
  nome_original text,
  emissao date,
  validade date,
  numero text,
  atual boolean default true,
  enviado_por text,
  criado_em timestamptz default now()
);
create index if not exists cert_arquivos_trip on public.cert_arquivos (tripulante_id, coluna);
alter table public.cert_arquivos enable row level security;
drop policy if exists ca_ler on public.cert_arquivos;
create policy ca_ler on public.cert_arquivos for select using (public.is_bordo());
drop policy if exists ca_gravar on public.cert_arquivos;
create policy ca_gravar on public.cert_arquivos for insert with check (public.is_bordo());
drop policy if exists ca_alterar on public.cert_arquivos;
create policy ca_alterar on public.cert_arquivos for update using (public.is_bordo());
-- Versões antigas do Oscar nunca são apagadas pelo app; as dos outros são substituídas.
drop policy if exists ca_apagar on public.cert_arquivos;
create policy ca_apagar on public.cert_arquivos for delete
  using (public.is_admin() or (public.is_bordo() and tripulante_id <> 'oscar-barbosa-dos-santos-neto'));

drop policy if exists st_cert_apagar on storage.objects;
create policy st_cert_apagar on storage.objects for delete
  using (bucket_id = 'certificados' and (public.is_admin()
         or (public.is_bordo() and name not like 'oscar-barbosa-dos-santos-neto/%')));

-- ---------- v1.19: nome curto do tripulante (padrão das pastas e arquivos: "CZA Gustavo Batista") ----------
alter table public.tripulantes add column if not exists nome_curto text;
create or replace view public.tripulantes_bordo as
  select id, nome, cargo, categoria, turma, embarcacao, a_bordo, ativo, ordem,
         case when cpf is null or length(cpf) < 4 then null
              else '***.***.' || right(regexp_replace(cpf,'\D','','g'),5) end as cpf_mascarado,
         nome_curto
  from public.tripulantes
  where public.is_bordo();
grant select on public.tripulantes_bordo to authenticated;

-- ---------- v1.23: login do barco (PIN) cadastra tripulantes e marca embarque/desembarque ----------
-- Por função (não por política de tabela) para o barco nunca ler CPF/RG dos outros.
drop policy if exists trip_bordo_inserir on public.tripulantes;
drop policy if exists trip_bordo_alterar on public.tripulantes;
create or replace function public.bordo_tripulante(p_id text, p_dados jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_bordo() then raise exception 'sem permissão'; end if;
  if exists (select 1 from public.tripulantes where id = p_id) then
    update public.tripulantes set
      nome       = coalesce(p_dados->>'nome', nome),
      nome_curto = case when p_dados ? 'nome_curto' then p_dados->>'nome_curto' else nome_curto end,
      cargo      = coalesce(p_dados->>'cargo', cargo),
      categoria  = case when p_dados ? 'categoria' then p_dados->>'categoria' else categoria end,
      turma      = coalesce(p_dados->>'turma', turma),
      a_bordo    = coalesce((p_dados->>'a_bordo')::boolean, a_bordo),
      ativo      = coalesce((p_dados->>'ativo')::boolean, ativo)
    where id = p_id;
  else
    insert into public.tripulantes (id, nome, nome_curto, cargo, categoria, turma, a_bordo, ativo, ordem, pendencias, cpf, rg, nascimento)
    values (p_id, p_dados->>'nome', p_dados->>'nome_curto', p_dados->>'cargo', p_dados->>'categoria', coalesce(p_dados->>'turma', 'B'),
            coalesce((p_dados->>'a_bordo')::boolean, true), true, coalesce((p_dados->>'ordem')::int, 50), p_dados->>'pendencias',
            p_dados->>'cpf', p_dados->>'rg', nullif(p_dados->>'nascimento', '')::date);
  end if;
end $$;
revoke all on function public.bordo_tripulante(text, jsonb) from public;
grant execute on function public.bordo_tripulante(text, jsonb) to authenticated;

-- ---------- v1.24: QR code com a pasta pessoal de cada tripulante (só leitura) ----------
create table if not exists public.tripulante_links (
  token text primary key,
  tripulante_id text not null references public.tripulantes(id) on delete cascade,
  ativo boolean default true,
  criado_em timestamptz default now(),
  ultimo_acesso timestamptz
);
create index if not exists tl_trip on public.tripulante_links (tripulante_id);
alter table public.tripulante_links enable row level security;
drop policy if exists tl_bordo on public.tripulante_links;
create policy tl_bordo on public.tripulante_links for all using (public.is_bordo()) with check (public.is_bordo());

-- ---------- v1.26: PIN dos documentos pessoais na pasta do QR ----------
-- O QR mostra só certificados/ASO/vacinas/CIR. RG, CPF, título, passaporte etc. só com o PIN do tripulante.
create extension if not exists pgcrypto with schema extensions;
create table if not exists public.tripulante_pin (
  tripulante_id text primary key references public.tripulantes(id) on delete cascade,
  pin_hash text not null,
  erros int default 0,
  bloqueado_ate timestamptz,
  definido_em timestamptz default now()
);
alter table public.tripulante_pin enable row level security;   -- sem políticas: só as funções abaixo mexem

create or replace function public.definir_pin(p_trip text, p_pin text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_bordo() then raise exception 'sem permissão'; end if;
  if p_pin !~ '^[0-9]{4,6}$' then raise exception 'O PIN deve ter de 4 a 6 números'; end if;
  insert into public.tripulante_pin (tripulante_id, pin_hash, erros, bloqueado_ate, definido_em)
  values (p_trip, extensions.crypt(p_pin, extensions.gen_salt('bf')), 0, null, now())
  on conflict (tripulante_id) do update set pin_hash = excluded.pin_hash, erros = 0, bloqueado_ate = null, definido_em = now();
end $$;
revoke all on function public.definir_pin(text, text) from public;
grant execute on function public.definir_pin(text, text) to authenticated;

create or replace function public.tem_pin(p_trip text)
returns boolean language sql security definer set search_path = public as $$
  select public.is_bordo() and exists (select 1 from public.tripulante_pin where tripulante_id = p_trip);
$$;
revoke all on function public.tem_pin(text) from public;
grant execute on function public.tem_pin(text) to authenticated;

-- Usada só pela Edge Function pasta-tripulante (chave de serviço). 5 erros = bloqueio de 15 minutos.
create or replace function public.pasta_conferir_pin(p_token text, p_pin text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_trip text; r public.tripulante_pin;
begin
  select tripulante_id into v_trip from public.tripulante_links where token = p_token and ativo;
  if v_trip is null then return 'link'; end if;
  select * into r from public.tripulante_pin where tripulante_id = v_trip;
  if r is null then return 'sem_pin'; end if;
  if r.bloqueado_ate is not null and r.bloqueado_ate > now() then return 'bloqueado'; end if;
  if extensions.crypt(coalesce(p_pin, ''), r.pin_hash) = r.pin_hash then
    update public.tripulante_pin set erros = 0, bloqueado_ate = null where tripulante_id = v_trip;
    return 'ok';
  end if;
  if r.erros + 1 >= 5 then
    update public.tripulante_pin set erros = 0, bloqueado_ate = now() + interval '15 minutes' where tripulante_id = v_trip;
    return 'bloqueado';
  end if;
  update public.tripulante_pin set erros = r.erros + 1 where tripulante_id = v_trip;
  return 'errado:' || (5 - r.erros - 1);
end $$;
revoke all on function public.pasta_conferir_pin(text, text) from public, anon, authenticated;
grant execute on function public.pasta_conferir_pin(text, text) to service_role;

-- v1.36: certificado que não precisa mais renovar (continua no banco, só não cobra)
alter table public.certificados add column if not exists ignorar boolean not null default false;

-- v1.38: verificação automática dos PDFs (endireitar e marcar avulsos da Marinha/vacina)
alter table public.cert_arquivos add column if not exists secao text;
alter table public.cert_arquivos add column if not exists verificado boolean not null default false;

-- v1.39: treinamentos práticos feitos a bordo (parte online pendente)
create table if not exists public.treinamentos_praticos (
  id bigserial primary key,
  tripulante_id text not null references public.tripulantes(id) on delete cascade,
  coluna text not null, data date not null, criado_em timestamptz not null default now(),
  unique (tripulante_id, coluna, data));
alter table public.treinamentos_praticos enable row level security;
