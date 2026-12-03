-- Revisão e Embalagem funciona como estoque de semiacabado (peça lisa):
-- dá para tirar só uma parte (para Estamparia ou Estoque) e o restante continua na revisão.
create or replace function mali.retirar_da_etapa(p_etapa_id uuid, p_qtd int, p_destino text, p_obs text default null)
returns void language plpgsql security definer set search_path to '' as $$
declare t record; v_id uuid;
begin
  select * into t from mali.etapas where id = p_etapa_id for update;
  if not found then raise exception 'Etapa não encontrada.'; end if;
  perform mali.exigir_perfil(mali._perfil_etapa(t.tipo));
  if t.fim is not null then raise exception 'Etapa já concluída.'; end if;
  if t.tipo <> 'FINALIZAÇÃO' then raise exception 'Só a Revisão e Embalagem permite retirada parcial.'; end if;
  if p_destino not in ('ESTAMPARIA','ESTOQUE') then raise exception 'Destino inválido.'; end if;
  if p_qtd is null or p_qtd <= 0 or p_qtd > t.qtd then raise exception 'Quantidade deve ser entre 1 e %.', t.qtd; end if;
  if p_qtd = t.qtd then
    perform mali.concluir_etapa(t.id, p_qtd, 0, 0, p_destino, null, p_obs);
    return;
  end if;
  -- parte que sai: registro concluído (histórico) com a mesma origem; o restante segue aberto
  update mali.etapas set qtd = qtd - p_qtd where id = t.id;
  insert into mali.etapas(tipo, sublote_id, origem, origem_id, faccao_id, qtd, criado_em, inicio, inicio_por, fim, fim_por,
                          qtd_aprovada, qtd_conserto, qtd_perda, destino, responsavel, obs)
  values (t.tipo, t.sublote_id, t.origem, t.origem_id, t.faccao_id, p_qtd, t.criado_em, coalesce(t.inicio, now()), t.inicio_por, now(), auth.uid(),
          p_qtd, 0, 0, p_destino, t.responsavel, concat_ws(' | ', 'Retirada parcial da revisão', nullif(trim(p_obs),'')))
  returning id into v_id;
  perform mali._encaminhar(p_destino, t.sublote_id, 'ETAPA', v_id, t.faccao_id, p_qtd);
  perform mali._audit('retirar_da_etapa', 'etapas', t.id::text, jsonb_build_object('qtd', p_qtd, 'destino', p_destino, 'nova', v_id));
end $$;
revoke all on function mali.retirar_da_etapa(uuid, int, text, text) from public, anon;
grant execute on function mali.retirar_da_etapa(uuid, int, text, text) to authenticated;

-- OPs de estamparia do estoque (AppSheet) sem retorno: encerradas na implantação, sem mexer no estoque
update mali.ops_estamparia set retorno_em = now(), qtd_retorno = qtd, qtd_perda = 0,
  obs = concat_ws(' | ', obs, 'Encerrada na implantação do app')
where retorno_em is null;
