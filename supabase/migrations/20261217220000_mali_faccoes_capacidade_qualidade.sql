-- Capacidade e qualidade das facções.
-- Capacidade = quantas peças a facção comporta ao mesmo tempo (faccoes.capacidade, já existente).
-- Ocupação = peças em aberto nela agora / capacidade. Qualidade = indicadores dos retornos e da inspeção + avaliação manual.

create table if not exists mali.avaliacoes_faccao (
  id uuid primary key default gen_random_uuid(),
  faccao_id bigint not null references mali.faccoes(id),
  data date not null default current_date,
  acabamento smallint not null check (acabamento between 1 and 5),
  prazo smallint not null check (prazo between 1 and 5),
  comunicacao smallint not null check (comunicacao between 1 and 5),
  obs text,
  criado_em timestamptz not null default now(),
  por uuid default auth.uid()
);
create index if not exists avaliacoes_faccao_fac on mali.avaliacoes_faccao(faccao_id, data desc);
alter table mali.avaliacoes_faccao enable row level security;
create policy leitura_usuarios on mali.avaliacoes_faccao for select to authenticated using ((select mali.eh_usuario()));
grant select on mali.avaliacoes_faccao to authenticated;

-- Quem cuida das facções ou da qualidade pode mexer
create or replace function mali._exigir_faccao_ou_qualidade() returns void
language plpgsql stable security definer set search_path to '' as $$
begin
  if not (mali.tem_perfil('faccao') or mali.tem_perfil('qualidade') or mali.tem_perfil('supervisor')) then
    raise exception 'Acesso negado: esta ação exige o perfil "faccao", "qualidade" ou "supervisor".' using errcode = '42501';
  end if;
end $$;

create or replace function mali.definir_capacidade(p_faccao_id bigint, p_capacidade int)
returns void language plpgsql security definer set search_path to '' as $$
begin
  perform mali._exigir_faccao_ou_qualidade();
  if p_capacidade is not null and (p_capacidade < 0 or p_capacidade > 100000) then raise exception 'Capacidade inválida.'; end if;
  update mali.faccoes set capacidade = nullif(p_capacidade, 0) where id = p_faccao_id;
  if not found then raise exception 'Facção não encontrada.'; end if;
  perform mali._audit('definir_capacidade', 'faccoes', p_faccao_id::text, jsonb_build_object('capacidade', p_capacidade));
end $$;

create or replace function mali.avaliar_faccao(p_faccao_id bigint, p_acabamento int, p_prazo int, p_comunicacao int, p_obs text default null, p_data date default null)
returns uuid language plpgsql security definer set search_path to '' as $$
declare v uuid;
begin
  perform mali._exigir_faccao_ou_qualidade();
  if not exists (select 1 from mali.faccoes where id = p_faccao_id) then raise exception 'Facção não encontrada.'; end if;
  insert into mali.avaliacoes_faccao(faccao_id, data, acabamento, prazo, comunicacao, obs)
  values (p_faccao_id, coalesce(p_data, mali.hoje()), p_acabamento, p_prazo, p_comunicacao, nullif(trim(p_obs), ''))
  returning id into v;
  perform mali._audit('avaliar_faccao', 'avaliacoes_faccao', v::text, jsonb_build_object('faccao_id', p_faccao_id, 'acabamento', p_acabamento, 'prazo', p_prazo, 'comunicacao', p_comunicacao));
  return v;
end $$;

create or replace function mali.excluir_avaliacao_faccao(p_id uuid)
returns void language plpgsql security definer set search_path to '' as $$
begin
  perform mali._exigir_faccao_ou_qualidade();
  delete from mali.avaliacoes_faccao where id = p_id;
  if not found then raise exception 'Avaliação não encontrada.'; end if;
  perform mali._audit('excluir_avaliacao_faccao', 'avaliacoes_faccao', p_id::text, '{}'::jsonb);
end $$;

-- Painel: uma linha por facção ativa com ocupação (agora) e qualidade (últimos p_dias)
create or replace function mali.painel_faccoes(p_dias int default 90) returns jsonb
language sql stable security invoker set search_path to '' as $$
with per as (select mali.hoje() - greatest(coalesce(p_dias, 90), 7) as di, mali.hoje() as df),
abertos as (
  select e.faccao_id, e.id, e.criado_em, e.previsao,
         e.qtd - coalesce((select sum(r.qtd) from mali.retornos r where r.envio_id = e.id), 0) as saldo
  from mali.envios e
  where e.data_retorno is null
    and not exists (select 1 from mali.auditoria_itens o where o.tipo = 'ENVIO' and o.ref_id = e.id and o.situacao = 'OCULTO')
),
ab as (
  select faccao_id, sum(saldo) pecas, count(*) envios,
         sum(saldo) filter (where previsao < mali.hoje()) atrasado,
         max(mali.hoje() - criado_em::date) mais_antigo,
         min(previsao) filter (where previsao >= mali.hoje()) proxima
  from abertos where saldo > 0 group by faccao_id
),
ret as (
  select e.faccao_id, sum(r.qtd) retornado, sum(coalesce(r.qtd_defeito, 0)) defeito,
         round(sum((r.data_retorno - e.criado_em::date) * r.qtd)::numeric / nullif(sum(r.qtd), 0), 1) lead_dias,
         round(100.0 * sum(r.qtd) filter (where r.data_retorno <= e.previsao) / nullif(sum(r.qtd) filter (where e.previsao is not null), 0)) pontual_pct
  from mali.retornos r join mali.envios e on e.id = r.envio_id, per
  where r.data_retorno between per.di and per.df group by e.faccao_id
),
insp as (
  select et.faccao_id, sum(et.qtd) inspecionado, sum(coalesce(et.qtd_aprovada, 0)) aprovado,
         sum(coalesce(et.qtd_conserto, 0)) conserto, sum(coalesce(et.qtd_perda, 0)) perda
  from mali.etapas et, per
  where et.tipo = 'INSPEÇÃO' and et.fim is not null and et.faccao_id is not null
    and et.fim::date between per.di and per.df and coalesce(et.obs, '') not ilike '%implanta%'
  group by et.faccao_id
),
oc as (
  select e.faccao_id, count(*) ocorrencias from mali.envios e, per
  where nullif(trim(e.ocorrencia), '') is not null and e.criado_em::date >= per.di group by e.faccao_id
),
env as (
  select e.faccao_id, sum(e.qtd) enviado from mali.envios e, per where e.criado_em::date between per.di and per.df group by e.faccao_id
),
av as (
  select faccao_id, count(*) n, max(data) ultima,
         round(avg(acabamento), 1) acabamento, round(avg(prazo), 1) prazo, round(avg(comunicacao), 1) comunicacao,
         round(avg((acabamento + prazo + comunicacao) / 3.0), 1) media
  from (select a.*, row_number() over (partition by faccao_id order by data desc, criado_em desc) rn from mali.avaliacoes_faccao a) x
  where rn <= 5 group by faccao_id
),
base as (
  select f.id, f.nome, f.interna, f.capacidade, f.maquinas,
    coalesce(ab.pecas, 0) em_aberto, coalesce(ab.envios, 0) envios_abertos, coalesce(ab.atrasado, 0) atrasado,
    ab.mais_antigo, ab.proxima,
    coalesce(env.enviado, 0) enviado,
    coalesce(ret.retornado, 0) retornado, coalesce(ret.defeito, 0) defeito, ret.lead_dias, ret.pontual_pct,
    coalesce(insp.inspecionado, 0) inspecionado, coalesce(insp.conserto, 0) conserto, coalesce(insp.perda, 0) perda,
    coalesce(oc.ocorrencias, 0) ocorrencias,
    av.n aval_n, av.ultima aval_ultima, av.acabamento aval_acabamento, av.prazo aval_prazo, av.comunicacao aval_comunicacao, av.media aval_media
  from mali.faccoes f
  left join ab on ab.faccao_id = f.id left join ret on ret.faccao_id = f.id left join insp on insp.faccao_id = f.id
  left join oc on oc.faccao_id = f.id left join env on env.faccao_id = f.id left join av on av.faccao_id = f.id
  where f.ativo or ab.pecas > 0
),
calc as (
  select b.*,
    case when b.capacidade > 0 then round(100.0 * b.em_aberto / b.capacidade) end ocupacao_pct,
    case when b.retornado > 0 then round(100.0 * b.defeito / b.retornado, 1) end defeito_pct,
    case when b.inspecionado > 0 then round(100.0 * (b.conserto + b.perda) / b.inspecionado, 1) end reprov_pct
  from base b
),
notas as (
  select c.*,
    -- 0% de problema = 10; 20% ou mais = 0. Usa o pior entre defeito no retorno e reprovação na inspeção.
    case when coalesce(c.defeito_pct, c.reprov_pct) is not null
         then round(greatest(0, 10 - greatest(coalesce(c.defeito_pct, 0), coalesce(c.reprov_pct, 0)) / 2.0), 1) end nota_qualidade,
    case when c.pontual_pct is not null then round(c.pontual_pct / 10.0, 1) end nota_prazo,
    case when c.aval_media is not null then round(c.aval_media * 2, 1) end nota_avaliacao
  from calc c
)
select jsonb_build_object(
  'dias', greatest(coalesce(p_dias, 90), 7),
  'faccoes', coalesce(jsonb_agg(to_jsonb(n) || jsonb_build_object('nota_geral',
      (select round(avg(v), 1) from unnest(array[n.nota_qualidade, n.nota_prazo, n.nota_avaliacao]) v))
    order by n.interna, n.ocupacao_pct desc nulls last, n.em_aberto desc, n.nome), '[]'::jsonb))
from notas n;
$$;

revoke all on function mali._exigir_faccao_ou_qualidade() from public, anon;
revoke all on function mali.definir_capacidade(bigint, int) from public, anon;
revoke all on function mali.avaliar_faccao(bigint, int, int, int, text, date) from public, anon;
revoke all on function mali.excluir_avaliacao_faccao(uuid) from public, anon;
revoke all on function mali.painel_faccoes(int) from public, anon;
grant execute on function mali._exigir_faccao_ou_qualidade() to authenticated;
grant execute on function mali.definir_capacidade(bigint, int) to authenticated;
grant execute on function mali.avaliar_faccao(bigint, int, int, int, text, date) to authenticated;
grant execute on function mali.excluir_avaliacao_faccao(uuid) to authenticated;
grant execute on function mali.painel_faccoes(int) to authenticated;
