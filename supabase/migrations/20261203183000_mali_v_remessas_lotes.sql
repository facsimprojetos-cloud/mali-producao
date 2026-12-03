-- Romaneios: lote(s) e produto(s) de cada remessa, para buscar e reimprimir envios antigos
create or replace view mali.v_remessas with (security_invoker = true) as
select r.id, r.token, r.numero, r.faccao_id, r.data, r.previsao, r.vies, r.fio, r.linha, r.elastico, r.alca, r.etiqueta, r.obs, r.criado_por,
  f.nome as faccao, f.endereco, f.telefone,
  (select coalesce(sum(e.qtd), 0) from mali.envios e where e.remessa_id = r.id)::int as qtd_total,
  (select coalesce(sum(e.qtd::numeric * e.valor_unit), 0) from mali.envios e where e.remessa_id = r.id) as valor_total,
  (select count(*) from mali.envios e where e.remessa_id = r.id)::int as itens,
  (select string_agg(distinct split_part(e.lote, '.', 1), ', ') from mali.envios e where e.remessa_id = r.id) as lotes,
  (select string_agg(distinct p.nome, ', ') from mali.envios e join mali.produtos p on p.id = e.produto_id where e.remessa_id = r.id) as produtos
from mali.remessas r join mali.faccoes f on f.id = r.faccao_id;
