-- Estudo de capacidade (17/12/2026): cada facção ganha um prazo padrão (dias) e a previsão de retorno
-- passa a ser calculada: prazo padrão; se com o lote novo ela passar da capacidade, o prazo cresce na mesma proporção.
alter table mali.faccoes add column if not exists prazo_padrao int check (prazo_padrao between 1 and 120);
comment on column mali.faccoes.capacidade is 'Peças que a facção comporta ao mesmo tempo (estudo de capacidade)';
comment on column mali.faccoes.prazo_padrao is 'Dias que ela costuma levar dentro da capacidade (8 de cada 10 remessas)';

-- Valores do estudo (histórico jul/2025 a dez/2026)
update mali.faccoes f set capacidade = v.cap, prazo_padrao = v.prazo
from (values ('Ana Cristina Marinho Monteiro', 1000, 12), ('Írisdalva Meireles de Souza', 1200, 12), ('Cristiane Rodrigues Pereira', 900, 16),
             ('Roberta Kelly da Silva Correia', 900, 14), ('Cristiane Castro Couto', 700, 21), ('Marciana Furtado da Costa', 500, 14),
             ('Adriana Pires Ferreira da Silva', 300, 15)) v(nome, cap, prazo)
where f.nome = v.nome;

-- Peças com a facção agora (envios em aberto não ocultos + consertos não recebidos)
create or replace function mali._carga_faccao(p_faccao_id bigint) returns int
language sql stable security invoker set search_path to '' as $$
  select (coalesce((select sum(greatest(e.qtd - coalesce((select sum(r.qtd) from mali.retornos r where r.envio_id = e.id), 0), 0))
                    from mali.envios e where e.faccao_id = p_faccao_id and e.data_retorno is null
                      and not exists (select 1 from mali.auditoria_itens o where o.tipo = 'ENVIO' and o.ref_id = e.id and o.situacao = 'OCULTO')), 0)
        + coalesce((select sum(greatest(c.qtd - coalesce(c.qtd_recebida, 0) - coalesce(c.qtd_perda, 0), 0))
                    from mali.consertos c where c.faccao_id = p_faccao_id and c.recebido_em is null), 0))::int
$$;

-- Previsão de retorno para mandar p_qtd peças agora
create or replace function mali.prever_retorno(p_faccao_id bigint, p_qtd int default 0) returns jsonb
language sql stable security invoker set search_path to '' as $$
  with f as (select id, capacidade, prazo_padrao, mali._carga_faccao(id) carga from mali.faccoes where id = p_faccao_id),
  c as (select f.*, coalesce(f.prazo_padrao, 7) prazo, f.carga + greatest(coalesce(p_qtd, 0), 0) depois from f),
  d as (select c.*, case when c.capacidade > 0 and c.depois > c.capacidade
                         then least(120, ceil(c.prazo * c.depois::numeric / c.capacidade))::int else c.prazo end dias from c)
  select jsonb_build_object('dias', dias, 'data', mali.hoje() + dias, 'prazo_padrao', prazo_padrao, 'prazo_base', prazo,
    'carga', carga, 'depois', depois, 'capacidade', capacidade,
    'ocupacao_depois', case when capacidade > 0 then round(100.0 * depois / capacidade) end,
    'acima', capacidade > 0 and depois > capacidade)
  from d
$$;

create or replace function mali.definir_faccao_parametros(p_faccao_id bigint, p_capacidade int, p_prazo int)
returns void language plpgsql security definer set search_path to '' as $$
begin
  perform mali._exigir_faccao_ou_qualidade();
  if p_capacidade is not null and (p_capacidade < 0 or p_capacidade > 100000) then raise exception 'Capacidade inválida.'; end if;
  if p_prazo is not null and (p_prazo < 1 or p_prazo > 120) then raise exception 'Prazo padrão deve ficar entre 1 e 120 dias.'; end if;
  update mali.faccoes set capacidade = nullif(p_capacidade, 0), prazo_padrao = p_prazo where id = p_faccao_id;
  if not found then raise exception 'Facção não encontrada.'; end if;
  perform mali._audit('definir_faccao_parametros', 'faccoes', p_faccao_id::text, jsonb_build_object('capacidade', p_capacidade, 'prazo_padrao', p_prazo));
end $$;

revoke all on function mali._carga_faccao(bigint) from public, anon;
revoke all on function mali.prever_retorno(bigint, int) from public, anon;
revoke all on function mali.definir_faccao_parametros(bigint, int, int) from public, anon;
grant execute on function mali._carga_faccao(bigint) to authenticated;
grant execute on function mali.prever_retorno(bigint, int) to authenticated;
grant execute on function mali.definir_faccao_parametros(bigint, int, int) to authenticated;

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
cons as (
  select c.faccao_id, sum(c.qtd - coalesce(c.qtd_recebida, 0) - coalesce(c.qtd_perda, 0)) pecas
  from mali.consertos c where c.recebido_em is null group by c.faccao_id
),
ult as (select e.faccao_id, max(e.criado_em)::date ultimo_envio from mali.envios e group by e.faccao_id),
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
  select f.id, f.nome, f.interna, f.capacidade, f.prazo_padrao, f.maquinas,
    coalesce(ab.pecas, 0) + greatest(coalesce(cons.pecas, 0), 0) em_aberto, coalesce(ab.pecas, 0) em_producao,
    greatest(coalesce(cons.pecas, 0), 0) em_conserto, ult.ultimo_envio, coalesce(ab.envios, 0) envios_abertos, coalesce(ab.atrasado, 0) atrasado,
    ab.mais_antigo, ab.proxima,
    coalesce(env.enviado, 0) enviado,
    coalesce(ret.retornado, 0) retornado, coalesce(ret.defeito, 0) defeito, ret.lead_dias, ret.pontual_pct,
    coalesce(insp.inspecionado, 0) inspecionado, coalesce(insp.conserto, 0) conserto, coalesce(insp.perda, 0) perda,
    coalesce(oc.ocorrencias, 0) ocorrencias,
    av.n aval_n, av.ultima aval_ultima, av.acabamento aval_acabamento, av.prazo aval_prazo, av.comunicacao aval_comunicacao, av.media aval_media
  from mali.faccoes f
  left join ab on ab.faccao_id = f.id left join ret on ret.faccao_id = f.id left join insp on insp.faccao_id = f.id
  left join oc on oc.faccao_id = f.id left join env on env.faccao_id = f.id left join av on av.faccao_id = f.id
  left join cons on cons.faccao_id = f.id left join ult on ult.faccao_id = f.id
  where f.ativo or ab.pecas > 0 or cons.pecas > 0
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
    order by n.interna, (n.em_aberto > 0) desc, n.ocupacao_pct desc nulls last, n.em_aberto desc, n.ultimo_envio desc nulls last, n.nome), '[]'::jsonb))
from notas n;
$$;
