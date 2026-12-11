-- Estoque semi-acabado em duas categorias: LISO (ainda não estampado) e ESTAMPADO.
-- Inspeção → Estamparia ou Estoque (liso). Estamparia → Estoque (estampado).
-- Estoque liso → Estamparia (OP do estoque, volta como estampado) ou embalagem; estoque estampado → só embalagem.
-- A etapa "Revisão e Embalagem" deixa de existir (a revisão é a inspeção).

alter table mali.estoque_mov add column if not exists categoria text not null default 'LISO';
alter table mali.estoque_mov drop constraint if exists estoque_mov_categoria_ck;
alter table mali.estoque_mov add constraint estoque_mov_categoria_ck check (categoria in ('LISO','ESTAMPADO'));
alter table mali.ops_estamparia add column if not exists categoria_origem text not null default 'LISO';

create or replace function mali._saldo_estoque(p_produto bigint, p_cor bigint, p_tam bigint, p_categoria text)
 returns integer language sql stable set search_path to '' as $$
  select coalesce(sum(case when tipo = 'SAÍDA' then -qtd else qtd end), 0)::int
  from mali.estoque_mov where produto_id = p_produto and cor_id = p_cor and tamanho_id = p_tam and categoria = p_categoria;
$$;

drop function if exists mali._entrada_estoque(text, uuid, uuid, integer, text);
create or replace function mali._entrada_estoque(p_origem text, p_origem_id uuid, p_sublote_id uuid, p_qtd integer, p_obs text default null, p_categoria text default 'LISO')
 returns void language plpgsql security definer set search_path to '' as $$
declare s record;
begin
  if p_qtd <= 0 then return; end if;
  select * into s from mali.sublotes where id = p_sublote_id;
  insert into mali.estoque_mov(tipo, origem, origem_id, produto_id, cor_id, tamanho_id, qtd, lote, pedido_id, obs, categoria)
  values ('ENTRADA', p_origem, p_origem_id, s.produto_id, s.cor_id, s.tamanho_id, p_qtd, s.codigo, s.pedido_id, p_obs, coalesce(p_categoria, 'LISO'));
end $$;
revoke execute on function mali._entrada_estoque(text, uuid, uuid, integer, text, text) from public, anon, authenticated;

-- destino ESTOQUE: vindo da estamparia entra como ESTAMPADO; do resto, LISO
create or replace function mali._encaminhar(p_destino text, p_sublote uuid, p_origem text, p_origem_id uuid, p_faccao bigint, p_qtd integer)
 returns void language plpgsql security definer set search_path to '' as $$
declare v_cat text := 'LISO';
begin
  if p_qtd <= 0 then return; end if;
  if p_destino = 'ESTOQUE' then
    if p_origem = 'ETAPA' and (select tipo from mali.etapas where id = p_origem_id) = 'ESTAMPARIA' then v_cat := 'ESTAMPADO'; end if;
    perform mali._entrada_estoque('PRODUÇÃO', p_origem_id, p_sublote, p_qtd, null, v_cat);
  elsif p_destino = 'FACÇÃO' then
    update mali.sublotes set qtd_saldo = qtd_saldo + p_qtd where id = p_sublote;
  elsif p_destino in ('ESTAMPARIA','FINALIZAÇÃO','INSPEÇÃO') then
    perform mali._nova_etapa(p_destino, p_sublote, p_origem, p_origem_id, p_faccao, p_qtd);
  else
    raise exception 'Destino inválido: %', p_destino;
  end if;
end $$;

-- ajuste com categoria
drop function if exists mali.ajustar_estoque(bigint, bigint, bigint, integer, text);
create or replace function mali.ajustar_estoque(p_produto_id bigint, p_cor_id bigint, p_tamanho_id bigint, p_qtd integer, p_obs text, p_categoria text default 'LISO')
 returns void language plpgsql security definer set search_path to '' as $$
begin
  perform mali.exigir_perfil('estoque');
  if coalesce(p_qtd,0) = 0 then raise exception 'Informe a quantidade do ajuste.'; end if;
  if coalesce(trim(p_obs),'') = '' then raise exception 'Informe o motivo do ajuste.'; end if;
  if p_categoria not in ('LISO','ESTAMPADO') then raise exception 'Categoria inválida.'; end if;
  perform pg_advisory_xact_lock(hashtext('mali.estoque.' || p_produto_id || '.' || p_cor_id || '.' || p_tamanho_id));
  if mali._saldo_estoque(p_produto_id, p_cor_id, p_tamanho_id, p_categoria) + p_qtd < 0 then raise exception 'O estoque ficaria negativo.'; end if;
  insert into mali.estoque_mov(tipo, origem, produto_id, cor_id, tamanho_id, qtd, obs, categoria)
  values ('AJUSTE', 'AJUSTE', p_produto_id, p_cor_id, p_tamanho_id, p_qtd, p_obs, p_categoria);
  perform mali._audit('ajustar_estoque', 'estoque_mov', null, jsonb_build_object('produto', p_produto_id, 'cor', p_cor_id, 'tamanho', p_tamanho_id, 'qtd', p_qtd, 'obs', p_obs, 'categoria', p_categoria));
end $$;
grant execute on function mali.ajustar_estoque(bigint, bigint, bigint, integer, text, text) to authenticated;

-- OP do estoque: só sai do LISO (estampado não volta para a estamparia)
create or replace function mali.criar_op_estamparia(p_produto_id bigint, p_cor_id bigint, p_tamanho_id bigint, p_qtd integer, p_estampa text, p_previsao date DEFAULT NULL::date, p_pedido_id uuid DEFAULT NULL::uuid, p_obs text DEFAULT NULL::text)
 returns uuid language plpgsql security definer set search_path to '' as $$
declare v_id uuid;
begin
  if not (mali.tem_perfil('estamparia') or mali.tem_perfil('estoque')) then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  if coalesce(p_qtd,0) <= 0 then raise exception 'Quantidade inválida.'; end if;
  perform pg_advisory_xact_lock(hashtext('mali.estoque.' || p_produto_id || '.' || p_cor_id || '.' || p_tamanho_id));
  if mali._saldo_estoque(p_produto_id, p_cor_id, p_tamanho_id, 'LISO') < p_qtd then
    raise exception 'Saldo de peça lisa insuficiente (peça já estampada não volta para a estamparia).'; end if;
  insert into mali.ops_estamparia(previsao, produto_id, cor_id, tamanho_id, qtd, estampa, pedido_id, obs, qtd_retorno, qtd_perda)
  values (p_previsao, p_produto_id, p_cor_id, p_tamanho_id, p_qtd, p_estampa, p_pedido_id, p_obs, 0, 0) returning id into v_id;
  insert into mali.estoque_mov(tipo, origem, origem_id, produto_id, cor_id, tamanho_id, qtd, pedido_id, obs, categoria)
  values ('SAÍDA', 'ESTAMPARIA', v_id, p_produto_id, p_cor_id, p_tamanho_id, p_qtd, p_pedido_id, 'OP estamparia ' || coalesce(p_estampa,''), 'LISO');
  perform mali._audit('criar_op_estamparia', 'ops_estamparia', v_id::text, jsonb_build_object('qtd', p_qtd));
  return v_id;
end $$;

-- retorno da OP do estoque: parcial; volta como ESTAMPADO; a OP fecha quando tudo voltar
create or replace function mali.concluir_op_estamparia(p_op_id uuid, p_qtd integer, p_perda integer)
 returns void language plpgsql security definer set search_path to '' as $$
declare o record; v_pend int;
begin
  perform mali.exigir_perfil('estamparia');
  select * into o from mali.ops_estamparia where id = p_op_id for update;
  if not found then raise exception 'OP não encontrada.'; end if;
  if o.retorno_em is not null then raise exception 'OP já concluída.'; end if;
  p_qtd := coalesce(p_qtd,0); p_perda := coalesce(p_perda,0);
  v_pend := o.qtd - coalesce(o.qtd_retorno,0) - coalesce(o.qtd_perda,0);
  if p_qtd < 0 or p_perda < 0 or p_qtd + p_perda = 0 or p_qtd + p_perda > v_pend then
    raise exception 'Coletadas + perda deve ficar entre 1 e % peças.', v_pend; end if;
  update mali.ops_estamparia set qtd_retorno = coalesce(qtd_retorno,0) + p_qtd, qtd_perda = coalesce(qtd_perda,0) + p_perda,
    retorno_em = case when p_qtd + p_perda = v_pend then now() end where id = o.id;
  if p_qtd > 0 then
    insert into mali.estoque_mov(tipo, origem, origem_id, produto_id, cor_id, tamanho_id, qtd, pedido_id, obs, categoria)
    values ('ENTRADA', 'ESTAMPARIA', o.id, o.produto_id, o.cor_id, o.tamanho_id, p_qtd, o.pedido_id, 'Retorno OP estamparia ' || o.numero, 'ESTAMPADO');
  end if;
  perform mali._audit('concluir_op_estamparia', 'ops_estamparia', o.id::text, jsonb_build_object('qtd', p_qtd, 'perda', p_perda, 'parcial', p_qtd + p_perda < v_pend));
end $$;

-- saldo por categoria
create or replace view mali.v_estoque with (security_invoker = true) as
select m.produto_id, m.cor_id, m.tamanho_id, p.nome as produto, p.estamparia_apos, co.nome as cor, t.nome as tamanho, t.ordem as tamanho_ordem,
  sum(case when m.tipo = 'ENTRADA' then m.qtd else 0 end)::int as entradas,
  sum(case when m.tipo = 'SAÍDA' then m.qtd else 0 end)::int as saidas,
  sum(case when m.tipo = 'AJUSTE' then m.qtd else 0 end)::int as ajustes,
  sum(case when m.tipo = 'SAÍDA' then -m.qtd else m.qtd end)::int as saldo,
  max(m.em) as ultima_mov,
  m.categoria
from mali.estoque_mov m
join mali.produtos p on p.id = m.produto_id
join mali.cores co on co.id = m.cor_id
join mali.tamanhos t on t.id = m.tamanho_id
group by m.produto_id, m.cor_id, m.tamanho_id, p.nome, p.estamparia_apos, co.nome, t.nome, t.ordem, m.categoria;

create or replace view mali.v_estoque_mov with (security_invoker = true) as
select m.id, m.em, m.tipo, m.origem, m.origem_id, m.produto_id, m.cor_id, m.tamanho_id, m.qtd, m.lote, m.pedido_id, m.cliente_id, m.obs, m.usuario_id,
  p.nome as produto, co.nome as cor, t.nome as tamanho, pe.numero as pedido_numero, cl.nome as cliente, u.nome as usuario, m.categoria
from mali.estoque_mov m
join mali.produtos p on p.id = m.produto_id
join mali.cores co on co.id = m.cor_id
join mali.tamanhos t on t.id = m.tamanho_id
left join mali.pedidos pe on pe.id = m.pedido_id
left join mali.clientes cl on cl.id = m.cliente_id
left join mali.usuarios u on u.id = m.usuario_id;

-- implantação: os sublotes abertos na Revisão e Embalagem vão para o estoque LISO
do $$
declare e record;
begin
  for e in select * from mali.etapas where tipo = 'FINALIZAÇÃO' and fim is null loop
    update mali.etapas set fim = now(), inicio = coalesce(inicio, now()), qtd_aprovada = qtd, qtd_conserto = 0, qtd_perda = 0, destino = 'ESTOQUE',
      obs = concat_ws(' | ', obs, 'Implantação: Revisão e Embalagem extinta, peças para o estoque liso') where id = e.id;
    perform mali._entrada_estoque('PRODUÇÃO', e.id, e.sublote_id, e.qtd, 'Implantação: vindo da Revisão e Embalagem', 'LISO');
  end loop;
end $$;
