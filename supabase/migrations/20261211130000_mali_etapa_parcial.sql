-- Inspeção e estamparia parciais: lançar parte das peças de um sublote; o restante continua na etapa (saldo).
-- O lançamento parcial vira uma etapa concluída própria (mesmo sublote/origem/OP) e a etapa original fica com o saldo.
create or replace function mali.concluir_etapa(p_etapa_id uuid, p_aprovada integer, p_conserto integer, p_perda integer, p_destino text, p_faccao_conserto bigint DEFAULT NULL::bigint, p_obs text DEFAULT NULL::text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare t record; v_fac bigint; v_soma int; v_nova uuid;
begin
  select * into t from mali.etapas where id = p_etapa_id for update;
  if not found then raise exception 'Etapa não encontrada.'; end if;
  perform mali.exigir_perfil(mali._perfil_etapa(t.tipo));
  if t.fim is not null then raise exception 'Etapa já concluída.'; end if;
  p_aprovada := coalesce(p_aprovada,0); p_conserto := coalesce(p_conserto,0); p_perda := coalesce(p_perda,0);
  v_soma := p_aprovada + p_conserto + p_perda;
  if p_aprovada < 0 or p_conserto < 0 or p_perda < 0 or v_soma = 0 or v_soma > t.qtd then
    raise exception 'Aprovadas + conserto + perda deve ficar entre 1 e % peças.', t.qtd; end if;
  if p_aprovada > 0 then
    if p_destino is null or p_destino = t.tipo then raise exception 'Escolha o destino das peças aprovadas.'; end if;
    if p_destino = 'FACÇÃO' and t.origem <> 'CORTE' then raise exception 'Somente a estamparia antes da costura pode liberar para facção.'; end if;
    if p_destino not in ('FACÇÃO','ESTAMPARIA','FINALIZAÇÃO','INSPEÇÃO','ESTOQUE') then raise exception 'Destino inválido.'; end if;
  end if;
  if p_conserto > 0 then
    v_fac := coalesce(p_faccao_conserto, t.faccao_id);
    if v_fac is null then raise exception 'Informe a facção que fará o conserto.'; end if;
  end if;
  -- parcial: separa o lançamento numa etapa própria; a original fica com o saldo
  if v_soma < t.qtd then
    update mali.etapas set qtd = qtd - v_soma, inicio = coalesce(inicio, now()), inicio_por = coalesce(inicio_por, auth.uid()) where id = t.id;
    insert into mali.etapas(tipo, sublote_id, origem, origem_id, faccao_id, qtd, criado_em, inicio, inicio_por, responsavel, obs, op_lote_id)
    values (t.tipo, t.sublote_id, t.origem, t.origem_id, t.faccao_id, v_soma, t.criado_em, coalesce(t.inicio, now()), coalesce(t.inicio_por, auth.uid()),
            t.responsavel, 'Lançamento parcial', t.op_lote_id)
    returning id into v_nova;
    select * into t from mali.etapas where id = v_nova;
  end if;
  update mali.etapas set fim = now(), fim_por = auth.uid(), inicio = coalesce(inicio, now()), inicio_por = coalesce(inicio_por, auth.uid()),
    qtd_aprovada = p_aprovada, qtd_conserto = p_conserto, qtd_perda = p_perda,
    destino = case when p_aprovada > 0 then p_destino end, obs = concat_ws(' | ', obs, nullif(trim(p_obs),''))
  where id = t.id;
  perform mali._encaminhar(p_destino, t.sublote_id, 'ETAPA', t.id, t.faccao_id, p_aprovada);
  if p_conserto > 0 then
    insert into mali.consertos(origem, origem_id, sublote_id, faccao_id, qtd, valor_unit, obs)
    values ('ETAPA', t.id, t.sublote_id, v_fac, p_conserto, 0, p_obs);
  end if;
  perform mali._audit('concluir_etapa', 'etapas', t.id::text,
    jsonb_build_object('tipo', t.tipo, 'aprovada', p_aprovada, 'conserto', p_conserto, 'perda', p_perda, 'destino', p_destino, 'parcial', v_nova is not null, 'origem_etapa', p_etapa_id));
end $function$;

-- Coleta parcial da OP de estamparia: item com 0 é ignorado; item parcial deixa o saldo na OP
create or replace function mali.retorno_op_estampa_lote(p_op_id uuid, p_itens jsonb, p_destino text DEFAULT 'FINALIZAÇÃO'::text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare it jsonb; t record; v_ok int; v_pe int; v_n int := 0;
begin
  perform mali.exigir_perfil('estamparia');
  for it in select * from jsonb_array_elements(p_itens) loop
    select * into t from mali.etapas where id = (it->>'etapa_id')::uuid and op_lote_id = p_op_id;
    if not found then raise exception 'Item não pertence a esta OP.'; end if;
    v_ok := coalesce((it->>'ok')::int, 0); v_pe := coalesce((it->>'perda')::int, 0);
    if t.fim is null and v_ok + v_pe > 0 then
      perform mali.concluir_etapa(t.id, v_ok, 0, v_pe, p_destino, null, 'Retorno da OP de estamparia');
      v_n := v_n + 1;
    end if;
  end loop;
  if v_n = 0 then raise exception 'Informe a quantidade coletada de ao menos um sublote.'; end if;
  if not exists (select 1 from mali.etapas where op_lote_id = p_op_id and fim is null) then
    update mali.ops_estampa_lote set retorno_em = now() where id = p_op_id;
  end if;
end $function$;
