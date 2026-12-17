-- Bipe rápido: cada bipe é gravado como PENDENTE (o celular guarda e envia em segundo plano, mesmo se a internet cair)
-- e só mexe no saldo quando alguém confirma — de qualquer aparelho, ex.: no computador.
create table if not exists mali.loja_bipes (
  id uuid primary key,                       -- gerado no aparelho (não duplica se reenviar)
  em timestamptz not null default now(),     -- hora do bipe
  usuario_id uuid default auth.uid(),        -- quem bipou
  sku text not null,
  movimento text not null check (movimento in ('ENTRADA','SAIDA')),
  status text not null default 'PENDENTE' check (status in ('PENDENTE','CONFIRMADO','DESCARTADO')),
  resolvido_em timestamptz,
  resolvido_por uuid,
  lote_envio uuid
);
create index if not exists loja_bipes_pend on mali.loja_bipes(status) where status = 'PENDENTE';
alter table mali.loja_bipes enable row level security;
grant select on mali.loja_bipes to authenticated;
drop policy if exists leitura_usuarios on mali.loja_bipes;
create policy leitura_usuarios on mali.loja_bipes for select to authenticated using ((select mali.eh_usuario()));

-- [{"id":"uuid","sku":"001001600015","movimento":"SAIDA","em":"2026-12-17T15:00:00Z"}]
create or replace function mali.loja_bipes_registrar(p_bipes jsonb)
 returns int language plpgsql security definer set search_path to '' as $$
declare it jsonb; v_n int := 0; r record;
begin
  perform mali._exigir_loja();
  for it in select * from jsonb_array_elements(coalesce(p_bipes, '[]')) loop
    begin
      select * into r from mali._sku_item(it->>'sku');   -- código inválido é ignorado (o aparelho já confere antes)
      insert into mali.loja_bipes(id, em, sku, movimento)
      values ((it->>'id')::uuid, least(coalesce((it->>'em')::timestamptz, now()), now()), it->>'sku', it->>'movimento')
      on conflict (id) do nothing;
      v_n := v_n + 1;
    exception when others then null;
    end;
  end loop;
  return v_n;
end $$;

-- confirma: lança no saldo (um movimento por código e tipo), registrando quem bipou e quem confirmou
create or replace function mali.loja_bipes_confirmar(p_ids uuid[])
 returns int language plpgsql security definer set search_path to '' as $$
declare v_lote uuid := gen_random_uuid(); g record; r record; v_n int := 0;
begin
  perform mali._exigir_loja();
  perform 1 from mali.loja_bipes where id = any(p_ids) and status = 'PENDENTE' for update;
  for g in select b.sku, b.movimento, count(*)::int as qtd, min(b.em) as de, max(b.em) as ate,
             string_agg(distinct coalesce(u.nome, u.email, '?'), ', ') as quem
           from mali.loja_bipes b left join mali.usuarios u on u.id = b.usuario_id
           where b.id = any(p_ids) and b.status = 'PENDENTE' group by b.sku, b.movimento loop
    select * into r from mali._sku_item(g.sku);
    insert into mali.loja_mov(tipo, produto_id, cor_id, tamanho_id, qtd, sku, lote_envio, obs)
    values (g.movimento, r.produto_id, r.cor_id, r.tamanho_id, case when g.movimento = 'SAIDA' then -g.qtd else g.qtd end, g.sku, v_lote,
            'Bipado por ' || g.quem || ' em ' || to_char(g.de at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')
            || case when g.ate - g.de > interval '1 minute' then ' a ' || to_char(g.ate at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') else '' end);
    v_n := v_n + g.qtd;
  end loop;
  update mali.loja_bipes set status = 'CONFIRMADO', resolvido_em = now(), resolvido_por = auth.uid(), lote_envio = v_lote
   where id = any(p_ids) and status = 'PENDENTE';
  if v_n = 0 then raise exception 'Nenhum bipe pendente para confirmar.'; end if;
  return v_n;
end $$;

create or replace function mali.loja_bipes_descartar(p_ids uuid[])
 returns int language plpgsql security definer set search_path to '' as $$
declare v_n int;
begin
  perform mali._exigir_loja();
  update mali.loja_bipes set status = 'DESCARTADO', resolvido_em = now(), resolvido_por = auth.uid()
   where id = any(p_ids) and status = 'PENDENTE';
  get diagnostics v_n = row_count;
  perform mali._audit('loja_bipes_descartar', 'loja_bipes', array_to_string(p_ids, ','), jsonb_build_object('qtd', v_n));
  return v_n;
end $$;

create or replace view mali.v_loja_bipes with (security_invoker = true) as
select b.*, p.nome as produto, co.nome as cor, t.nome as tamanho, t.ordem as tamanho_ordem,
  coalesce(u.nome, u.email) as usuario, coalesce(ur.nome, ur.email) as resolvido_por_nome
from mali.loja_bipes b
left join mali.produtos p on p.codigo_estoque = substr(b.sku, 1, 3)
left join mali.cores co on co.codigo_sku = substr(b.sku, 4, 4)
left join mali.tamanhos t on t.codigo_sku = substr(b.sku, 8, 4)
left join mali.usuarios u on u.id = b.usuario_id
left join mali.usuarios ur on ur.id = b.resolvido_por;
grant select on mali.v_loja_bipes to authenticated;

do $$
declare f text;
begin
  foreach f in array array['loja_bipes_registrar(jsonb)','loja_bipes_confirmar(uuid[])','loja_bipes_descartar(uuid[])'] loop
    execute format('revoke execute on function mali.%s from public, anon', f);
    execute format('grant execute on function mali.%s to authenticated', f);
  end loop;
end $$;
