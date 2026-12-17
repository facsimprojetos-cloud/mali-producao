-- O preço de cada item é colocado pelo financeiro na hora de imprimir o romaneio de entrega (pedido já fechado).
-- A previsão de recebimento é recalculada quando o financeiro salva os preços.
alter table mali.saidas add column if not exists precos_em timestamptz;
alter table mali.saidas add column if not exists precos_por uuid;

create or replace function mali.definir_precos_saida(p_saida_id uuid, p_itens jsonb)
 returns numeric language plpgsql security definer set search_path to '' as $$
declare v_s record; it jsonb; v_val numeric;
begin
  perform mali.exigir_perfil('financeiro');
  select sa.id, sa.status, t.gera_valor into v_s from mali.saidas sa join mali.tipos_saida t on t.id = sa.tipo_saida_id where sa.id = p_saida_id for update of sa;
  if not found or v_s.status = 'Cancelado' then raise exception 'Pedido não encontrado ou cancelado.'; end if;
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    if coalesce((it->>'preco')::numeric, -1) < 0 then raise exception 'Preço inválido.'; end if;
    update mali.saida_itens set preco_unit = (it->>'preco')::numeric where id = (it->>'item_id')::uuid and saida_id = v_s.id;
  end loop;
  v_val := case when v_s.gera_valor then (select coalesce(sum(qtd * preco_unit), 0) from mali.saida_itens where saida_id = v_s.id) else 0 end;
  update mali.saidas set precos_em = now(), precos_por = auth.uid(),
    valor_previsto = case when status = 'Fechado' then v_val else valor_previsto end where id = v_s.id;
  perform mali._audit('definir_precos_saida', 'saidas', v_s.id::text, jsonb_build_object('valor', v_val));
  return v_val;
end $$;
revoke execute on function mali.definir_precos_saida(uuid, jsonb) from public, anon;
grant execute on function mali.definir_precos_saida(uuid, jsonb) to authenticated;

drop view if exists mali.v_saidas;
create view mali.v_saidas with (security_invoker = true) as
select s.*, ts.nome as tipo_saida, ts.gera_valor, ts.entrada_loja, cl.nome as cliente,
  coalesce(x.itens, 0) as itens, coalesce(x.pecas, 0) as pecas, coalesce(x.valor, 0) as valor_itens,
  (select count(*) from mali.loja_entradas le where le.saida_id = s.id and le.status = 'AGUARDANDO') as loja_aguardando
from mali.saidas s join mali.tipos_saida ts on ts.id = s.tipo_saida_id left join mali.clientes cl on cl.id = s.cliente_id
left join (select saida_id, count(*) itens, sum(qtd) pecas, sum(qtd * preco_unit) valor from mali.saida_itens group by 1) x on x.saida_id = s.id;
grant select on mali.v_saidas to authenticated;
