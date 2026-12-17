-- Inventário documentado: cada contagem vira um registro (quem, quando, observação) com todas as linhas contadas
-- (saldo do sistema, contado, diferença). Só as diferenças geram movimento no estoque. Ajuste em massa sai do app.
create table if not exists mali.loja_inventarios (
  id uuid primary key default gen_random_uuid(),
  em timestamptz not null default now(),
  usuario_id uuid default auth.uid(),
  obs text not null,
  itens int not null default 0,
  itens_diferenca int not null default 0,
  pecas_mais int not null default 0,
  pecas_menos int not null default 0
);
create table if not exists mali.loja_inventario_itens (
  inventario_id uuid not null references mali.loja_inventarios(id) on delete cascade,
  produto_id bigint not null references mali.produtos(id),
  cor_id bigint not null references mali.cores(id),
  tamanho_id bigint not null references mali.tamanhos(id),
  saldo_sistema int not null,
  contado int not null,
  diferenca int not null,
  primary key (inventario_id, produto_id, cor_id, tamanho_id)
);
do $$
declare t text;
begin
  foreach t in array array['loja_inventarios','loja_inventario_itens'] loop
    execute format('alter table mali.%I enable row level security', t);
    execute format('grant select on mali.%I to authenticated', t);
    execute format('drop policy if exists leitura_usuarios on mali.%I', t);
    execute format('create policy leitura_usuarios on mali.%I for select to authenticated using ((select mali.eh_usuario()))', t);
  end loop;
end $$;

create or replace function mali.loja_inventario(p_itens jsonb, p_obs text default null)
 returns int language plpgsql security definer set search_path to '' as $$
declare it jsonb; v_inv uuid; v_saldo int; v_cont int; p bigint; c bigint; t bigint;
  v_n int := 0; v_dif int := 0; v_mais int := 0; v_menos int := 0;
begin
  perform mali._exigir_loja();
  if coalesce(length(trim(p_obs)), 0) < 3 then raise exception 'Informe uma observação do inventário (ex.: contagem da prateleira A).'; end if;
  if jsonb_array_length(coalesce(p_itens, '[]')) = 0 then raise exception 'Nenhuma quantidade contada.'; end if;
  insert into mali.loja_inventarios(obs) values (trim(p_obs)) returning id into v_inv;
  for it in select * from jsonb_array_elements(p_itens) loop
    p := (it->>'produto_id')::bigint; c := (it->>'cor_id')::bigint; t := (it->>'tamanho_id')::bigint;
    if (it->>'contado') is null or (it->>'contado')::int < 0 then raise exception 'Quantidade contada inválida.'; end if;
    v_cont := (it->>'contado')::int;
    select coalesce(sum(qtd), 0) into v_saldo from mali.loja_mov where produto_id = p and cor_id = c and tamanho_id = t;
    insert into mali.loja_inventario_itens(inventario_id, produto_id, cor_id, tamanho_id, saldo_sistema, contado, diferenca)
    values (v_inv, p, c, t, v_saldo, v_cont, v_cont - v_saldo);
    v_n := v_n + 1;
    if v_cont <> v_saldo then
      insert into mali.loja_mov(tipo, produto_id, cor_id, tamanho_id, qtd, sku, lote_envio, obs)
      values ('INVENTARIO', p, c, t, v_cont - v_saldo, mali.sku_de(p, c, t), v_inv, trim(p_obs) || ' (contado ' || v_cont || ', sistema ' || v_saldo || ')');
      v_dif := v_dif + 1;
      if v_cont > v_saldo then v_mais := v_mais + (v_cont - v_saldo); else v_menos := v_menos + (v_saldo - v_cont); end if;
    end if;
  end loop;
  update mali.loja_inventarios set itens = v_n, itens_diferenca = v_dif, pecas_mais = v_mais, pecas_menos = v_menos where id = v_inv;
  perform mali._audit('loja_inventario', 'loja_inventarios', v_inv::text, jsonb_build_object('itens', v_n, 'diferencas', v_dif, 'mais', v_mais, 'menos', v_menos, 'obs', p_obs));
  return v_dif;
end $$;

-- ajuste em massa fora do app: todo acerto de saldo passa pelo inventário
revoke execute on function mali.loja_ajustar(jsonb, text) from authenticated;

create or replace view mali.v_loja_inventarios with (security_invoker = true) as
select i.*, u.nome as usuario, u.email as usuario_email
from mali.loja_inventarios i left join mali.usuarios u on u.id = i.usuario_id;

create or replace view mali.v_loja_inventario_itens with (security_invoker = true) as
select it.*, p.nome as produto, p.codigo_estoque, co.nome as cor, t.nome as tamanho, t.ordem as tamanho_ordem,
  mali.sku_de(it.produto_id, it.cor_id, it.tamanho_id) as sku
from mali.loja_inventario_itens it join mali.produtos p on p.id = it.produto_id join mali.cores co on co.id = it.cor_id join mali.tamanhos t on t.id = it.tamanho_id;

grant select on mali.v_loja_inventarios, mali.v_loja_inventario_itens to authenticated;
