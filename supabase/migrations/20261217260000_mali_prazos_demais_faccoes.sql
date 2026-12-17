-- Completa capacidade e prazo das facções com pouco ou nenhum histórico (estimativas; revisar com o tempo)
-- e muda o prazo usado quando a facção externa não tem prazo cadastrado: 7 → 14 dias (produção interna continua 7).
update mali.faccoes f set capacidade = v.cap, prazo_padrao = v.prazo
from (values ('Amanda', 600, 11), ('Ana Angélica Cirino Sandre Risso', 200, 22), ('Elaine', 600, 30),
             ('Janaina Vianna da Silva', 250, 9), ('Jessica Freitas', 100, 12), ('Juliana Ferreira', 250, 16),
             ('Ludimar Carneiro da Silva', 100, 26), ('Márcia Vigante', 100, 18), ('Michele', 750, 24),
             ('Tereza', 300, 11), ('Valéria dos Santos Azevedo', 200, 24),
             ('Fernanda', 500, 14), ('Patricia Blari', 500, 14)) v(nome, cap, prazo)
where f.nome = v.nome;

create or replace function mali.prever_retorno(p_faccao_id bigint, p_qtd int default 0) returns jsonb
language sql stable security invoker set search_path to '' as $$
  with f as (select id, interna, capacidade, prazo_padrao, mali._carga_faccao(id) carga from mali.faccoes where id = p_faccao_id),
  c as (select f.*, coalesce(f.prazo_padrao, case when f.interna then 7 else 14 end) prazo, f.carga + greatest(coalesce(p_qtd, 0), 0) depois from f),
  d as (select c.*, case when c.capacidade > 0 and c.depois > c.capacidade
                         then least(120, ceil(c.prazo * c.depois::numeric / c.capacidade))::int else c.prazo end dias from c)
  select jsonb_build_object('dias', dias, 'data', mali.hoje() + dias, 'prazo_padrao', prazo_padrao, 'prazo_base', prazo,
    'carga', carga, 'depois', depois, 'capacidade', capacidade,
    'ocupacao_depois', case when capacidade > 0 then round(100.0 * depois / capacidade) end,
    'acima', capacidade > 0 and depois > capacidade)
  from d
$$;
