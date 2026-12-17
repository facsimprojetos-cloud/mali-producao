-- Etapa 5: estoque da loja (produto acabado) dentro do app, substituindo a planilha ESTOQUE MALI + web app de bipe.
-- Etiqueta de 12 dígitos: modelo (codigo_estoque, 3) + cor (codigo_sku, 4) + tamanho (codigo_sku, 4) + dígito verificador (EAN).
-- Entradas da produção: pedidos de saída do tipo marketplace (loja própria), conferidos pelo estoque da loja.

alter table mali.cores add column if not exists codigo_sku text;
alter table mali.tamanhos add column if not exists codigo_sku text;
create unique index if not exists cores_codigo_sku_uk on mali.cores(codigo_sku) where codigo_sku is not null;
create unique index if not exists tamanhos_codigo_sku_uk on mali.tamanhos(codigo_sku) where codigo_sku is not null;

create table if not exists mali.loja_mov (
  id uuid primary key default gen_random_uuid(),
  em timestamptz not null default now(),
  tipo text not null check (tipo in ('CARGA','ENTRADA','SAIDA','AJUSTE','INVENTARIO','PRODUCAO')),
  produto_id bigint not null references mali.produtos(id),
  cor_id bigint not null references mali.cores(id),
  tamanho_id bigint not null references mali.tamanhos(id),
  qtd int not null,            -- com sinal: saída negativa
  sku text,
  loja_entrada_id uuid references mali.loja_entradas(id),
  lote_envio uuid,             -- agrupa os bipes enviados juntos
  usuario_id uuid default auth.uid(),
  obs text
);
create index if not exists loja_mov_item on mali.loja_mov(produto_id, cor_id, tamanho_id);
create index if not exists loja_mov_em on mali.loja_mov(em);

create table if not exists mali.loja_minimos (
  produto_id bigint not null references mali.produtos(id) on delete cascade,
  cor_id bigint not null references mali.cores(id),
  tamanho_id bigint not null references mali.tamanhos(id),
  minimo int not null default 0 check (minimo >= 0),
  primary key (produto_id, cor_id, tamanho_id)
);

do $$
declare t text;
begin
  foreach t in array array['loja_mov','loja_minimos'] loop
    execute format('alter table mali.%I enable row level security', t);
    execute format('grant select on mali.%I to authenticated', t);
    execute format('drop policy if exists leitura_usuarios on mali.%I', t);
    execute format('create policy leitura_usuarios on mali.%I for select to authenticated using ((select mali.eh_usuario()))', t);
  end loop;
end $$;

-- dígito verificador: peso 3 nas posições ímpares (1ª, 3ª…) e 1 nas pares, sobre os 11 primeiros dígitos (mesma conta do web app de bipe)
create or replace function mali._sku_digito(p11 text) returns int language sql immutable as $$
  select (10 - (sum(substr(p11, i, 1)::int * case when i % 2 = 1 then 3 else 1 end) % 10)) % 10
  from generate_series(1, 11) i
$$;

create or replace function mali.sku_de(p_produto bigint, p_cor bigint, p_tam bigint) returns text language sql stable set search_path to '' as $$
  select x || mali._sku_digito(x) from (
    select (select codigo_estoque from mali.produtos where id = p_produto) || (select codigo_sku from mali.cores where id = p_cor) || (select codigo_sku from mali.tamanhos where id = p_tam) as x) s
  where length(x) = 11
$$;

create or replace function mali._sku_item(p_sku text, out produto_id bigint, out cor_id bigint, out tamanho_id bigint) language plpgsql stable set search_path to '' as $$
begin
  if p_sku !~ '^\d{12}$' then raise exception 'Código % inválido: precisa ter 12 dígitos.', p_sku; end if;
  if mali._sku_digito(left(p_sku, 11)) <> right(p_sku, 1)::int then raise exception 'Código % com dígito verificador errado (etiqueta mal lida?).', p_sku; end if;
  select id into produto_id from mali.produtos where codigo_estoque = substr(p_sku, 1, 3);
  select id into cor_id from mali.cores where codigo_sku = substr(p_sku, 4, 4);
  select id into tamanho_id from mali.tamanhos where codigo_sku = substr(p_sku, 8, 4);
  if produto_id is null then raise exception 'Código %: modelo % não cadastrado.', p_sku, substr(p_sku, 1, 3); end if;
  if cor_id is null then raise exception 'Código %: cor % não cadastrada.', p_sku, substr(p_sku, 4, 4); end if;
  if tamanho_id is null then raise exception 'Código %: tamanho % não cadastrado.', p_sku, substr(p_sku, 8, 4); end if;
end $$;

create or replace function mali._exigir_loja() returns void language plpgsql stable security definer set search_path to '' as $$
begin
  if not (mali.tem_perfil('loja') or mali.tem_perfil('estoque')) then
    raise exception 'Acesso negado: esta ação exige o perfil "loja".' using errcode = '42501'; end if;
end $$;

-- bipes: [{"sku":"001001600046","qtd":1}, ...]  movimento ENTRADA ou SAIDA
create or replace function mali.loja_bipar(p_itens jsonb, p_movimento text, p_obs text default null)
 returns int language plpgsql security definer set search_path to '' as $$
declare it jsonb; r record; v_lote uuid := gen_random_uuid(); v_n int := 0; v_q int;
begin
  perform mali._exigir_loja();
  if p_movimento not in ('ENTRADA','SAIDA') then raise exception 'Movimento inválido.'; end if;
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    v_q := coalesce((it->>'qtd')::int, 1);
    if v_q <= 0 or v_q > 100000 then raise exception 'Quantidade inválida no código %.', it->>'sku'; end if;
    select * into r from mali._sku_item(it->>'sku');
    insert into mali.loja_mov(tipo, produto_id, cor_id, tamanho_id, qtd, sku, lote_envio, obs)
    values (p_movimento, r.produto_id, r.cor_id, r.tamanho_id, case when p_movimento = 'SAIDA' then -v_q else v_q end, it->>'sku', v_lote, p_obs);
    v_n := v_n + v_q;
  end loop;
  if v_n = 0 then raise exception 'Nenhum código para enviar.'; end if;
  return v_n;
end $$;

-- ajuste: [{"produto_id":1,"cor_id":2,"tamanho_id":3,"qtd":-2}]  ou com "sku"
create or replace function mali.loja_ajustar(p_itens jsonb, p_obs text)
 returns int language plpgsql security definer set search_path to '' as $$
declare it jsonb; r record; v_lote uuid := gen_random_uuid(); v_n int := 0;
begin
  perform mali._exigir_loja();
  if coalesce(trim(p_obs), '') = '' then raise exception 'Informe o motivo do ajuste.'; end if;
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    if coalesce((it->>'qtd')::int, 0) = 0 then continue; end if;
    if it ? 'sku' then select * into r from mali._sku_item(it->>'sku');
    else select (it->>'produto_id')::bigint as produto_id, (it->>'cor_id')::bigint as cor_id, (it->>'tamanho_id')::bigint as tamanho_id into r; end if;
    insert into mali.loja_mov(tipo, produto_id, cor_id, tamanho_id, qtd, sku, lote_envio, obs)
    values ('AJUSTE', r.produto_id, r.cor_id, r.tamanho_id, (it->>'qtd')::int, mali.sku_de(r.produto_id, r.cor_id, r.tamanho_id), v_lote, p_obs);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Nada para ajustar.'; end if;
  perform mali._audit('loja_ajustar', 'loja_mov', v_lote::text, jsonb_build_object('itens', v_n, 'obs', p_obs));
  return v_n;
end $$;

-- inventário: [{"produto_id":..,"cor_id":..,"tamanho_id":..,"contado":12}] → lança a diferença
create or replace function mali.loja_inventario(p_itens jsonb, p_obs text default null)
 returns int language plpgsql security definer set search_path to '' as $$
declare it jsonb; v_lote uuid := gen_random_uuid(); v_n int := 0; v_saldo int; p bigint; c bigint; t bigint;
begin
  perform mali._exigir_loja();
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    p := (it->>'produto_id')::bigint; c := (it->>'cor_id')::bigint; t := (it->>'tamanho_id')::bigint;
    if (it->>'contado') is null or (it->>'contado')::int < 0 then raise exception 'Quantidade contada inválida.'; end if;
    select coalesce(sum(qtd), 0) into v_saldo from mali.loja_mov where produto_id = p and cor_id = c and tamanho_id = t;
    if (it->>'contado')::int <> v_saldo then
      insert into mali.loja_mov(tipo, produto_id, cor_id, tamanho_id, qtd, sku, lote_envio, obs)
      values ('INVENTARIO', p, c, t, (it->>'contado')::int - v_saldo, mali.sku_de(p, c, t), v_lote, coalesce(nullif(trim(p_obs), ''), 'Inventário') || ' (contado ' || (it->>'contado') || ', sistema ' || v_saldo || ')');
      v_n := v_n + 1;
    end if;
  end loop;
  perform mali._audit('loja_inventario', 'loja_mov', v_lote::text, jsonb_build_object('diferencas', v_n));
  return v_n;
end $$;

-- conferência das entradas vindas da produção (pedido marketplace fechado)
create or replace function mali.loja_conferir_entrada(p_id uuid, p_qtd_recebida int, p_obs text default null)
 returns void language plpgsql security definer set search_path to '' as $$
declare e record;
begin
  perform mali._exigir_loja();
  select * into e from mali.loja_entradas where id = p_id for update;
  if not found or e.status <> 'AGUARDANDO' then raise exception 'Entrada não está aguardando conferência.'; end if;
  if p_qtd_recebida is null or p_qtd_recebida < 0 then raise exception 'Quantidade recebida inválida.'; end if;
  update mali.loja_entradas set status = case when p_qtd_recebida = e.qtd then 'CONFIRMADA' else 'DIVERGENTE' end,
    qtd_recebida = p_qtd_recebida, confirmado_em = now(), confirmado_por = auth.uid(), obs = nullif(trim(p_obs), '') where id = e.id;
  if p_qtd_recebida > 0 then
    insert into mali.loja_mov(tipo, produto_id, cor_id, tamanho_id, qtd, sku, loja_entrada_id, obs)
    values ('PRODUCAO', e.produto_id, e.cor_id, e.tamanho_id, p_qtd_recebida, mali.sku_de(e.produto_id, e.cor_id, e.tamanho_id), e.id,
            'Entrada da produção (pedido de saída)' || case when p_qtd_recebida <> e.qtd then ' — divergência: enviado ' || e.qtd || ', recebido ' || p_qtd_recebida else '' end);
  end if;
  perform mali._audit('loja_conferir_entrada', 'loja_entradas', e.id::text, jsonb_build_object('enviado', e.qtd, 'recebido', p_qtd_recebida));
end $$;

-- estoque mínimo: [{"produto_id":..,"cor_id":..,"tamanho_id":..,"minimo":5}]
create or replace function mali.loja_salvar_minimos(p_itens jsonb)
 returns int language plpgsql security definer set search_path to '' as $$
declare it jsonb; v_n int := 0;
begin
  perform mali._exigir_loja();
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    insert into mali.loja_minimos(produto_id, cor_id, tamanho_id, minimo)
    values ((it->>'produto_id')::bigint, (it->>'cor_id')::bigint, (it->>'tamanho_id')::bigint, greatest(coalesce((it->>'minimo')::int, 0), 0))
    on conflict (produto_id, cor_id, tamanho_id) do update set minimo = excluded.minimo;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- saldo: todas as combinações com movimento, com mínimo ou cadastradas (cores do produto × tamanhos já usados no produto)
create or replace view mali.v_loja_estoque with (security_invoker = true) as
with comb as (
  select produto_id, cor_id, tamanho_id from mali.loja_mov
  union select produto_id, cor_id, tamanho_id from mali.loja_minimos
  union select pc.produto_id, pc.cor_id, x.tamanho_id from mali.produto_cores pc
    join (select distinct produto_id, tamanho_id from mali.loja_mov) x on x.produto_id = pc.produto_id
    join mali.produtos pp on pp.id = pc.produto_id and pp.codigo_estoque is not null
)
select c.produto_id, c.cor_id, c.tamanho_id, p.nome as produto, p.codigo_estoque, co.nome as cor, t.nome as tamanho, t.ordem as tamanho_ordem,
  coalesce(m.saldo, 0)::int as saldo, coalesce(mi.minimo, 0) as minimo, m.ultima_mov,
  mali.sku_de(c.produto_id, c.cor_id, c.tamanho_id) as sku
from comb c
join mali.produtos p on p.id = c.produto_id
join mali.cores co on co.id = c.cor_id
join mali.tamanhos t on t.id = c.tamanho_id
left join (select produto_id, cor_id, tamanho_id, sum(qtd) saldo, max(em) ultima_mov from mali.loja_mov group by 1,2,3) m
  on m.produto_id = c.produto_id and m.cor_id = c.cor_id and m.tamanho_id = c.tamanho_id
left join mali.loja_minimos mi on mi.produto_id = c.produto_id and mi.cor_id = c.cor_id and mi.tamanho_id = c.tamanho_id;

create or replace view mali.v_loja_mov with (security_invoker = true) as
select m.*, p.nome as produto, co.nome as cor, t.nome as tamanho, u.nome as usuario
from mali.loja_mov m join mali.produtos p on p.id = m.produto_id join mali.cores co on co.id = m.cor_id join mali.tamanhos t on t.id = m.tamanho_id
left join mali.usuarios u on u.id = m.usuario_id;

create or replace view mali.v_loja_entradas with (security_invoker = true) as
select e.*, p.nome as produto, co.nome as cor, t.nome as tamanho, t.ordem as tamanho_ordem, s.numero as saida_numero, s.fechado_em, u.nome as conferido_por
from mali.loja_entradas e join mali.produtos p on p.id = e.produto_id join mali.cores co on co.id = e.cor_id join mali.tamanhos t on t.id = e.tamanho_id
join mali.saidas s on s.id = e.saida_id left join mali.usuarios u on u.id = e.confirmado_por;

grant select on mali.v_loja_estoque, mali.v_loja_mov, mali.v_loja_entradas to authenticated;

do $$
declare f text;
begin
  foreach f in array array['loja_bipar(jsonb,text,text)','loja_ajustar(jsonb,text)','loja_inventario(jsonb,text)','loja_conferir_entrada(uuid,integer,text)','loja_salvar_minimos(jsonb)','sku_de(bigint,bigint,bigint)'] loop
    execute format('revoke execute on function mali.%s from public, anon', f);
    execute format('grant execute on function mali.%s to authenticated', f);
  end loop;
  execute 'revoke execute on function mali._exigir_loja() from public, anon, authenticated';
end $$;
