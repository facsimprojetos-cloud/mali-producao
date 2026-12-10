-- Padrão de código (planilha APP MALI): código de produção = prefixo do tipo + código de estoque. Ex.: CM032, CS001, TP009.
-- O próximo código de estoque considera também os códigos já usados na planilha CÓDIGOS MALI (até 063), mesmo de produtos que não estão no app.
insert into mali.parametros(chave, valor) values ('codigo_estoque_ultimo_planilha', jsonb_build_object('valor', 63))
on conflict (chave) do nothing;

create or replace function mali.proximos_codigos() returns jsonb
language sql stable set search_path to '' as $$
  with e as (select lpad((greatest(
      coalesce((select max(p.codigo_estoque::int) from mali.produtos p where p.codigo_estoque ~ '^[0-9]+$'), 0),
      coalesce((select (valor->>'valor')::int from mali.parametros where chave = 'codigo_estoque_ultimo_planilha'), 0)) + 1)::text, 3, '0') as est)
  select jsonb_build_object(
    'producao', (select jsonb_object_agg(t.prefixo, t.prefixo || e.est) from mali.tipos_produto t),
    'estoque', e.est) from e;
$$;

create or replace function mali.criar_produto(p_dados jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_pref text := upper(trim(coalesce(p_dados->>'prefixo',''))); v_nome text := upper(regexp_replace(trim(coalesce(p_dados->>'nome','')), '\s+', ' ', 'g'));
  v_prod text; v_est text; v_id bigint; c jsonb;
begin
  perform mali.exigir_perfil('cadastros');
  if v_nome = '' then raise exception 'Informe o nome do produto.'; end if;
  if not exists (select 1 from mali.tipos_produto where prefixo = v_pref) then raise exception 'Selecione o tipo de produto para gerar o código de produção.'; end if;
  if exists (select 1 from mali.produtos where upper(nome) = v_nome) then raise exception 'Nome de produto já cadastrado.'; end if;
  perform pg_advisory_xact_lock(hashtext('mali.criar_produto'));
  c := mali.proximos_codigos();
  v_est := coalesce(nullif(trim(p_dados->>'codigo_estoque'),''), c->>'estoque');
  if v_est !~ '^[0-9]+$' then raise exception 'Código de estoque deve ser numérico.'; end if;
  v_est := lpad(v_est, 3, '0');
  if exists (select 1 from mali.produtos where codigo_estoque = v_est) then raise exception 'Código de estoque % já pertence a outro produto.', v_est; end if;
  v_prod := v_pref || v_est;
  if exists (select 1 from mali.produtos where upper(codigo) = v_prod) then raise exception 'Código de produção % já existe.', v_prod; end if;
  insert into mali.produtos(codigo, codigo_estoque, nome, preco, valor_faccao, estamparia_apos, foto_url, obs)
  values (v_prod, v_est, v_nome, nullif(p_dados->>'preco','')::numeric, nullif(p_dados->>'valor_faccao','')::numeric,
          coalesce((p_dados->>'estamparia_apos')::boolean, false), nullif(p_dados->>'foto_url',''), nullif(p_dados->>'obs',''))
  returning id into v_id;
  perform mali._audit('criar_produto', 'produtos', v_id::text, jsonb_build_object('codigo', v_prod, 'codigo_estoque', v_est, 'nome', v_nome));
  return jsonb_build_object('id', v_id, 'codigo', v_prod, 'codigo_estoque', v_est);
end $$;
