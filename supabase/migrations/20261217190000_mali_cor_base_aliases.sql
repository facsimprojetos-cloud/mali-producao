-- MILITAR = VERDE MILITAR; VINO = VINHO (RUBRO e RUBI são cores diferentes).
-- Regra automática passa a seguir a cor principal: "MILITAR 2" → MILITAR → VERDE MILITAR.
create or replace function mali._cor_base_pelo_nome(p_id bigint, p_nome text) returns bigint language sql stable set search_path to '' as $$
  select coalesce(b.cor_base_id, b.id) from mali.cores b
  where b.id <> p_id
    and mali._norm_nome(b.nome) = case
      when mali._norm_nome(p_nome) ~ '^GRAFIT\s*\d+$' then 'GRAFITE'
      else trim(regexp_replace(mali._norm_nome(p_nome), '\s*\d+$', '')) end
    and mali._norm_nome(p_nome) ~ '\d+$'
  order by b.id limit 1
$$;
update mali.cores set cor_base_id = (select id from mali.cores where nome = 'VERDE MILITAR') where nome in ('MILITAR 1');
update mali.cores set cor_base_id = (select id from mali.cores where nome = 'VERDE MILITAR') where nome = 'MILITAR';
update mali.cores set cor_base_id = (select id from mali.cores where nome = 'VINHO') where nome = 'VINO';
