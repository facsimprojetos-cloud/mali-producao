-- Contas aguardando liberação: só quem pediu acesso pelo app da MALI.
-- Antes a tela de Usuários listava todas as contas do Auth do projeto (inclusive de outros apps).
create table if not exists mali.pedidos_acesso(
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  criado_em timestamptz not null default now()
);
alter table mali.pedidos_acesso enable row level security;
revoke all on mali.pedidos_acesso from anon, authenticated;

-- Chamado pelo app quando alguém logado ainda não tem acesso à MALI
create or replace function mali.solicitar_acesso() returns void
language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'Faça login primeiro.'; end if;
  if exists (select 1 from mali.usuarios where id = auth.uid()) then return; end if;
  insert into mali.pedidos_acesso(id, email)
  select u.id, u.email from auth.users u where u.id = auth.uid()
  on conflict (id) do nothing;
end $$;
revoke all on function mali.solicitar_acesso() from public, anon;
grant execute on function mali.solicitar_acesso() to authenticated;

create or replace function mali.contas_pendentes() returns table(id uuid, email text, criado_em timestamptz)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform mali.exigir_perfil('admin');
  return query select p.id, p.email, p.criado_em from mali.pedidos_acesso p
    where not exists (select 1 from mali.usuarios m where m.id = p.id) order by p.criado_em desc;
end $$;

-- Ao liberar (ou recusar) a conta, ela sai da lista de pendentes
create or replace function mali.recusar_acesso(p_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  perform mali.exigir_perfil('admin');
  delete from mali.pedidos_acesso where id = p_id;
end $$;
revoke all on function mali.recusar_acesso(uuid) from public, anon;
grant execute on function mali.recusar_acesso(uuid) to authenticated;
