-- Auditoria de valor dos retornos: retorno com R$ 0,00 aparece para o financeiro, que informa o valor por peça.
-- Também dá para confirmar que o retorno não tem pagamento (sai da auditoria com valor zero).

alter table mali.retornos add column if not exists valor_auditado_em timestamptz;
alter table mali.retornos add column if not exists valor_auditado_por uuid;

-- Colunas novas no fim da view (create or replace só permite acrescentar)
create or replace view mali.v_retornos with (security_invoker = true) as
select r.id, r.envio_id, r.data_retorno, r.qtd, r.qtd_defeito, r.proximo, r.valor_unit, r.obs, r.fechamento_id, r.criado_em, r.criado_por,
  e.faccao_id, f.nome as faccao, e.lote, e.sublote_id, e.produto_id, p.nome as produto, co.nome as cor, t.nome as tamanho,
  round(r.qtd::numeric * r.valor_unit, 2) as valor_a_pagar,
  (r.fechamento_id is not null) as pago,
  r.valor_auditado_em,
  (r.fechamento_id is null and r.valor_unit = 0 and r.qtd > 0 and r.valor_auditado_em is null) as sem_valor,
  f.interna
from mali.retornos r
join mali.envios e on e.id = r.envio_id
join mali.faccoes f on f.id = e.faccao_id
join mali.produtos p on p.id = e.produto_id
join mali.cores co on co.id = e.cor_id
join mali.tamanhos t on t.id = e.tamanho_id;

-- p_itens: [{"retorno_id": "...", "valor": 2.50}, ...]  valor 0 = confirmar que não tem pagamento
-- p_salvar_produto: grava o valor como padrão do produto (próximos envios já saem com ele)
create or replace function mali.definir_valor_retornos(p_itens jsonb, p_salvar_produto boolean default false, p_obs text default null)
returns int language plpgsql security definer set search_path to '' as $$
declare it jsonb; r record; v_val numeric; v_n int := 0;
begin
  perform mali.exigir_perfil('financeiro');
  if jsonb_array_length(coalesce(p_itens, '[]')) = 0 then raise exception 'Nenhum retorno informado.'; end if;
  for it in select * from jsonb_array_elements(p_itens) loop
    v_val := nullif(it->>'valor', '')::numeric;
    if v_val is null or v_val < 0 then raise exception 'Valor inválido.'; end if;
    select rt.*, e.produto_id, e.valor_unit as valor_envio into r
      from mali.retornos rt join mali.envios e on e.id = rt.envio_id
     where rt.id = (it->>'retorno_id')::uuid for update of rt;
    if not found then raise exception 'Retorno não encontrado.'; end if;
    if r.fechamento_id is not null then raise exception 'Retorno já pago: estorne o pagamento antes de mudar o valor.'; end if;

    update mali.retornos set valor_unit = v_val, valor_auditado_em = now(), valor_auditado_por = auth.uid(),
      obs = case when nullif(trim(p_obs), '') is null then obs else concat_ws(' | ', obs, 'Valor: ' || trim(p_obs)) end
     where id = r.id;
    -- o restante do mesmo envio (retornos futuros) e os consertos desse retorno seguem o mesmo valor
    if v_val > 0 then
      update mali.envios set valor_unit = v_val where id = r.envio_id and valor_unit = 0;
      update mali.consertos set valor_unit = v_val
       where origem = 'RETORNO' and origem_id = r.id and valor_unit = 0 and fechamento_id is null;
      if p_salvar_produto then
        update mali.produtos set valor_faccao = v_val where id = r.produto_id;
      end if;
    end if;
    perform mali._audit('definir_valor_retorno', 'retornos', r.id::text,
      jsonb_build_object('de', r.valor_unit, 'para', v_val, 'qtd', r.qtd, 'produto_padrao', p_salvar_produto and v_val > 0, 'obs', p_obs));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke execute on function mali.definir_valor_retornos(jsonb, boolean, text) from public, anon;
grant execute on function mali.definir_valor_retornos(jsonb, boolean, text) to authenticated;
