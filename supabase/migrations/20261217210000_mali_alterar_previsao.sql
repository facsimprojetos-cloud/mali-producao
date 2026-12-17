-- Alterar a previsão de retorno de envios já feitos (ex.: férias), em lote:
-- nova data fixa ou adiar N dias (negativo antecipa). Só envios ainda abertos.
create or replace function mali.alterar_previsao(p_envio_ids uuid[], p_data date default null, p_dias int default null, p_motivo text default null)
returns int language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  perform mali.exigir_perfil('faccao');
  if coalesce(array_length(p_envio_ids, 1), 0) = 0 then raise exception 'Selecione ao menos um envio.'; end if;
  if (p_data is null) = (p_dias is null) then raise exception 'Informe a nova data ou quantos dias adiar.'; end if;
  if p_dias is not null and (p_dias = 0 or abs(p_dias) > 365) then raise exception 'Dias inválidos.'; end if;
  update mali.envios e set previsao = coalesce(p_data, coalesce(e.previsao, mali.hoje()) + p_dias)
  where e.id = any(p_envio_ids) and e.data_retorno is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Nenhum envio em aberto entre os selecionados.'; end if;
  -- a remessa acompanha a maior previsão dos seus envios ainda abertos
  update mali.remessas r set previsao = x.p
  from (select remessa_id, max(previsao) p from mali.envios
        where remessa_id in (select remessa_id from mali.envios where id = any(p_envio_ids)) and data_retorno is null group by remessa_id) x
  where r.id = x.remessa_id;
  perform mali._audit('alterar_previsao', 'envios', null,
    jsonb_build_object('envios', n, 'nova_data', p_data, 'dias', p_dias, 'motivo', nullif(trim(p_motivo), '')));
  return n;
end $$;
revoke all on function mali.alterar_previsao(uuid[], date, int, text) from public, anon;
grant execute on function mali.alterar_previsao(uuid[], date, int, text) to authenticated;
