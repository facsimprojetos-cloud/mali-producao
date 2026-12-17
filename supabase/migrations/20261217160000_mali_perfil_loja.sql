-- Perfil novo "loja" (estoque da loja / marketplace): bipagem, ajuste, inventário e conferência das entradas da produção.
CREATE OR REPLACE FUNCTION mali.salvar_usuario(p_id uuid, p_nome text, p_perfis text[], p_ativo boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_validos text[] := array['admin','supervisor','cadastros','comercial','corte','faccao','producao','estamparia','qualidade','estoque','financeiro','loja'];
begin
  perform mali.exigir_perfil('admin');
  if exists (select 1 from unnest(p_perfis) x where x <> all(v_validos)) then raise exception 'Perfil inválido.'; end if;
  if p_id = auth.uid() and (not p_ativo or not ('admin' = any(p_perfis))) then
    raise exception 'Você não pode remover o seu próprio acesso de administrador.'; end if;
  insert into mali.usuarios(id, nome, email, perfis, ativo)
  select p_id, p_nome, u.email, p_perfis, p_ativo from auth.users u where u.id = p_id
  on conflict (id) do update set nome = excluded.nome, perfis = excluded.perfis, ativo = excluded.ativo;
  if not found then raise exception 'Conta não encontrada.'; end if;
  perform mali._audit('salvar_usuario', 'usuarios', p_id::text, jsonb_build_object('perfis', p_perfis, 'ativo', p_ativo));
end $function$;
