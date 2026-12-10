-- Auditoria: cortes parados aguardando envio e envios em aberto nas facções.
-- Cada item pode ser OCULTO (sai do BI/Kanban, sem apagar nada) ou CONFERIDO (confirmado que existe de fato).
create table if not exists mali.auditoria_itens (
  tipo text not null check (tipo in ('SUBLOTE','ENVIO')),
  ref_id uuid not null,
  situacao text not null check (situacao in ('OCULTO','CONFERIDO')),
  motivo text,
  em timestamptz not null default now(),
  por uuid default auth.uid(),
  primary key (tipo, ref_id)
);
alter table mali.auditoria_itens enable row level security;
create policy leitura_usuarios on mali.auditoria_itens for select to authenticated using ((select mali.eh_usuario()));
grant select on mali.auditoria_itens to authenticated;

-- Marca (OCULTO / CONFERIDO) ou desfaz (p_situacao null) uma lista de sublotes ou envios
create or replace function mali.auditar(p_tipo text, p_ids uuid[], p_situacao text, p_motivo text default null)
returns int language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  perform mali.exigir_perfil('supervisor');
  if p_tipo not in ('SUBLOTE','ENVIO') then raise exception 'Tipo inválido.'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'Nada selecionado.'; end if;
  if p_situacao is null then
    delete from mali.auditoria_itens where tipo = p_tipo and ref_id = any(p_ids);
  else
    if p_situacao not in ('OCULTO','CONFERIDO') then raise exception 'Situação inválida.'; end if;
    if p_situacao = 'OCULTO' and nullif(trim(p_motivo), '') is null then raise exception 'Informe o motivo para ocultar.'; end if;
    insert into mali.auditoria_itens(tipo, ref_id, situacao, motivo, em, por)
    select p_tipo, x, p_situacao, nullif(trim(p_motivo), ''), now(), auth.uid() from unnest(p_ids) x
    on conflict (tipo, ref_id) do update set situacao = excluded.situacao, motivo = excluded.motivo, em = now(), por = auth.uid();
  end if;
  get diagnostics n = row_count;
  perform mali._audit('auditar', 'auditoria_itens', p_tipo, jsonb_build_object('situacao', p_situacao, 'motivo', p_motivo, 'itens', array_length(p_ids, 1)));
  return n;
end $$;

-- Cortes com peças aguardando envio, um por lote, com os sinais de "caso estranho"
create or replace function mali.auditoria_cortes() returns jsonb
language sql stable security invoker set search_path to '' as $$
with s as (
  select s.*, c.lote as corte_lote, c.data as corte_data, c.obs as corte_obs, p.nome as produto, p.codigo as prod_codigo, p.ativo as produto_ativo,
         co.nome as cor, t.nome as tam, t.ordem as tam_ordem, a.situacao, a.motivo, a.em as aud_em,
         exists (select 1 from mali.envios e where e.sublote_id = s.id) as teve_envio
  from mali.sublotes s join mali.cortes c on c.id = s.corte_id join mali.produtos p on p.id = s.produto_id
  join mali.cores co on co.id = s.cor_id join mali.tamanhos t on t.id = s.tamanho_id
  left join mali.auditoria_itens a on a.tipo = 'SUBLOTE' and a.ref_id = s.id
  where s.qtd_saldo > 0
), g as (
  select corte_id, min(corte_lote) lote, min(produto) produto, min(prod_codigo) codigo, min(corte_data) data,
    (current_date - min(corte_data)::date) dias, sum(qtd_saldo)::int pecas, sum(qtd_cortada)::int cortadas, count(*)::int sublotes,
    bool_or(coalesce(corte_obs, '') like 'Importado%') importado, bool_or(teve_envio) parcial,
    bool_or(produto = 'PRODUTO NÃO IDENTIFICADO' or cor = 'SEM COR' or tam = 'ÚNICO') sem_cadastro,
    bool_and(not produto_ativo) produto_inativo,
    count(*) filter (where situacao = 'OCULTO')::int ocultos, count(*) filter (where situacao = 'CONFERIDO')::int conferidos,
    max(motivo) motivo, max(aud_em) aud_em,
    jsonb_agg(jsonb_build_object('id', id, 'sub', codigo, 'cor', cor, 'tam', tam, 'qtd', qtd_saldo, 'cortada', qtd_cortada, 'sit', situacao)
              order by cor, tam_ordem, codigo) itens
  from s group by corte_id
)
select coalesce(jsonb_agg(jsonb_build_object('corte_id', corte_id, 'lote', lote, 'produto', produto, 'codigo', codigo, 'data', data, 'dias', dias,
  'pecas', pecas, 'cortadas', cortadas, 'sublotes', sublotes, 'importado', importado, 'parcial', parcial, 'sem_cadastro', sem_cadastro,
  'produto_inativo', produto_inativo, 'ocultos', ocultos, 'conferidos', conferidos, 'motivo', motivo, 'aud_em', aud_em, 'itens', itens,
  'situacao', case when ocultos = sublotes then 'OCULTO' when conferidos = sublotes then 'CONFERIDO' when ocultos + conferidos > 0 then 'PARCIAL' else 'PENDENTE' end,
  'pontos', dias + case when importado then 60 else 0 end + case when sem_cadastro then 200 else 0 end + case when produto_inativo then 100 else 0 end + case when parcial then 30 else 0 end
  ) order by dias + case when importado then 60 else 0 end + case when sem_cadastro then 200 else 0 end + case when produto_inativo then 100 else 0 end + case when parcial then 30 else 0 end desc), '[]'::jsonb)
from g
$$;

-- Envios em aberto nas facções, um por remessa, com os sinais de "caso estranho"
create or replace function mali.auditoria_faccao() returns jsonb
language sql stable security invoker set search_path to '' as $$
with e as (
  select e.*, coalesce((select sum(r.qtd) from mali.retornos r where r.envio_id = e.id), 0) as voltou,
         (select max(r.data_retorno) from mali.retornos r where r.envio_id = e.id) as ult_retorno,
         f.nome as faccao, f.ativo as faccao_ativa, f.interna, p.nome as produto, co.nome as cor, t.nome as tam, t.ordem as tam_ordem,
         rm.numero as remessa, rm.data as remessa_data, coalesce(rm.token, '') like 'import-%' as importado,
         a.situacao, a.motivo, a.em as aud_em
  from mali.envios e join mali.faccoes f on f.id = e.faccao_id join mali.produtos p on p.id = e.produto_id
  join mali.cores co on co.id = e.cor_id join mali.tamanhos t on t.id = e.tamanho_id join mali.remessas rm on rm.id = e.remessa_id
  left join mali.auditoria_itens a on a.tipo = 'ENVIO' and a.ref_id = e.id
  where e.qtd > coalesce((select sum(r.qtd) from mali.retornos r where r.envio_id = e.id), 0)
), g as (
  select remessa_id, min(faccao) faccao, bool_and(faccao_ativa) faccao_ativa, bool_or(interna) interna, min(remessa) remessa, min(remessa_data) data,
    max(previsao) previsao, (current_date - min(remessa_data)::date) dias,
    case when max(previsao) < current_date then current_date - max(previsao) end atraso,
    sum(qtd - voltou)::int pecas, sum(qtd)::int enviadas, sum(voltou)::int voltaram, max(ult_retorno) ult_retorno, count(*)::int envios,
    bool_or(importado) importado, bool_or(upper(faccao) like '%TESTE%') teste,
    count(*) filter (where situacao = 'OCULTO')::int ocultos, count(*) filter (where situacao = 'CONFERIDO')::int conferidos,
    max(motivo) motivo, max(aud_em) aud_em,
    string_agg(distinct produto, ', ') produtos, string_agg(distinct split_part(lote, '.', 1), ', ') lotes,
    jsonb_agg(jsonb_build_object('id', id, 'sub', lote, 'produto', produto, 'cor', cor, 'tam', tam, 'qtd', qtd, 'voltou', voltou, 'saldo', qtd - voltou, 'sit', situacao)
              order by lote, tam_ordem) itens
  from e group by remessa_id
)
select coalesce(jsonb_agg(jsonb_build_object('remessa_id', remessa_id, 'faccao', faccao, 'faccao_ativa', faccao_ativa, 'interna', interna, 'remessa', remessa,
  'data', data, 'previsao', previsao, 'dias', dias, 'atraso', atraso, 'pecas', pecas, 'enviadas', enviadas, 'voltaram', voltaram, 'ult_retorno', ult_retorno,
  'envios', envios, 'importado', importado, 'teste', teste, 'nada_voltou', voltaram = 0, 'produtos', produtos, 'lotes', lotes,
  'ocultos', ocultos, 'conferidos', conferidos, 'motivo', motivo, 'aud_em', aud_em, 'itens', itens,
  'situacao', case when ocultos = envios then 'OCULTO' when conferidos = envios then 'CONFERIDO' when ocultos + conferidos > 0 then 'PARCIAL' else 'PENDENTE' end,
  'pontos', coalesce(atraso, 0) + dias / 2 + case when teste then 500 else 0 end + case when not faccao_ativa then 300 else 0 end
            + case when importado then 60 else 0 end + case when voltaram = 0 then 30 else 0 end
  ) order by coalesce(atraso, 0) + dias / 2 + case when teste then 500 else 0 end + case when not faccao_ativa then 300 else 0 end
            + case when importado then 60 else 0 end + case when voltaram = 0 then 30 else 0 end desc), '[]'::jsonb)
from g
$$;

revoke all on function mali.auditar(text, uuid[], text, text), mali.auditoria_cortes(), mali.auditoria_faccao() from public, anon;
grant execute on function mali.auditar(text, uuid[], text, text), mali.auditoria_cortes(), mali.auditoria_faccao() to authenticated;

-- BI e Kanban passam a ignorar o que foi ocultado na auditoria
create or replace function mali.bi_resumo(p_ini date, p_fim date) returns jsonb
language sql stable security invoker set search_path to '' as $$
with per as (select p_ini::timestamptz as i, (p_fim + 1)::timestamptz as f, p_ini as di, p_fim as df),
etf as (  -- etapas concluídas no período (sem as encerradas na implantação)
  select x.* from mali.etapas x, per where x.fim >= per.i and x.fim < per.f and coalesce(x.obs, '') not like '%implantação%'
),
abertos as (  -- envios com saldo na facção agora
  select e.*, e.qtd - coalesce((select sum(r.qtd) from mali.retornos r where r.envio_id = e.id), 0) as saldo from mali.envios e
  where not exists (select 1 from mali.auditoria_itens o where o.tipo = 'ENVIO' and o.ref_id = e.id and o.situacao = 'OCULTO')
),
rper as (select r.*, e.faccao_id, e.previsao, e.criado_em as enviado_em, e.produto_id from mali.retornos r join mali.envios e on e.id = r.envio_id, per
         where r.data_retorno between per.di and per.df)
select jsonb_build_object(
  'fluxo', jsonb_build_object(
    'cortado', (select coalesce(sum(s.qtd_cortada), 0) from mali.sublotes s join mali.cortes c on c.id = s.corte_id, per where coalesce(c.cortado_em, c.data) >= per.i and coalesce(c.cortado_em, c.data) < per.f),
    'cortes', (select count(*) from mali.cortes c, per where coalesce(c.cortado_em, c.data) >= per.i and coalesce(c.cortado_em, c.data) < per.f),
    'enviado', (select coalesce(sum(e.qtd), 0) from mali.envios e, per where e.criado_em >= per.i and e.criado_em < per.f),
    'retornado', (select coalesce(sum(qtd), 0) from rper),
    'defeito_retorno', (select coalesce(sum(qtd_defeito), 0) from rper),
    'inspecionado', (select coalesce(sum(qtd), 0) from etf where tipo = 'INSPEÇÃO'),
    'aprovado_inspecao', (select coalesce(sum(qtd_aprovada), 0) from etf where tipo = 'INSPEÇÃO'),
    'conserto_inspecao', (select coalesce(sum(qtd_conserto), 0) from etf where tipo = 'INSPEÇÃO'),
    'estampado', (select coalesce(sum(qtd_aprovada), 0) from etf where tipo = 'ESTAMPARIA'),
    'revisado', (select coalesce(sum(qtd_aprovada), 0) from etf where tipo = 'FINALIZAÇÃO'),
    'entrada_estoque', (select coalesce(sum(m.qtd), 0) from mali.estoque_mov m, per where m.tipo = 'ENTRADA' and m.origem <> 'AJUSTE' and m.em >= per.i and m.em < per.f),
    'expedido', (select coalesce(sum(x.qtd), 0) from mali.expedicoes x, per where x.cancelado_em is null and x.liberado_em >= per.i and x.liberado_em < per.f),
    'perdas', (select coalesce(sum(qtd_perda), 0) from etf) + (select coalesce(sum(k.qtd_perda), 0) from mali.consertos k, per where k.recebido_em between per.di and per.df)
  ),
  'wip', jsonb_build_object(
    'aguardando_envio', (select coalesce(sum(s.qtd_saldo), 0) from mali.sublotes s where s.qtd_saldo > 0 and not exists (select 1 from mali.auditoria_itens o where o.tipo = 'SUBLOTE' and o.ref_id = s.id and o.situacao = 'OCULTO')),
    'em_faccao', (select coalesce(sum(saldo), 0) from abertos where saldo > 0),
    'em_faccao_atrasado', (select coalesce(sum(saldo), 0) from abertos where saldo > 0 and previsao < current_date),
    'em_conserto', (select coalesce(sum(k.qtd - coalesce(k.qtd_recebida, 0) - coalesce(k.qtd_perda, 0)), 0) from mali.consertos k where k.recebido_em is null),
    'inspecao', (select coalesce(sum(qtd), 0) from mali.etapas where fim is null and tipo = 'INSPEÇÃO'),
    'estamparia_sem_op', (select coalesce(sum(qtd), 0) from mali.etapas where fim is null and tipo = 'ESTAMPARIA' and op_lote_id is null),
    'estamparia_em_op', (select coalesce(sum(qtd), 0) from mali.etapas where fim is null and tipo = 'ESTAMPARIA' and op_lote_id is not null),
    'revisao', (select coalesce(sum(qtd), 0) from mali.etapas where fim is null and tipo = 'FINALIZAÇÃO'),
    'estoque', (select coalesce(sum(qtd), 0) from mali.estoque_mov)
  ),
  'diario', (select jsonb_agg(jsonb_build_object('dia', d::date,
      'cortado', (select coalesce(sum(s.qtd_cortada), 0) from mali.sublotes s join mali.cortes c on c.id = s.corte_id where coalesce(c.cortado_em, c.data)::date = d::date),
      'enviado', (select coalesce(sum(e.qtd), 0) from mali.envios e where e.criado_em::date = d::date),
      'retornado', (select coalesce(sum(r.qtd), 0) from mali.retornos r where r.data_retorno = d::date)) order by d)
    from per, generate_series(per.di, per.df, interval '1 day') d),
  'faccoes', (select coalesce(jsonb_agg(x order by (x->>'em_aberto')::int desc, (x->>'enviado')::int desc), '[]'::jsonb) from (
    select jsonb_build_object('faccao', f.nome, 'interna', f.interna,
      'enviado', (select coalesce(sum(e.qtd), 0) from mali.envios e, per where e.faccao_id = f.id and e.criado_em >= per.i and e.criado_em < per.f),
      'retornado', (select coalesce(sum(r.qtd), 0) from rper r where r.faccao_id = f.id),
      'defeito', (select coalesce(sum(r.qtd_defeito), 0) from rper r where r.faccao_id = f.id),
      'em_aberto', (select coalesce(sum(a.saldo), 0) from abertos a where a.faccao_id = f.id and a.saldo > 0),
      'atrasado', (select coalesce(sum(a.saldo), 0) from abertos a where a.faccao_id = f.id and a.saldo > 0 and a.previsao < current_date),
      'lead_dias', (select round(sum((r.data_retorno - r.enviado_em::date) * r.qtd)::numeric / nullif(sum(r.qtd), 0), 1) from rper r where r.faccao_id = f.id),
      'pontual_pct', (select round(100.0 * sum(r.qtd) filter (where r.data_retorno <= r.previsao) / nullif(sum(r.qtd) filter (where r.previsao is not null), 0)) from rper r where r.faccao_id = f.id)
    ) as x from mali.faccoes f
    where exists (select 1 from abertos a where a.faccao_id = f.id and a.saldo > 0)
       or exists (select 1 from mali.envios e, per where e.faccao_id = f.id and e.criado_em >= per.i and e.criado_em < per.f)
       or exists (select 1 from rper r where r.faccao_id = f.id)) y),
  'etapas', (select coalesce(jsonb_agg(jsonb_build_object('etapa', mali._nome_etapa(tipo), 'tipo', tipo, 'qtd', q, 'aprovada', a, 'conserto', c, 'perda', p, 'registros', n,
      'horas_fila', hf, 'horas_execucao', he) order by case tipo when 'INSPEÇÃO' then 1 when 'ESTAMPARIA' then 2 else 3 end), '[]'::jsonb) from (
    select tipo, sum(qtd) q, sum(qtd_aprovada) a, sum(qtd_conserto) c, sum(qtd_perda) p, count(*) n,
      round((extract(epoch from avg(inicio - criado_em)) / 3600)::numeric, 1) hf,
      round((extract(epoch from avg(fim - inicio)) / 3600)::numeric, 1) he
    from etf group by tipo) z),
  'produtos', (select coalesce(jsonb_agg(x order by (x->>'cortado')::int desc), '[]'::jsonb) from (
    select jsonb_build_object('produto', p.nome, 'codigo', p.codigo,
      'cortado', (select coalesce(sum(s.qtd_cortada), 0) from mali.sublotes s join mali.cortes c on c.id = s.corte_id, per where s.produto_id = p.id and coalesce(c.cortado_em, c.data) >= per.i and coalesce(c.cortado_em, c.data) < per.f),
      'retornado', (select coalesce(sum(r.qtd), 0) from rper r where r.produto_id = p.id),
      'defeito', (select coalesce(sum(r.qtd_defeito), 0) from rper r where r.produto_id = p.id)) as x
    from mali.produtos p
    where exists (select 1 from rper r where r.produto_id = p.id)
       or exists (select 1 from mali.sublotes s join mali.cortes c on c.id = s.corte_id, per where s.produto_id = p.id and coalesce(c.cortado_em, c.data) >= per.i and coalesce(c.cortado_em, c.data) < per.f)) y),
  'parados', (select coalesce(jsonb_agg(z order by (z->>'dias')::int desc), '[]'::jsonb) from (
    select * from (
      select jsonb_build_object('onde', 'Facção ' || f.nome, 'sublote', a.lote, 'produto', p.nome, 'cor', co.nome, 'tamanho', t.nome, 'qtd', a.saldo,
        'desde', a.criado_em, 'dias', current_date - a.criado_em::date, 'previsao', a.previsao,
        'atraso', case when a.previsao < current_date then current_date - a.previsao end) as z
      from abertos a join mali.faccoes f on f.id = a.faccao_id join mali.produtos p on p.id = a.produto_id
      join mali.cores co on co.id = a.cor_id join mali.tamanhos t on t.id = a.tamanho_id
      where a.saldo > 0
      union all
      select jsonb_build_object('onde', mali._nome_etapa(x.tipo) || case when x.tipo = 'ESTAMPARIA' and x.op_lote_id is null then ' (sem OP)' else '' end,
        'sublote', s.codigo, 'produto', p.nome, 'cor', co.nome, 'tamanho', t.nome, 'qtd', x.qtd, 'desde', x.criado_em, 'dias', current_date - x.criado_em::date)
      from mali.etapas x join mali.sublotes s on s.id = x.sublote_id join mali.produtos p on p.id = s.produto_id
      join mali.cores co on co.id = s.cor_id join mali.tamanhos t on t.id = s.tamanho_id where x.fim is null
      union all
      select jsonb_build_object('onde', 'Aguardando envio', 'sublote', s.codigo, 'produto', p.nome, 'cor', co.nome, 'tamanho', t.nome, 'qtd', s.qtd_saldo,
        'desde', s.criado_em, 'dias', current_date - s.criado_em::date)
      from mali.sublotes s join mali.produtos p on p.id = s.produto_id join mali.cores co on co.id = s.cor_id join mali.tamanhos t on t.id = s.tamanho_id
      where s.qtd_saldo > 0 and not exists (select 1 from mali.auditoria_itens o where o.tipo = 'SUBLOTE' and o.ref_id = s.id and o.situacao = 'OCULTO')
    ) u order by (z->>'dias')::int desc limit 40) w)
)
$$;

create or replace function mali.bi_kanban() returns jsonb
language sql stable security invoker set search_path to '' as $$
with itens as (
  -- corte programado (ainda não confirmado): folhas × riscos por cor × tamanho
  select 'PROGRAMADO' st, c.lote, null::text sub, c.produto_id, cc.cor_id, ct.tamanho_id, null::bigint fac,
         (cc.folhas * ct.riscos)::int qtd, c.data desde, null::date prev, null::int op
  from mali.cortes c join mali.corte_cores cc on cc.corte_id = c.id join mali.corte_tamanhos ct on ct.corte_id = c.id
  where c.status = 'Programado'
  union all
  select 'AGUARDANDO_ENVIO', s.lote, s.codigo, s.produto_id, s.cor_id, s.tamanho_id, null, s.qtd_saldo, s.criado_em, null, null
  from mali.sublotes s where s.qtd_saldo > 0 and not exists (select 1 from mali.auditoria_itens o where o.tipo = 'SUBLOTE' and o.ref_id = s.id and o.situacao = 'OCULTO')
  union all
  select 'FACCAO', s.lote, s.codigo, e.produto_id, e.cor_id, e.tamanho_id, e.faccao_id,
         e.qtd - coalesce((select sum(r.qtd) from mali.retornos r where r.envio_id = e.id), 0), e.criado_em, e.previsao, null
  from mali.envios e join mali.sublotes s on s.id = e.sublote_id
  where e.qtd > coalesce((select sum(r.qtd) from mali.retornos r where r.envio_id = e.id), 0) and not exists (select 1 from mali.auditoria_itens o where o.tipo = 'ENVIO' and o.ref_id = e.id and o.situacao = 'OCULTO')
  union all
  select 'CONSERTO', s.lote, s.codigo, s.produto_id, s.cor_id, s.tamanho_id, k.faccao_id,
         k.qtd - coalesce(k.qtd_recebida, 0) - coalesce(k.qtd_perda, 0), k.criado_em, null, null
  from mali.consertos k join mali.sublotes s on s.id = k.sublote_id
  where k.recebido_em is null and k.qtd - coalesce(k.qtd_recebida, 0) - coalesce(k.qtd_perda, 0) > 0
  union all
  select case x.tipo when 'INSPEÇÃO' then 'INSPECAO' when 'ESTAMPARIA' then 'ESTAMPARIA' else 'REVISAO' end,
         s.lote, s.codigo, s.produto_id, s.cor_id, s.tamanho_id, x.faccao_id, x.qtd, x.criado_em, o.previsao, o.numero
  from mali.etapas x join mali.sublotes s on s.id = x.sublote_id left join mali.ops_estampa_lote o on o.id = x.op_lote_id
  where x.fim is null and x.qtd > 0
  union all
  select 'ESTOQUE', null, null, m.produto_id, m.cor_id, m.tamanho_id, null, sum(m.qtd)::int, max(m.em), null, null
  from mali.estoque_mov m group by m.produto_id, m.cor_id, m.tamanho_id having sum(m.qtd) > 0
)
select coalesce(jsonb_agg(jsonb_build_array(st, lote, sub, produto_id, cor_id, tamanho_id, fac, qtd, desde::date, prev, op)), '[]'::jsonb) from itens
$$;
