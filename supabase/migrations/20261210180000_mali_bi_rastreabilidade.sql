-- BI e rastreabilidade da produção.
-- Funções só de leitura (security invoker: respeitam o RLS de quem consulta).
-- Etapas encerradas na implantação (03/12) ficam fora dos tempos e taxas, para não distorcer.

-- Nome amigável das etapas (FINALIZAÇÃO aparece como "Revisão e Embalagem")
create or replace function mali._nome_etapa(p text) returns text language sql immutable set search_path to '' as $$
  select case p when 'FINALIZAÇÃO' then 'Revisão e Embalagem' when 'INSPEÇÃO' then 'Inspeção' when 'ESTAMPARIA' then 'Estamparia' else initcap(p) end $$;

-- ---------- Rastreio de um lote / sublote / corte ----------
create or replace function mali.rastreio(p_busca text) returns jsonb
language sql stable security invoker set search_path to '' as $$
with b as (select upper(btrim(p_busca)) as q),
sub as (
  select s.* from mali.sublotes s, b
  where upper(s.codigo) = b.q or upper(s.lote) = b.q
     or s.corte_id in (select c.id from mali.cortes c where upper(c.lote) = b.q)
  limit 400
),
cor as (select distinct c.* from mali.cortes c join sub on sub.corte_id = c.id),
env as (select e.* from mali.envios e join sub on sub.id = e.sublote_id),
ret as (select r.*, e.sublote_id, e.faccao_id, e.previsao from mali.retornos r join env e on e.id = r.envio_id),
eta as (select x.* from mali.etapas x join sub on sub.id = x.sublote_id),
con as (select k.* from mali.consertos k join sub on sub.id = k.sublote_id),
est as (select m.* from mali.estoque_mov m where m.lote in (select codigo from sub)),
ev as (
  select c.cortado_em as quando, 1 as ordem, 'CORTE' as tipo, 'Corte confirmado' as titulo,
         concat_ws(' · ', 'Lote ' || c.lote, p.nome) as detalhe,
         (select sum(s.qtd_cortada) from sub s where s.corte_id = c.id)::int as qtd, null::int as qtd2,
         (select count(*) from sub s where s.corte_id = c.id)::int as sublotes
  from cor c join mali.produtos p on p.id = c.produto_id where c.cortado_em is not null
  union all
  select c.data, 0, 'CORTE', 'Corte programado', 'Lote ' || c.lote, null, null, null from cor c
  union all
  select min(rm.data), 2, 'ENVIO', 'Enviado para ' || f.nome,
         concat_ws(' · ', 'Remessa ' || rm.numero, case when max(e.previsao) is not null then 'previsão ' || to_char(max(e.previsao), 'DD/MM/YYYY') end),
         sum(e.qtd)::int, null, count(*)::int
  from env e join mali.remessas rm on rm.id = e.remessa_id join mali.faccoes f on f.id = e.faccao_id
  group by rm.id, rm.numero, f.nome
  union all
  select min(case when r.criado_em::date = r.data_retorno then date_trunc('minute', r.criado_em) else r.data_retorno::timestamptz + interval '12 hours' end), 3, 'RETORNO', 'Retorno de ' || f.nome,
         concat_ws(' · ', 'segue para ' || lower(r.proximo), case when sum(r.qtd_defeito) > 0 then sum(r.qtd_defeito) || ' com defeito' end,
                   case when bool_or(r.previsao is not null and r.data_retorno > r.previsao) then 'fora do prazo' end),
         sum(r.qtd)::int, sum(r.qtd_defeito)::int, count(distinct r.sublote_id)::int
  from ret r join mali.faccoes f on f.id = r.faccao_id group by r.data_retorno, f.nome, r.proximo, (r.criado_em::date = r.data_retorno)
  union all
  select min(case when k.criado_em::date = k.enviado_em then date_trunc('minute', k.criado_em) else k.enviado_em::timestamptz + interval '12 hours' end), 4, 'CONSERTO',
         'Conserto enviado para ' || coalesce(f.nome, '?'), null, sum(k.qtd)::int, null, count(*)::int
  from con k left join mali.faccoes f on f.id = k.faccao_id group by k.enviado_em, f.nome
  union all
  select k.recebido_em::timestamptz + interval '18 hours', 5, 'CONSERTO', 'Conserto recebido de ' || coalesce(f.nome, '?'),
         case when sum(k.qtd_perda) > 0 then sum(k.qtd_perda) || ' perdidas' end, sum(k.qtd_recebida)::int, sum(k.qtd_perda)::int, count(*)::int
  from con k left join mali.faccoes f on f.id = k.faccao_id where k.recebido_em is not null group by k.recebido_em, f.nome
  union all
  select date_trunc('minute', x.inicio), 6, x.tipo, 'Início — ' || mali._nome_etapa(x.tipo),
         case when o.numero is not null then 'OP ' || o.numero || coalesce(' · ' || o.estampa, '') end,
         sum(x.qtd)::int, null, count(*)::int
  from eta x left join mali.ops_estampa_lote o on o.id = x.op_lote_id
  where x.inicio is not null and coalesce(x.obs, '') not like '%implantação%'
  group by date_trunc('minute', x.inicio), x.tipo, o.numero, o.estampa
  union all
  select date_trunc('minute', x.fim), 7, x.tipo, 'Concluído — ' || mali._nome_etapa(x.tipo),
         concat_ws(' · ', case when x.destino is not null then 'segue para ' || lower(x.destino) end,
                   case when sum(x.qtd_conserto) > 0 then sum(x.qtd_conserto) || ' p/ conserto' end,
                   case when sum(x.qtd_perda) > 0 then sum(x.qtd_perda) || ' perdidas' end,
                   case when bool_or(coalesce(x.obs, '') like '%implantação%') then 'encerrado na implantação do app' end),
         sum(x.qtd_aprovada)::int, sum(x.qtd_perda)::int, count(*)::int
  from eta x where x.fim is not null group by date_trunc('minute', x.fim), x.tipo, x.destino
  union all
  select date_trunc('minute', m.em), 8, 'ESTOQUE', case when m.tipo = 'ENTRADA' then 'Entrada no estoque' else 'Estoque: ' || lower(m.tipo) end,
         m.origem, sum(m.qtd)::int, null, count(distinct m.lote)::int
  from est m group by date_trunc('minute', m.em), m.tipo, m.origem
)
select case when not exists (select 1 from sub) then null else jsonb_build_object(
  'cortes', (select jsonb_agg(jsonb_build_object('lote', c.lote, 'produto', p.nome, 'codigo', p.codigo, 'data', c.data, 'cortado_em', c.cortado_em, 'status', c.status,
             'destino', c.destino, 'pedido', pe.numero, 'cliente', cl.nome, 'obs', c.obs) order by c.data)
             from cor c join mali.produtos p on p.id = c.produto_id left join mali.pedidos pe on pe.id = c.pedido_id left join mali.clientes cl on cl.id = pe.cliente_id),
  'sublotes', (select jsonb_agg(x order by x->>'tam_ordem', x->>'cor', x->>'codigo') from (
     select jsonb_build_object(
       'codigo', s.codigo, 'cor', co.nome, 'tamanho', t.nome, 'tam_ordem', lpad(t.ordem::text, 3, '0'),
       'cortada', s.qtd_cortada, 'aguardando_envio', s.qtd_saldo,
       'enviada', (select coalesce(sum(e.qtd), 0) from env e where e.sublote_id = s.id),
       'retornada', (select coalesce(sum(r.qtd), 0) from ret r where r.sublote_id = s.id),
       'defeito', (select coalesce(sum(r.qtd_defeito), 0) from ret r where r.sublote_id = s.id),
       'em_faccao', (select coalesce(sum(greatest(e.qtd - coalesce((select sum(r.qtd) from mali.retornos r where r.envio_id = e.id), 0), 0)), 0) from env e where e.sublote_id = s.id),
       'faccoes', (select string_agg(distinct f.nome, ', ') from env e join mali.faccoes f on f.id = e.faccao_id where e.sublote_id = s.id),
       'em_etapa', (select jsonb_object_agg(mali._nome_etapa(x.tipo), x.q) from (select tipo, sum(qtd) q from eta where sublote_id = s.id and fim is null group by tipo) x),
       'em_conserto', (select coalesce(sum(k.qtd - coalesce(k.qtd_recebida, 0) - coalesce(k.qtd_perda, 0)), 0) from con k where k.sublote_id = s.id and k.recebido_em is null),
       'estoque', (select coalesce(sum(m.qtd), 0) from est m where m.lote = s.codigo and m.tipo = 'ENTRADA'),
       'perdas', (select coalesce(sum(x.qtd_perda), 0) from eta x where x.sublote_id = s.id) + (select coalesce(sum(k.qtd_perda), 0) from con k where k.sublote_id = s.id)
     ) as x
     from sub s join mali.cores co on co.id = s.cor_id join mali.tamanhos t on t.id = s.tamanho_id) y),
  'eventos', (select jsonb_agg(jsonb_build_object('quando', quando, 'tipo', tipo, 'titulo', titulo, 'detalhe', nullif(detalhe, ''), 'qtd', qtd, 'qtd2', qtd2, 'sublotes', sublotes)
              order by date_trunc('minute', quando), ordem, quando) from ev where quando is not null)
) end
$$;

-- Sugestões para a busca do rastreio
create or replace function mali.rastreio_busca(p_texto text) returns jsonb
language sql stable security invoker set search_path to '' as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select c.lote, p.nome as produto, c.data, (select sum(s.qtd_cortada) from mali.sublotes s where s.corte_id = c.id) as pecas
    from mali.cortes c join mali.produtos p on p.id = c.produto_id
    where c.lote ilike '%' || btrim(p_texto) || '%' or p.nome ilike '%' || btrim(p_texto) || '%'
       or exists (select 1 from mali.sublotes s where s.corte_id = c.id and s.codigo ilike btrim(p_texto) || '%')
    order by c.data desc limit 15) x
$$;

-- ---------- Painel de BI do período ----------
create or replace function mali.bi_resumo(p_ini date, p_fim date) returns jsonb
language sql stable security invoker set search_path to '' as $$
with per as (select p_ini::timestamptz as i, (p_fim + 1)::timestamptz as f, p_ini as di, p_fim as df),
etf as (  -- etapas concluídas no período (sem as encerradas na implantação)
  select x.* from mali.etapas x, per where x.fim >= per.i and x.fim < per.f and coalesce(x.obs, '') not like '%implantação%'
),
abertos as (  -- envios com saldo na facção agora
  select e.*, e.qtd - coalesce((select sum(r.qtd) from mali.retornos r where r.envio_id = e.id), 0) as saldo from mali.envios e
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
    'aguardando_envio', (select coalesce(sum(qtd_saldo), 0) from mali.sublotes where qtd_saldo > 0),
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
      where s.qtd_saldo > 0 and s.criado_em > now() - interval '120 days'
    ) u order by (z->>'dias')::int desc limit 40) w)
)
$$;

revoke all on function mali.rastreio(text), mali.rastreio_busca(text), mali.bi_resumo(date, date), mali._nome_etapa(text) from public, anon;
grant execute on function mali.rastreio(text), mali.rastreio_busca(text), mali.bi_resumo(date, date), mali._nome_etapa(text) to authenticated;
