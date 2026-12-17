-- Saldo da loja: as cores do produto (produto_cores, que vêm do corte/tonalidades) só entram quando a cor tem código de etiqueta.
create or replace view mali.v_loja_estoque with (security_invoker = true) as
with comb as (
  select produto_id, cor_id, tamanho_id from mali.loja_mov
  union select produto_id, cor_id, tamanho_id from mali.loja_minimos
  union select pc.produto_id, pc.cor_id, x.tamanho_id from mali.produto_cores pc
    join mali.cores cc on cc.id = pc.cor_id and cc.codigo_sku is not null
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
grant select on mali.v_loja_estoque to authenticated;
