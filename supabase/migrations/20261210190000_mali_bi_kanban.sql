-- Kanban da produção: tudo o que está aberto agora, uma linha por (etapa, sublote/origem).
-- Formato compacto (arrays) para a tela agrupar por lote ou por produto/cor sem baixar dados repetidos.
-- [status, lote, sublote, produto_id, cor_id, tamanho_id, faccao_id, qtd, desde, previsao, op]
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
  from mali.sublotes s where s.qtd_saldo > 0
  union all
  select 'FACCAO', s.lote, s.codigo, e.produto_id, e.cor_id, e.tamanho_id, e.faccao_id,
         e.qtd - coalesce((select sum(r.qtd) from mali.retornos r where r.envio_id = e.id), 0), e.criado_em, e.previsao, null
  from mali.envios e join mali.sublotes s on s.id = e.sublote_id
  where e.qtd > coalesce((select sum(r.qtd) from mali.retornos r where r.envio_id = e.id), 0)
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
revoke all on function mali.bi_kanban() from public, anon;
grant execute on function mali.bi_kanban() to authenticated;
