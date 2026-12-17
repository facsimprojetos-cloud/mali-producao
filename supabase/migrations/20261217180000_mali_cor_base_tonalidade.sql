-- Tonalidade não importa no estoque da loja: CHOCOLATE 1, CHOCOLATE 2... entram como CHOCOLATE.
-- cores.cor_base_id aponta a cor "de estoque" de uma tonalidade (null = a própria cor é a base).
alter table mali.cores add column if not exists cor_base_id bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cores_cor_base_id_fkey') then
    alter table mali.cores add constraint cores_cor_base_id_fkey foreign key (cor_base_id) references mali.cores(id);
  end if;
end $$;
alter table mali.cores drop constraint if exists cores_cor_base_nao_ela_mesma;
alter table mali.cores add constraint cores_cor_base_nao_ela_mesma check (cor_base_id is null or cor_base_id <> id);

-- cor base pelo nome: tira o número do fim ("PRETO 3", "ROSA1"). Cor que já tem código de etiqueta próprio (VERDE CLARO 2) não é tonalidade.
create or replace function mali._cor_base_pelo_nome(p_id bigint, p_nome text) returns bigint language sql stable set search_path to '' as $$
  select b.id from mali.cores b
  where b.id <> p_id and b.cor_base_id is null
    and mali._norm_nome(b.nome) = case
      when mali._norm_nome(p_nome) ~ '^GRAFIT\s*\d+$' then 'GRAFITE'
      else trim(regexp_replace(mali._norm_nome(p_nome), '\s*\d+$', '')) end
    and mali._norm_nome(p_nome) ~ '\d+$'
  order by b.id limit 1
$$;

create or replace function mali._cores_base_auto() returns trigger language plpgsql set search_path to '' as $$
begin
  if new.cor_base_id is null and new.codigo_sku is null and (tg_op = 'INSERT' or new.nome is distinct from old.nome) then
    new.cor_base_id := mali._cor_base_pelo_nome(coalesce(new.id, -1), new.nome);
  end if;
  if new.cor_base_id is not null and exists (select 1 from mali.cores b where b.id = new.cor_base_id and b.cor_base_id is not null) then
    raise exception 'A cor de estoque escolhida também é uma tonalidade. Escolha a cor principal.';
  end if;
  return new;
end $$;
drop trigger if exists cores_base_auto on mali.cores;
create trigger cores_base_auto before insert or update on mali.cores for each row execute function mali._cores_base_auto();

update mali.cores c set cor_base_id = mali._cor_base_pelo_nome(c.id, c.nome)
 where c.cor_base_id is null and c.codigo_sku is null and mali._cor_base_pelo_nome(c.id, c.nome) is not null;

-- cor que vale no estoque da loja; se a cor base ainda não tem código de etiqueta, recebe o próximo (0041, 0042...)
create or replace function mali._cor_loja(p_cor bigint) returns bigint language plpgsql security definer set search_path to '' as $$
declare v_base bigint; v_cod text;
begin
  select coalesce(cor_base_id, id) into v_base from mali.cores where id = p_cor;
  select codigo_sku into v_cod from mali.cores where id = v_base for update;
  if v_cod is null then
    select lpad((coalesce(max(codigo_sku::int), 0) + 1)::text, 4, '0') into v_cod from mali.cores where codigo_sku ~ '^\d{4}$';
    update mali.cores set codigo_sku = v_cod where id = v_base;
  end if;
  return v_base;
end $$;
revoke execute on function mali._cor_loja(bigint) from public, anon, authenticated;

-- código de barras sempre pela cor base
create or replace function mali.sku_de(p_produto bigint, p_cor bigint, p_tam bigint) returns text language sql stable set search_path to '' as $$
  select x || mali._sku_digito(x) from (
    select p.codigo_estoque || cb.codigo_sku || t.codigo_sku as x
    from mali.produtos p, mali.cores c join mali.cores cb on cb.id = coalesce(c.cor_base_id, c.id), mali.tamanhos t
    where p.id = p_produto and c.id = p_cor and t.id = p_tam
      and p.codigo_estoque ~ '^\d{3}$' and cb.codigo_sku ~ '^\d{4}$' and t.codigo_sku ~ '^\d{4}$') s
$$;

-- conferência da entrada da produção: lança na cor base
create or replace function mali.loja_conferir_entrada(p_id uuid, p_qtd_recebida int, p_obs text default null)
 returns void language plpgsql security definer set search_path to '' as $$
declare e record; v_cor bigint;
begin
  perform mali._exigir_loja();
  select * into e from mali.loja_entradas where id = p_id for update;
  if not found or e.status <> 'AGUARDANDO' then raise exception 'Entrada não está aguardando conferência.'; end if;
  if p_qtd_recebida is null or p_qtd_recebida < 0 then raise exception 'Quantidade recebida inválida.'; end if;
  v_cor := mali._cor_loja(e.cor_id);
  update mali.loja_entradas set status = case when p_qtd_recebida = e.qtd then 'CONFIRMADA' else 'DIVERGENTE' end,
    qtd_recebida = p_qtd_recebida, confirmado_em = now(), confirmado_por = auth.uid(), obs = nullif(trim(p_obs), '') where id = e.id;
  if p_qtd_recebida > 0 then
    insert into mali.loja_mov(tipo, produto_id, cor_id, tamanho_id, qtd, sku, loja_entrada_id, obs)
    values ('PRODUCAO', e.produto_id, v_cor, e.tamanho_id, p_qtd_recebida, mali.sku_de(e.produto_id, v_cor, e.tamanho_id), e.id,
            'Entrada da produção (pedido de saída)' || case when v_cor <> e.cor_id then ' — tonalidade ' || (select nome from mali.cores where id = e.cor_id) else '' end
            || case when p_qtd_recebida <> e.qtd then ' — divergência: enviado ' || e.qtd || ', recebido ' || p_qtd_recebida else '' end);
  end if;
  perform mali._audit('loja_conferir_entrada', 'loja_entradas', e.id::text, jsonb_build_object('enviado', e.qtd, 'recebido', p_qtd_recebida));
end $$;

-- saldo: cores do produto entram pela cor base (só as que têm código de etiqueta)
create or replace view mali.v_loja_estoque with (security_invoker = true) as
with comb as (
  select produto_id, cor_id, tamanho_id from mali.loja_mov
  union select produto_id, cor_id, tamanho_id from mali.loja_minimos
  union select pc.produto_id, cb.id, x.tamanho_id from mali.produto_cores pc
    join mali.cores cc on cc.id = pc.cor_id
    join mali.cores cb on cb.id = coalesce(cc.cor_base_id, cc.id) and cb.codigo_sku is not null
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

-- entradas mostram a cor que vai valer no estoque
create or replace view mali.v_loja_entradas with (security_invoker = true) as
select e.*, p.nome as produto, co.nome as cor, t.nome as tamanho, t.ordem as tamanho_ordem, s.numero as saida_numero, s.fechado_em, u.nome as conferido_por,
  cb.nome as cor_loja
from mali.loja_entradas e join mali.produtos p on p.id = e.produto_id join mali.cores co on co.id = e.cor_id join mali.tamanhos t on t.id = e.tamanho_id
join mali.cores cb on cb.id = coalesce(co.cor_base_id, co.id)
join mali.saidas s on s.id = e.saida_id left join mali.usuarios u on u.id = e.confirmado_por;

grant select on mali.v_loja_estoque, mali.v_loja_entradas to authenticated;
