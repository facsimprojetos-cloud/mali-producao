-- Cadastro de valores: quanto cada facção recebe por peça de cada produto.
-- Começa tudo em R$ 0,00. Facção nova ou produto novo entra sozinho no cadastro (gatilhos).

create table if not exists mali.faccao_valores (
  faccao_id bigint not null references mali.faccoes(id) on delete cascade,
  produto_id bigint not null references mali.produtos(id) on delete cascade,
  valor numeric(12,2) not null default 0 check (valor >= 0),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  primary key (faccao_id, produto_id)
);
create index if not exists faccao_valores_produto on mali.faccao_valores(produto_id);

alter table mali.faccao_valores enable row level security;
drop policy if exists leitura_usuarios on mali.faccao_valores;
create policy leitura_usuarios on mali.faccao_valores for select to authenticated using ((select mali.eh_usuario()));
grant select on mali.faccao_valores to authenticated;   -- alteração só pela função salvar_valores_faccao

-- todas as combinações atuais com R$ 0,00
insert into mali.faccao_valores(faccao_id, produto_id)
select f.id, p.id from mali.faccoes f cross join mali.produtos p
on conflict do nothing;

create or replace function mali._faccao_valores_nova_faccao() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  insert into mali.faccao_valores(faccao_id, produto_id) select new.id, p.id from mali.produtos p on conflict do nothing;
  return new;
end $$;
create or replace function mali._faccao_valores_novo_produto() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  insert into mali.faccao_valores(faccao_id, produto_id) select f.id, new.id from mali.faccoes f on conflict do nothing;
  return new;
end $$;
drop trigger if exists faccao_valores_ins on mali.faccoes;
create trigger faccao_valores_ins after insert on mali.faccoes for each row execute function mali._faccao_valores_nova_faccao();
drop trigger if exists faccao_valores_ins on mali.produtos;
create trigger faccao_valores_ins after insert on mali.produtos for each row execute function mali._faccao_valores_novo_produto();
revoke execute on function mali._faccao_valores_nova_faccao() from public, anon, authenticated;
revoke execute on function mali._faccao_valores_novo_produto() from public, anon, authenticated;

-- Valor de uma facção para um produto (0 se não cadastrado)
create or replace function mali._valor_faccao(p_faccao bigint, p_produto bigint) returns numeric
language sql stable security definer set search_path to '' as $$
  select coalesce((select valor from mali.faccao_valores where faccao_id = p_faccao and produto_id = p_produto), 0)
$$;
revoke execute on function mali._valor_faccao(bigint, bigint) from public, anon, authenticated;

-- p_itens: [{"faccao_id": 1, "produto_id": 2, "valor": 2.5}, ...]
create or replace function mali.salvar_valores_faccao(p_itens jsonb) returns int
language plpgsql security definer set search_path to '' as $$
declare it jsonb; v numeric; v_ant numeric; v_n int := 0;
begin
  perform mali.exigir_perfil('financeiro');
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    v := nullif(it->>'valor', '')::numeric;
    if v is null or v < 0 then raise exception 'Valor inválido.'; end if;
    select valor into v_ant from mali.faccao_valores where faccao_id = (it->>'faccao_id')::bigint and produto_id = (it->>'produto_id')::bigint;
    insert into mali.faccao_valores(faccao_id, produto_id, valor, atualizado_em, atualizado_por)
    values ((it->>'faccao_id')::bigint, (it->>'produto_id')::bigint, v, now(), auth.uid())
    on conflict (faccao_id, produto_id) do update set valor = excluded.valor, atualizado_em = now(), atualizado_por = auth.uid()
    where mali.faccao_valores.valor is distinct from excluded.valor;
    if v_ant is distinct from v then
      perform mali._audit('valor_faccao', 'faccao_valores', (it->>'faccao_id') || '/' || (it->>'produto_id'), jsonb_build_object('de', v_ant, 'para', v));
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
revoke execute on function mali.salvar_valores_faccao(jsonb) from public, anon;
grant execute on function mali.salvar_valores_faccao(jsonb) to authenticated;

-- Envio: valor digitado > valor da facção para o produto > valor padrão do produto > 0
create or replace function mali.enviar_faccao(p_faccao_id bigint, p_itens jsonb, p_token text, p_previsao date DEFAULT NULL::date, p_aviamentos jsonb DEFAULT NULL::jsonb, p_obs text DEFAULT NULL::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare f record; it jsonb; s record; v_rem uuid; v_qtd int; v_val numeric; v_prev date := coalesce(p_previsao, mali.hoje() + 7);
        v_tot_q int := 0; v_tot_v numeric := 0; v_ids uuid[] := '{}'; av jsonb := coalesce(p_aviamentos, '{}'::jsonb);
begin
  perform mali.exigir_perfil('faccao');
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{12,100}$' then raise exception 'Token de confirmação inválido.'; end if;
  select id into v_rem from mali.remessas where token = p_token;
  if v_rem is not null then return jsonb_build_object('remessa_id', v_rem, 'ja_processado', true); end if;
  select * into f from mali.faccoes where id = p_faccao_id and ativo;
  if not found then raise exception 'Facção inexistente ou inativa.'; end if;
  if jsonb_array_length(coalesce(p_itens,'[]')) = 0 then raise exception 'Nenhum sublote para enviar.'; end if;
  if jsonb_array_length(p_itens) > 150 then raise exception 'Máximo de 150 sublotes por envio.'; end if;
  insert into mali.remessas(token, faccao_id, previsao, obs, vies, fio, linha, elastico, alca, etiqueta)
  values (p_token, p_faccao_id, v_prev, p_obs, (av->>'vies')::numeric, (av->>'fio')::numeric, (av->>'linha')::numeric,
          (av->>'elastico')::numeric, (av->>'alca')::numeric, (av->>'etiqueta')::numeric)
  returning id into v_rem;
  for it in select * from jsonb_array_elements(p_itens) loop
    if (it->>'sublote_id')::uuid = any(v_ids) then raise exception 'Sublote duplicado na solicitação.'; end if;
    v_ids := v_ids || (it->>'sublote_id')::uuid;
    select * into s from mali.sublotes where id = (it->>'sublote_id')::uuid for update;
    if not found then raise exception 'Sublote inexistente.'; end if;
    v_qtd := (it->>'qtd')::int;
    if v_qtd is null or v_qtd <= 0 or v_qtd > s.qtd_saldo then raise exception 'Quantidade inválida para % (disponível: %).', s.codigo, s.qtd_saldo; end if;
    v_val := coalesce(nullif(it->>'valor_unit','')::numeric,
                      nullif(mali._valor_faccao(p_faccao_id, s.produto_id), 0),
                      nullif((select valor_faccao from mali.produtos where id = s.produto_id), 0), 0);
    if v_val < 0 then raise exception 'Valor inválido.'; end if;
    insert into mali.envios(remessa_id, sublote_id, faccao_id, produto_id, cor_id, tamanho_id, lote, qtd, valor_unit, previsao)
    values (v_rem, s.id, p_faccao_id, s.produto_id, s.cor_id, s.tamanho_id, s.codigo, v_qtd, v_val, v_prev);
    update mali.sublotes set qtd_saldo = qtd_saldo - v_qtd where id = s.id;
    v_tot_q := v_tot_q + v_qtd; v_tot_v := v_tot_v + v_qtd * v_val;
  end loop;
  perform mali._audit('enviar_faccao', 'remessas', v_rem::text, jsonb_build_object('faccao', f.nome, 'qtd', v_tot_q, 'valor', v_tot_v));
  return jsonb_build_object('remessa_id', v_rem, 'ja_processado', false, 'qtd_total', v_tot_q, 'valor_total', round(v_tot_v, 2));
end $function$;

-- Auditoria de valor: "gravar como padrão" agora grava no cadastro facção × produto
create or replace function mali.definir_valor_retornos(p_itens jsonb, p_salvar_produto boolean default false, p_obs text default null)
returns int language plpgsql security definer set search_path to '' as $$
declare it jsonb; r record; v_val numeric; v_n int := 0;
begin
  perform mali.exigir_perfil('financeiro');
  if jsonb_array_length(coalesce(p_itens, '[]')) = 0 then raise exception 'Nenhum retorno informado.'; end if;
  for it in select * from jsonb_array_elements(p_itens) loop
    v_val := nullif(it->>'valor', '')::numeric;
    if v_val is null or v_val < 0 then raise exception 'Valor inválido.'; end if;
    select rt.*, e.produto_id, e.faccao_id into r
      from mali.retornos rt join mali.envios e on e.id = rt.envio_id
     where rt.id = (it->>'retorno_id')::uuid for update of rt;
    if not found then raise exception 'Retorno não encontrado.'; end if;
    if r.fechamento_id is not null then raise exception 'Retorno já pago: estorne o pagamento antes de mudar o valor.'; end if;

    update mali.retornos set valor_unit = v_val, valor_auditado_em = now(), valor_auditado_por = auth.uid(),
      obs = case when nullif(trim(p_obs), '') is null then obs else concat_ws(' | ', obs, 'Valor: ' || trim(p_obs)) end
     where id = r.id;
    if v_val > 0 then
      update mali.envios set valor_unit = v_val where id = r.envio_id and valor_unit = 0;
      update mali.consertos set valor_unit = v_val
       where origem = 'RETORNO' and origem_id = r.id and valor_unit = 0 and fechamento_id is null;
      if p_salvar_produto then
        insert into mali.faccao_valores(faccao_id, produto_id, valor, atualizado_em, atualizado_por)
        values (r.faccao_id, r.produto_id, v_val, now(), auth.uid())
        on conflict (faccao_id, produto_id) do update set valor = excluded.valor, atualizado_em = now(), atualizado_por = auth.uid();
      end if;
    end if;
    perform mali._audit('definir_valor_retorno', 'retornos', r.id::text,
      jsonb_build_object('de', r.valor_unit, 'para', v_val, 'qtd', r.qtd, 'grava_cadastro', p_salvar_produto and v_val > 0, 'obs', p_obs));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
