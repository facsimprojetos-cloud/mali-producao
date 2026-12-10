-- Engenharia de produto (espelha o app "MALI | Engenharia de Produtos" v7.4.2 do Apps Script):
-- fornecedores, código de produção (CS001…) + código de estoque (001…), composição de conjuntos/kits
-- e custo por minuto para o custo de costura da peça.

-- ---------- Fornecedores ----------
create table mali.fornecedores (
  id bigint generated always as identity primary key,
  nome text not null,
  razao_social text, cnpj text, contato text, telefone text, email text, cidade text, uf text, obs text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  legado_id text
);
create unique index fornecedores_nome_uk on mali.fornecedores (upper(nome));
create unique index fornecedores_cnpj_uk on mali.fornecedores (cnpj) where cnpj is not null and cnpj <> '';

alter table mali.materias_primas drop constraint if exists materias_primas_tipo_check;
alter table mali.materias_primas add constraint materias_primas_tipo_check check (tipo in ('TECIDO','AVIAMENTO','ACESSÓRIO','EMBALAGEM','ESTAMPA','OUTRO'));
alter table mali.materias_primas add column fornecedor_id bigint references mali.fornecedores(id);
create index on mali.materias_primas (fornecedor_id);

-- ---------- Códigos do produto ----------
-- codigo = código de produção (prefixo do tipo + sequência, ex.: SH008) — corrigido em 20261210220000: prefixo + código de estoque (ex.: CM032)
-- codigo_estoque = código numérico de estoque (ex.: 010), o mesmo da planilha CÓDIGOS MALI
alter table mali.produtos add column codigo_estoque text;
create unique index produtos_codigo_uk on mali.produtos (upper(codigo)) where codigo is not null and codigo <> '';
create unique index produtos_codigo_estoque_uk on mali.produtos (codigo_estoque) where codigo_estoque is not null and codigo_estoque <> '';

-- Tipos de produto (prefixo do código de produção), iguais aos do app do Apps Script
create table mali.tipos_produto (
  prefixo text primary key check (prefixo ~ '^[A-Z]{2}$'),
  nome text not null,
  ordem int not null default 0
);
insert into mali.tipos_produto(prefixo, nome, ordem) values
 ('CS','Casaco',1),('CJ','Conjunto',2),('PJ','Pijama',3),('SH','Short',4),('TP','Top',5),('CL','Calça',6),('BL','Blusa',7),
 ('RG','Regata',8),('MC','Macaquinho',9),('CM','Camisola',10),('ST','Sutiã',11),('TG','Tanga',12),('CU','Cueca',13),('OT','Outros',14);

-- ---------- Composição (conjuntos e kits) ----------
create table mali.composicao (
  id bigint generated always as identity primary key,
  produto_id bigint not null references mali.produtos(id) on delete cascade,      -- conjunto / kit
  componente_id bigint not null references mali.produtos(id),                     -- peça que compõe
  qtd numeric(10,3) not null default 1 check (qtd > 0),
  ativo boolean not null default true,
  obs text,
  criado_em timestamptz not null default now(),
  check (produto_id <> componente_id),
  unique (produto_id, componente_id)
);
create index on mali.composicao (componente_id);

-- ---------- Parâmetros (custo por minuto) ----------
create table mali.parametros (
  chave text primary key,
  valor jsonb not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
insert into mali.parametros(chave, valor) values ('custo_minuto', jsonb_build_object('valor', 0));

-- ---------- RLS ----------
do $$
declare t text;
begin
  foreach t in array array['fornecedores','tipos_produto','composicao','parametros'] loop
    execute format('alter table mali.%I enable row level security', t);
    execute format('grant select on mali.%I to authenticated', t);
    execute format('create policy leitura_usuarios on mali.%I for select to authenticated using ((select mali.eh_usuario()))', t);
  end loop;
  foreach t in array array['fornecedores','composicao'] loop
    execute format('grant insert, update, delete on mali.%I to authenticated', t);
    execute format('create policy cadastros_insere on mali.%I for insert to authenticated with check ((select mali.tem_perfil(''cadastros'')))', t);
    execute format('create policy cadastros_altera on mali.%I for update to authenticated using ((select mali.tem_perfil(''cadastros''))) with check ((select mali.tem_perfil(''cadastros'')))', t);
    execute format('create policy cadastros_exclui on mali.%I for delete to authenticated using ((select mali.tem_perfil(''cadastros'')))', t);
  end loop;
end $$;
grant usage on all sequences in schema mali to authenticated;

-- ---------- Funções ----------
-- Próximos códigos livres: produção por prefixo e estoque numérico
create or replace function mali.proximos_codigos() returns jsonb
language sql stable security invoker set search_path to '' as $$
  select jsonb_build_object(
    'producao', (select jsonb_object_agg(t.prefixo, t.prefixo || lpad((coalesce((
        select max(substring(upper(p.codigo) from 3)::int) from mali.produtos p
        where upper(p.codigo) ~ ('^' || t.prefixo || '[0-9]+$')), 0) + 1)::text, 3, '0'))
      from mali.tipos_produto t),
    'estoque', lpad((coalesce((select max(p.codigo_estoque::int) from mali.produtos p where p.codigo_estoque ~ '^[0-9]+$'), 0) + 1)::text, 3, '0'));
$$;

-- Cadastro de produto novo: gera os dois códigos de forma atômica (como o saveProduct do Apps Script)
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
  v_prod := c->'producao'->>v_pref;
  v_est := coalesce(nullif(trim(p_dados->>'codigo_estoque'),''), c->>'estoque');
  if v_est !~ '^[0-9]+$' then raise exception 'Código de estoque deve ser numérico.'; end if;
  v_est := lpad(v_est, 3, '0');
  if exists (select 1 from mali.produtos where codigo_estoque = v_est) then raise exception 'Código de estoque % já pertence a outro produto.', v_est; end if;
  insert into mali.produtos(codigo, codigo_estoque, nome, preco, valor_faccao, estamparia_apos, foto_url, obs)
  values (v_prod, v_est, v_nome, nullif(p_dados->>'preco','')::numeric, nullif(p_dados->>'valor_faccao','')::numeric,
          coalesce((p_dados->>'estamparia_apos')::boolean, false), nullif(p_dados->>'foto_url',''), nullif(p_dados->>'obs',''))
  returning id into v_id;
  perform mali._audit('criar_produto', 'produtos', v_id::text, jsonb_build_object('codigo', v_prod, 'codigo_estoque', v_est, 'nome', v_nome));
  return jsonb_build_object('id', v_id, 'codigo', v_prod, 'codigo_estoque', v_est);
end $$;

-- Custo por minuto: informado direto ou calculado (custo mensal ÷ minutos produtivos)
create or replace function mali.salvar_custo_minuto(p_dados jsonb) returns numeric
language plpgsql security definer set search_path to '' as $$
declare v numeric; f numeric; o numeric; n numeric; hd numeric; d numeric; e numeric;
begin
  if not (mali.tem_perfil('cadastros') or mali.tem_perfil('financeiro')) then
    raise exception 'Acesso negado: esta ação exige o perfil "cadastros" ou "financeiro".' using errcode = '42501';
  end if;
  if coalesce(p_dados->>'modo','') = 'calculo' then
    f := coalesce(nullif(p_dados->>'folha','')::numeric, 0); o := coalesce(nullif(p_dados->>'fixos','')::numeric, 0);
    n := nullif(p_dados->>'pessoas','')::numeric; hd := nullif(p_dados->>'horas_dia','')::numeric;
    d := nullif(p_dados->>'dias_mes','')::numeric; e := coalesce(nullif(p_dados->>'eficiencia','')::numeric, 100);
    if coalesce(n,0) <= 0 or coalesce(hd,0) <= 0 or coalesce(d,0) <= 0 or e <= 0 then raise exception 'Informe pessoas, horas por dia, dias por mês e eficiência.'; end if;
    v := round((f + o) / (n * hd * 60 * d * e / 100), 4);
  else
    v := round(coalesce(nullif(p_dados->>'valor','')::numeric, -1), 4);
  end if;
  if v < 0 then raise exception 'Custo por minuto inválido.'; end if;
  insert into mali.parametros(chave, valor, atualizado_em, atualizado_por)
  values ('custo_minuto', p_dados || jsonb_build_object('valor', v), now(), auth.uid())
  on conflict (chave) do update set valor = excluded.valor, atualizado_em = now(), atualizado_por = auth.uid();
  perform mali._audit('salvar_custo_minuto', 'parametros', 'custo_minuto', p_dados || jsonb_build_object('valor', v));
  return v;
end $$;

-- ---------- Custo do produto ----------
-- custo_mp_proprio / tempo_proprio: o que está na ficha do próprio produto
-- componentes: soma (qtd × custo do componente) dos vínculos ativos da composição
-- custo_costura = tempo total em minutos × custo por minuto
drop view if exists mali.v_custo_produto;
create view mali.v_custo_produto with (security_invoker = true) as
with base as (
  select p.id, p.nome, p.codigo, p.codigo_estoque, p.preco, p.valor_faccao, p.ativo,
    coalesce((select sum(ft.consumo * mp.valor) from mali.ficha_tecnica ft join mali.materias_primas mp on mp.id = ft.materia_prima_id where ft.produto_id = p.id), 0) as mp,
    coalesce((select sum(pp.tempo_seg) from mali.produto_processos pp where pp.produto_id = p.id), 0) as tempo,
    (select count(*) from mali.produto_processos pp where pp.produto_id = p.id)::int as operacoes,
    (select count(*) from mali.ficha_tecnica ft where ft.produto_id = p.id)::int as itens_mp
  from mali.produtos p
), comp as (
  select c.produto_id, count(*)::int as componentes, sum(c.qtd * b.mp) as mp, sum(c.qtd * b.tempo) as tempo,
    sum(c.qtd * coalesce(b.valor_faccao, 0)) as faccao
  from mali.composicao c join base b on b.id = c.componente_id where c.ativo group by c.produto_id
), cm as (
  select coalesce((valor->>'valor')::numeric, 0) as v from mali.parametros where chave = 'custo_minuto'
)
select b.id as produto_id, b.nome as produto, b.codigo, b.codigo_estoque, b.preco, b.valor_faccao, b.ativo,
  b.mp::numeric(12,2) as custo_mp_proprio, coalesce(c.mp, 0)::numeric(12,2) as custo_mp_componentes,
  (b.mp + coalesce(c.mp, 0))::numeric(12,2) as custo_mp,
  b.tempo as tempo_proprio, (b.tempo + coalesce(c.tempo, 0)) as tempo_seg,
  b.operacoes, b.itens_mp, coalesce(c.componentes, 0) as componentes,
  coalesce((select v from cm), 0) as custo_minuto,
  round((b.tempo + coalesce(c.tempo, 0)) / 60.0 * coalesce((select v from cm), 0), 2) as custo_costura,
  (b.mp + coalesce(c.mp, 0) + round((b.tempo + coalesce(c.tempo, 0)) / 60.0 * coalesce((select v from cm), 0), 2))::numeric(12,2) as custo_interno,
  case when b.valor_faccao is not null or c.faccao > 0
       then (b.mp + coalesce(c.mp, 0) + coalesce(b.valor_faccao, c.faccao, 0))::numeric(12,2) end as custo_faccao
from base b left join comp c on c.produto_id = b.id;
grant select on mali.v_custo_produto to authenticated;

revoke execute on all functions in schema mali from public, anon;
grant execute on function mali.proximos_codigos(), mali.criar_produto(jsonb), mali.salvar_custo_minuto(jsonb) to authenticated;
