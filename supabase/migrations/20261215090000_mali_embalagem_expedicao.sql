-- Etapa 4: Estoque semi-acabado → Embalagem → Expedição (pedido de saída com tipo de saída, folha e previsão de recebimento).
-- Embala-se só com pedido em vista: a liberação para embalagem tira as peças do estoque semi-acabado (liso ou estampado).
-- Produto pai (ex.: CONJUNTO CAROL) consome os filhos (TOP CAROL + SHORT CAROL) da mesma cor e tamanho.
-- Pedido de saída: fica aberto recebendo embalados; ao fechar gera a folha, a previsão de recebimento (se o tipo gera valor)
-- e, no tipo marketplace (loja própria), a entrada no estoque da loja aguardando confirmação.

-- ---------- tipos de saída e preços ----------
create table if not exists mali.tipos_saida (
  id bigint generated always as identity primary key,
  nome text not null unique,
  gera_valor boolean not null default true,
  entrada_loja boolean not null default false,
  ativo boolean not null default true,
  ordem int not null default 0
);
insert into mali.tipos_saida(nome, gera_valor, entrada_loja, ordem) values
  ('MARKETPLACE (LOJA PRÓPRIA)', true, true, 1), ('ATACADO', true, false, 2), ('CLIENTE EXTERNO', true, false, 3),
  ('BRINDE / INFLUENCER', false, false, 4), ('OUTRA SAÍDA SEM VALOR', false, false, 5)
on conflict (nome) do nothing;

create table if not exists mali.produto_precos (
  produto_id bigint not null references mali.produtos(id) on delete cascade,
  tipo_saida_id bigint not null references mali.tipos_saida(id) on delete cascade,
  preco numeric(12,2) not null default 0 check (preco >= 0),
  atualizado_em timestamptz not null default now(),
  primary key (produto_id, tipo_saida_id)
);

-- ---------- embalagem ----------
create table if not exists mali.embalagens (
  id uuid primary key default gen_random_uuid(),
  numero int generated always as identity,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  produto_id bigint not null references mali.produtos(id),
  cor_id bigint not null references mali.cores(id),
  tamanho_id bigint not null references mali.tamanhos(id),
  categoria text not null check (categoria in ('LISO','ESTAMPADO')),
  qtd int not null check (qtd > 0),
  status text not null default 'A EMBALAR' check (status in ('A EMBALAR','EMBALADO','NO PEDIDO','EXPEDIDO')),
  embalado_em timestamptz,
  embalado_por uuid,
  saida_id uuid,
  obs text
);
create index if not exists embalagens_status on mali.embalagens(status);

-- ---------- pedido de saída ----------
create table if not exists mali.saidas (
  id uuid primary key default gen_random_uuid(),
  numero int generated always as identity,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  tipo_saida_id bigint not null references mali.tipos_saida(id),
  cliente_id bigint references mali.clientes(id),
  destinatario text,
  status text not null default 'Aberto' check (status in ('Aberto','Fechado','Cancelado')),
  fechado_em timestamptz,
  fechado_por uuid,
  previsao_recebimento date,
  valor_previsto numeric(14,2) not null default 0,
  obs text
);
alter table mali.embalagens drop constraint if exists embalagens_saida_fk;
alter table mali.embalagens add constraint embalagens_saida_fk foreign key (saida_id) references mali.saidas(id);

create table if not exists mali.saida_itens (
  id uuid primary key default gen_random_uuid(),
  saida_id uuid not null references mali.saidas(id) on delete cascade,
  embalagem_id uuid not null unique references mali.embalagens(id),
  produto_id bigint not null references mali.produtos(id),
  cor_id bigint not null references mali.cores(id),
  tamanho_id bigint not null references mali.tamanhos(id),
  categoria text not null,
  qtd int not null check (qtd > 0),
  preco_unit numeric(12,2) not null default 0 check (preco_unit >= 0)
);
create index if not exists saida_itens_saida on mali.saida_itens(saida_id);

-- entradas no estoque da loja (tipo marketplace), aguardando a conferência do pessoal do estoque (etapa 5)
create table if not exists mali.loja_entradas (
  id uuid primary key default gen_random_uuid(),
  criado_em timestamptz not null default now(),
  saida_id uuid not null references mali.saidas(id),
  saida_item_id uuid not null unique references mali.saida_itens(id) on delete cascade,
  produto_id bigint not null references mali.produtos(id),
  cor_id bigint not null references mali.cores(id),
  tamanho_id bigint not null references mali.tamanhos(id),
  qtd int not null,
  status text not null default 'AGUARDANDO' check (status in ('AGUARDANDO','CONFIRMADA','DIVERGENTE')),
  qtd_recebida int,
  confirmado_em timestamptz,
  confirmado_por uuid,
  obs text
);

-- leitura para usuários; gravação só pelas funções
do $$
declare t text;
begin
  foreach t in array array['tipos_saida','produto_precos','embalagens','saidas','saida_itens','loja_entradas'] loop
    execute format('alter table mali.%I enable row level security', t);
    execute format('grant select on mali.%I to authenticated', t);
    execute format('drop policy if exists leitura_usuarios on mali.%I', t);
    execute format('create policy leitura_usuarios on mali.%I for select to authenticated using ((select mali.eh_usuario()))', t);
  end loop;
end $$;

create or replace function mali._exigir_expedicao() returns void language plpgsql stable security definer set search_path to '' as $$
begin
  if not (mali.tem_perfil('estoque') or mali.tem_perfil('comercial')) then
    raise exception 'Acesso negado: esta ação exige o perfil "estoque" ou "comercial".' using errcode = '42501'; end if;
end $$;

create or replace function mali._preco_saida(p_produto bigint, p_tipo bigint) returns numeric language sql stable security definer set search_path to '' as $$
  select coalesce((select preco from mali.produto_precos where produto_id = p_produto and tipo_saida_id = p_tipo and preco > 0),
                  (select preco from mali.produtos where id = p_produto and preco > 0), 0)
$$;

-- ---------- funções da embalagem ----------
create or replace function mali.liberar_embalagem(p_produto_id bigint, p_cor_id bigint, p_tamanho_id bigint, p_categoria text, p_qtd int, p_obs text default null)
 returns uuid language plpgsql security definer set search_path to '' as $$
declare v_id uuid; c record; v_n int := 0;
begin
  perform mali.exigir_perfil('estoque');
  if coalesce(p_qtd,0) <= 0 then raise exception 'Quantidade inválida.'; end if;
  if p_categoria not in ('LISO','ESTAMPADO') then raise exception 'Categoria inválida.'; end if;
  insert into mali.embalagens(produto_id, cor_id, tamanho_id, categoria, qtd, obs) values (p_produto_id, p_cor_id, p_tamanho_id, p_categoria, p_qtd, p_obs) returning id into v_id;
  -- pai consome os filhos; produto sem filhos consome ele mesmo
  for c in select componente_id as pid, qtd::int as q from mali.composicao where produto_id = p_produto_id and ativo
           union all select p_produto_id, 1 where not exists (select 1 from mali.composicao where produto_id = p_produto_id and ativo) loop
    perform pg_advisory_xact_lock(hashtext('mali.estoque.' || c.pid || '.' || p_cor_id || '.' || p_tamanho_id));
    if mali._saldo_estoque(c.pid, p_cor_id, p_tamanho_id, p_categoria) < p_qtd * c.q then
      raise exception 'Saldo insuficiente de % (%) nessa cor/tamanho: tem %, precisa de %.',
        (select nome from mali.produtos where id = c.pid), lower(p_categoria), mali._saldo_estoque(c.pid, p_cor_id, p_tamanho_id, p_categoria), p_qtd * c.q; end if;
    insert into mali.estoque_mov(tipo, origem, origem_id, produto_id, cor_id, tamanho_id, qtd, obs, categoria)
    values ('SAÍDA', 'EMBALAGEM', v_id, c.pid, p_cor_id, p_tamanho_id, p_qtd * c.q, 'Liberado para embalagem', p_categoria);
    v_n := v_n + 1;
  end loop;
  perform mali._audit('liberar_embalagem', 'embalagens', v_id::text, jsonb_build_object('produto', p_produto_id, 'qtd', p_qtd, 'categoria', p_categoria));
  return v_id;
end $$;

-- conclui a embalagem (para embalar só parte, libere a quantidade menor no estoque)
create or replace function mali.concluir_embalagem(p_id uuid, p_qtd int default null)
 returns void language plpgsql security definer set search_path to '' as $$
declare e record;
begin
  perform mali.exigir_perfil('estoque');
  select * into e from mali.embalagens where id = p_id for update;
  if not found or e.status <> 'A EMBALAR' then raise exception 'Embalagem não está aguardando.'; end if;
  update mali.embalagens set status = 'EMBALADO', embalado_em = now(), embalado_por = auth.uid() where id = e.id;
  perform mali._audit('concluir_embalagem', 'embalagens', p_id::text, jsonb_build_object('qtd', e.qtd));
end $$;

-- cancela uma embalagem que ainda não entrou em pedido: as peças voltam para o estoque semi-acabado
create or replace function mali.cancelar_embalagem(p_id uuid, p_motivo text)
 returns void language plpgsql security definer set search_path to '' as $$
declare e record;
begin
  perform mali.exigir_perfil('estoque');
  select * into e from mali.embalagens where id = p_id for update;
  if not found then raise exception 'Embalagem não encontrada.'; end if;
  if e.status not in ('A EMBALAR','EMBALADO') then raise exception 'Esta embalagem já está num pedido.'; end if;
  delete from mali.estoque_mov where origem = 'EMBALAGEM' and origem_id = e.id;
  delete from mali.embalagens where id = e.id;
  perform mali._audit('cancelar_embalagem', 'embalagens', p_id::text, jsonb_build_object('motivo', p_motivo, 'qtd', e.qtd, 'produto', e.produto_id));
end $$;

-- ---------- funções do pedido de saída ----------
create or replace function mali.criar_saida(p_tipo_saida_id bigint, p_cliente_id bigint default null, p_destinatario text default null, p_obs text default null, p_previsao date default null)
 returns uuid language plpgsql security definer set search_path to '' as $$
declare v_id uuid;
begin
  perform mali._exigir_expedicao();
  if not exists (select 1 from mali.tipos_saida where id = p_tipo_saida_id and ativo) then raise exception 'Escolha o tipo de saída.'; end if;
  insert into mali.saidas(tipo_saida_id, cliente_id, destinatario, obs, previsao_recebimento)
  values (p_tipo_saida_id, p_cliente_id, nullif(trim(p_destinatario),''), nullif(trim(p_obs),''), p_previsao) returning id into v_id;
  perform mali._audit('criar_saida', 'saidas', v_id::text, jsonb_build_object('tipo', p_tipo_saida_id));
  return v_id;
end $$;

create or replace function mali.editar_saida(p_saida_id uuid, p_tipo_saida_id bigint, p_cliente_id bigint, p_destinatario text, p_obs text, p_previsao date)
 returns void language plpgsql security definer set search_path to '' as $$
declare s record;
begin
  perform mali._exigir_expedicao();
  select * into s from mali.saidas where id = p_saida_id for update;
  if not found or s.status <> 'Aberto' then raise exception 'Só pedido aberto pode ser alterado.'; end if;
  update mali.saidas set tipo_saida_id = p_tipo_saida_id, cliente_id = p_cliente_id, destinatario = nullif(trim(p_destinatario),''),
    obs = nullif(trim(p_obs),''), previsao_recebimento = p_previsao where id = s.id;
  -- troca de tipo: preços ainda zerados assumem o preço do novo tipo
  update mali.saida_itens i set preco_unit = mali._preco_saida(i.produto_id, p_tipo_saida_id) where i.saida_id = s.id and i.preco_unit = 0;
end $$;

create or replace function mali.incluir_na_saida(p_saida_id uuid, p_embalagens uuid[])
 returns int language plpgsql security definer set search_path to '' as $$
declare s record; e record; v_n int := 0;
begin
  perform mali._exigir_expedicao();
  select * into s from mali.saidas where id = p_saida_id for update;
  if not found or s.status <> 'Aberto' then raise exception 'O pedido precisa estar aberto.'; end if;
  for e in select * from mali.embalagens where id = any(p_embalagens) for update loop
    if e.status <> 'EMBALADO' then raise exception 'Só peças já embaladas podem ir para o pedido.'; end if;
    insert into mali.saida_itens(saida_id, embalagem_id, produto_id, cor_id, tamanho_id, categoria, qtd, preco_unit)
    values (s.id, e.id, e.produto_id, e.cor_id, e.tamanho_id, e.categoria, e.qtd, mali._preco_saida(e.produto_id, s.tipo_saida_id));
    update mali.embalagens set status = 'NO PEDIDO', saida_id = s.id where id = e.id;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Nenhuma embalagem selecionada.'; end if;
  perform mali._audit('incluir_na_saida', 'saidas', s.id::text, jsonb_build_object('itens', v_n));
  return v_n;
end $$;

create or replace function mali.remover_da_saida(p_item_id uuid)
 returns void language plpgsql security definer set search_path to '' as $$
declare i record;
begin
  perform mali._exigir_expedicao();
  select it.*, s.status into i from mali.saida_itens it join mali.saidas s on s.id = it.saida_id where it.id = p_item_id for update of it;
  if not found then raise exception 'Item não encontrado.'; end if;
  if i.status <> 'Aberto' then raise exception 'O pedido já foi fechado.'; end if;
  update mali.embalagens set status = 'EMBALADO', saida_id = null where id = i.embalagem_id;
  delete from mali.saida_itens where id = i.id;
end $$;

create or replace function mali.preco_item_saida(p_item_id uuid, p_preco numeric)
 returns void language plpgsql security definer set search_path to '' as $$
begin
  perform mali._exigir_expedicao();
  if p_preco is null or p_preco < 0 then raise exception 'Preço inválido.'; end if;
  update mali.saida_itens it set preco_unit = p_preco from mali.saidas s where s.id = it.saida_id and it.id = p_item_id and s.status = 'Aberto';
  if not found then raise exception 'Item não encontrado ou pedido já fechado.'; end if;
end $$;

create or replace function mali.fechar_saida(p_saida_id uuid)
 returns void language plpgsql security definer set search_path to '' as $$
declare s record; t record; v_val numeric;
begin
  perform mali._exigir_expedicao();
  select * into s from mali.saidas where id = p_saida_id for update;
  if not found or s.status <> 'Aberto' then raise exception 'O pedido precisa estar aberto.'; end if;
  if not exists (select 1 from mali.saida_itens where saida_id = s.id) then raise exception 'O pedido está vazio.'; end if;
  select * into t from mali.tipos_saida where id = s.tipo_saida_id;
  v_val := case when t.gera_valor then (select coalesce(sum(qtd * preco_unit), 0) from mali.saida_itens where saida_id = s.id) else 0 end;
  update mali.saidas set status = 'Fechado', fechado_em = now(), fechado_por = auth.uid(), valor_previsto = v_val where id = s.id;
  update mali.embalagens set status = 'EXPEDIDO' where saida_id = s.id;
  if t.entrada_loja then
    insert into mali.loja_entradas(saida_id, saida_item_id, produto_id, cor_id, tamanho_id, qtd)
    select s.id, id, produto_id, cor_id, tamanho_id, qtd from mali.saida_itens where saida_id = s.id;
  end if;
  perform mali._audit('fechar_saida', 'saidas', s.id::text, jsonb_build_object('numero', s.numero, 'valor', v_val));
end $$;

-- reabrir (supervisor): só se a loja ainda não conferiu nada
create or replace function mali.reabrir_saida(p_saida_id uuid, p_motivo text)
 returns void language plpgsql security definer set search_path to '' as $$
declare s record;
begin
  perform mali.exigir_perfil('supervisor');
  select * into s from mali.saidas where id = p_saida_id for update;
  if not found or s.status <> 'Fechado' then raise exception 'Só pedido fechado pode ser reaberto.'; end if;
  if exists (select 1 from mali.loja_entradas where saida_id = s.id and status <> 'AGUARDANDO') then raise exception 'A loja já conferiu este pedido.'; end if;
  delete from mali.loja_entradas where saida_id = s.id;
  update mali.embalagens set status = 'NO PEDIDO' where saida_id = s.id;
  update mali.saidas set status = 'Aberto', fechado_em = null, fechado_por = null, valor_previsto = 0 where id = s.id;
  perform mali._audit('reabrir_saida', 'saidas', s.id::text, jsonb_build_object('motivo', p_motivo));
end $$;

create or replace function mali.cancelar_saida(p_saida_id uuid, p_motivo text)
 returns void language plpgsql security definer set search_path to '' as $$
declare s record;
begin
  perform mali._exigir_expedicao();
  select * into s from mali.saidas where id = p_saida_id for update;
  if not found or s.status <> 'Aberto' then raise exception 'Só pedido aberto pode ser cancelado.'; end if;
  update mali.embalagens set status = 'EMBALADO', saida_id = null where saida_id = s.id;
  delete from mali.saida_itens where saida_id = s.id;
  update mali.saidas set status = 'Cancelado', obs = concat_ws(' | ', obs, 'Cancelado: ' || p_motivo) where id = s.id;
  perform mali._audit('cancelar_saida', 'saidas', s.id::text, jsonb_build_object('motivo', p_motivo));
end $$;

-- preços por tipo de saída: [{"produto_id":1,"tipo_saida_id":2,"preco":39.9}]
create or replace function mali.salvar_precos_saida(p_itens jsonb)
 returns int language plpgsql security definer set search_path to '' as $$
declare it jsonb; v_n int := 0;
begin
  if not (mali.tem_perfil('comercial') or mali.tem_perfil('financeiro') or mali.tem_perfil('cadastros')) then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  for it in select * from jsonb_array_elements(coalesce(p_itens,'[]')) loop
    if (it->>'preco')::numeric < 0 then raise exception 'Preço inválido.'; end if;
    insert into mali.produto_precos(produto_id, tipo_saida_id, preco) values ((it->>'produto_id')::bigint, (it->>'tipo_saida_id')::bigint, coalesce((it->>'preco')::numeric, 0))
    on conflict (produto_id, tipo_saida_id) do update set preco = excluded.preco, atualizado_em = now();
    v_n := v_n + 1;
  end loop;
  perform mali._audit('salvar_precos_saida', 'produto_precos', null, jsonb_build_object('itens', v_n));
  return v_n;
end $$;

create or replace function mali.salvar_tipo_saida(p_id bigint, p_nome text, p_gera_valor boolean, p_entrada_loja boolean, p_ativo boolean)
 returns bigint language plpgsql security definer set search_path to '' as $$
declare v_id bigint;
begin
  if not (mali.tem_perfil('comercial') or mali.tem_perfil('financeiro') or mali.tem_perfil('cadastros')) then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  if coalesce(trim(p_nome),'') = '' then raise exception 'Informe o nome.'; end if;
  if p_id is null then
    insert into mali.tipos_saida(nome, gera_valor, entrada_loja, ativo, ordem) values (upper(trim(p_nome)), p_gera_valor, p_entrada_loja, coalesce(p_ativo, true), (select coalesce(max(ordem),0)+1 from mali.tipos_saida)) returning id into v_id;
  else
    update mali.tipos_saida set nome = upper(trim(p_nome)), gera_valor = p_gera_valor, entrada_loja = p_entrada_loja, ativo = coalesce(p_ativo, true) where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

-- ---------- views ----------
create or replace view mali.v_embalagens with (security_invoker = true) as
select e.*, p.nome as produto, p.codigo, co.nome as cor, t.nome as tamanho, t.ordem as tamanho_ordem,
  exists (select 1 from mali.composicao c where c.produto_id = e.produto_id and c.ativo) as eh_conjunto,
  s.numero as saida_numero
from mali.embalagens e join mali.produtos p on p.id = e.produto_id join mali.cores co on co.id = e.cor_id join mali.tamanhos t on t.id = e.tamanho_id
left join mali.saidas s on s.id = e.saida_id;

create or replace view mali.v_saidas with (security_invoker = true) as
select s.*, ts.nome as tipo_saida, ts.gera_valor, ts.entrada_loja, cl.nome as cliente,
  coalesce(x.itens, 0) as itens, coalesce(x.pecas, 0) as pecas, coalesce(x.valor, 0) as valor_itens,
  (select count(*) from mali.loja_entradas le where le.saida_id = s.id and le.status = 'AGUARDANDO') as loja_aguardando
from mali.saidas s join mali.tipos_saida ts on ts.id = s.tipo_saida_id left join mali.clientes cl on cl.id = s.cliente_id
left join (select saida_id, count(*) itens, sum(qtd) pecas, sum(qtd * preco_unit) valor from mali.saida_itens group by 1) x on x.saida_id = s.id;

create or replace view mali.v_saida_itens with (security_invoker = true) as
select i.*, p.nome as produto, p.codigo, p.codigo_estoque, co.nome as cor, t.nome as tamanho, t.ordem as tamanho_ordem, round(i.qtd * i.preco_unit, 2) as total
from mali.saida_itens i join mali.produtos p on p.id = i.produto_id join mali.cores co on co.id = i.cor_id join mali.tamanhos t on t.id = i.tamanho_id;

grant select on mali.v_embalagens, mali.v_saidas, mali.v_saida_itens to authenticated;

do $$
declare f text;
begin
  foreach f in array array['liberar_embalagem(bigint,bigint,bigint,text,integer,text)','concluir_embalagem(uuid,integer)','cancelar_embalagem(uuid,text)',
    'criar_saida(bigint,bigint,text,text,date)','editar_saida(uuid,bigint,bigint,text,text,date)','incluir_na_saida(uuid,uuid[])','remover_da_saida(uuid)',
    'preco_item_saida(uuid,numeric)','fechar_saida(uuid)','reabrir_saida(uuid,text)','cancelar_saida(uuid,text)','salvar_precos_saida(jsonb)',
    'salvar_tipo_saida(bigint,text,boolean,boolean,boolean)'] loop
    execute format('revoke execute on function mali.%s from public, anon', f);
    execute format('grant execute on function mali.%s to authenticated', f);
  end loop;
  execute 'revoke execute on function mali._exigir_expedicao() from public, anon, authenticated';
  execute 'revoke execute on function mali._preco_saida(bigint,bigint) from public, anon, authenticated';
end $$;
