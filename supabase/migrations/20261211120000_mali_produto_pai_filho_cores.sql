-- Produto pai e filhos (composição), tipo do produto, código do filho e cores do produto.
-- Produto pai = o que a loja vende (ex.: CONJUNTO CAROL); filhos = o que a produção faz (TOP CAROL, SHORT CAROL).
-- Produto sem componentes é pai dele mesmo. Código do filho = prefixo do tipo do filho + código de estoque do pai (CJ052 → TP052 / SH052).

create or replace function mali._norm_nome(t text) returns text language sql immutable as $$
  select upper(translate(trim(regexp_replace(coalesce(t,''), '\s+', ' ', 'g')), 'ÁÀÂÃÉÊÍÓÔÕÚÜÇáàâãéêíóôõúüç', 'AAAAEEIOOOUUCaaaaeeiooouuc'))
$$;

-- tipo do produto (prefixo do código de produção)
alter table mali.produtos add column if not exists prefixo text references mali.tipos_produto(prefixo);
update mali.produtos set prefixo = upper(left(codigo, 2))
 where prefixo is null and upper(left(codigo, 2)) in (select prefixo from mali.tipos_produto);
update mali.produtos set prefixo = case
    when mali._norm_nome(nome) ~ '^(TOP)' then 'TP'
    when mali._norm_nome(nome) ~ '^(SHORT)' then 'SH'
    when mali._norm_nome(nome) ~ '^(CALCA |LEGGING)' then 'CL'
    when mali._norm_nome(nome) ~ '^(BLUSA|CROPPED|CAMISA |CAMISETA)' then 'BL'
    when mali._norm_nome(nome) ~ '^(CONJ|CJ )' then 'CJ'
    when mali._norm_nome(nome) ~ '^(CUECA)' then 'CU'
    when mali._norm_nome(nome) ~ '^(TANGA)' then 'TG'
    when mali._norm_nome(nome) ~ '^(CAMISOLA)' then 'CM'
    when mali._norm_nome(nome) ~ '^(MACAQUINHO)' then 'MC'
    when mali._norm_nome(nome) ~ '^(PIJAMA|DOLL|BABY DOLL)' then 'PJ'
    when mali._norm_nome(nome) ~ '^(REGATA)' then 'RG'
    when mali._norm_nome(nome) ~ '^(CASACO)' then 'CS'
    when mali._norm_nome(nome) ~ '^(SUTIA)' then 'ST'
    else 'OT' end
 where prefixo is null and ativo;

-- código do filho: prefixo do filho + código de estoque do pai (só preenche quando o filho não tem código)
create or replace function mali._codigo_filho(p_filho bigint) returns void
language plpgsql security definer set search_path to '' as $$
declare f record; v_pai_est text; v_cod text;
begin
  select * into f from mali.produtos where id = p_filho;
  if not found or coalesce(f.codigo, '') <> '' or f.prefixo is null then return; end if;
  select p.codigo_estoque into v_pai_est from mali.composicao c join mali.produtos p on p.id = c.produto_id
   where c.componente_id = p_filho and c.ativo and p.codigo_estoque ~ '^[0-9]+$' order by c.id limit 1;
  if v_pai_est is null then return; end if;
  v_cod := f.prefixo || v_pai_est;
  if exists (select 1 from mali.produtos where upper(codigo) = v_cod) then return; end if;
  update mali.produtos set codigo = v_cod where id = p_filho;
end $$;
revoke execute on function mali._codigo_filho(bigint) from public, anon, authenticated;

create or replace function mali._composicao_codigo() returns trigger
language plpgsql security definer set search_path to '' as $$
begin perform mali._codigo_filho(new.componente_id); return new; end $$;
drop trigger if exists composicao_codigo on mali.composicao;
create trigger composicao_codigo after insert or update on mali.composicao for each row execute function mali._composicao_codigo();

create or replace function mali._produto_prefixo_codigo() returns trigger
language plpgsql security definer set search_path to '' as $$
begin perform mali._codigo_filho(new.id); return new; end $$;
drop trigger if exists produto_prefixo_codigo on mali.produtos;
create trigger produto_prefixo_codigo after update of prefixo on mali.produtos for each row execute function mali._produto_prefixo_codigo();
revoke execute on function mali._composicao_codigo() from public, anon, authenticated;
revoke execute on function mali._produto_prefixo_codigo() from public, anon, authenticated;

-- criar_produto passa a gravar o prefixo
create or replace function mali.criar_produto(p_dados jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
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
  insert into mali.produtos(codigo, codigo_estoque, nome, prefixo, preco, valor_faccao, estamparia_apos, foto_url, obs)
  values (v_prod, v_est, v_nome, v_pref, nullif(p_dados->>'preco','')::numeric, nullif(p_dados->>'valor_faccao','')::numeric,
          coalesce((p_dados->>'estamparia_apos')::boolean, false), nullif(p_dados->>'foto_url',''), nullif(p_dados->>'obs',''))
  returning id into v_id;
  perform mali._audit('criar_produto', 'produtos', v_id::text, jsonb_build_object('codigo', v_prod, 'codigo_estoque', v_est, 'nome', v_nome));
  return jsonb_build_object('id', v_id, 'codigo', v_prod, 'codigo_estoque', v_est);
end $f$;

-- cores do produto
create table if not exists mali.produto_cores (
  produto_id bigint not null references mali.produtos(id) on delete cascade,
  cor_id bigint not null references mali.cores(id),
  primary key (produto_id, cor_id)
);
create index if not exists produto_cores_cor on mali.produto_cores(cor_id);
alter table mali.produto_cores enable row level security;
grant select, insert, update, delete on mali.produto_cores to authenticated;
drop policy if exists leitura_usuarios on mali.produto_cores;
drop policy if exists cadastros_insere on mali.produto_cores;
drop policy if exists cadastros_altera on mali.produto_cores;
drop policy if exists cadastros_exclui on mali.produto_cores;
create policy leitura_usuarios on mali.produto_cores for select to authenticated using ((select mali.eh_usuario()));
create policy cadastros_insere on mali.produto_cores for insert to authenticated with check ((select mali.tem_perfil('cadastros')));
create policy cadastros_altera on mali.produto_cores for update to authenticated using ((select mali.tem_perfil('cadastros'))) with check ((select mali.tem_perfil('cadastros')));
create policy cadastros_exclui on mali.produto_cores for delete to authenticated using ((select mali.tem_perfil('cadastros')));

-- ---------- carga inicial ----------
-- filhos do CONJ CAROL BLACKOUT (052): TOP CAROL BLACKOUT (TP052) e SHORT CAROL BLACKOUT (SH052)
insert into mali.produtos(nome, prefixo, estamparia_apos)
select n, pf, coalesce((select estamparia_apos from mali.produtos where id = base), false)
from (values ('TOP CAROL BLACKOUT', 'TP', 8), ('SHORT CAROL BLACKOUT', 'SH', 9)) v(n, pf, base)
where not exists (select 1 from mali.produtos p where upper(p.nome) = v.n);

insert into mali.composicao(produto_id, componente_id, qtd)
select pai.id, fil.id, 1
from (values ('CONJUNTO CAROL', 'TOP CAROL'), ('CONJUNTO CAROL', 'SHORT CAROL'),
             ('CONJ CAROL BLACKOUT', 'TOP CAROL BLACKOUT'), ('CONJ CAROL BLACKOUT', 'SHORT CAROL BLACKOUT')) v(pai, fil)
join mali.produtos pai on upper(pai.nome) = v.pai
join mali.produtos fil on upper(fil.nome) = v.fil
on conflict (produto_id, componente_id) do nothing;

-- cores: combinações modelo × cor do estoque da loja (planilha ESTOQUE MALI) + cores já cortadas no app; filhos herdam as cores do pai
with est(modelo, cor) as (values ('BABY DOLL ANITTA','SORTIDOS'),('BLUSA DE TULE BETH','BIC'),('BLUSA DE TULE BETH','BRANCO'),('BLUSA DE TULE BETH','CINZA'),('BLUSA DE TULE BETH','GOIABA'),('BLUSA DE TULE BETH','LILÁS'),('BLUSA DE TULE BETH','MARINHO'),('BLUSA DE TULE BETH','PRETO'),('BLUSA DE TULE BETH','ROMANCE'),('BLUSA DE TULE BETH','ROSA'),('BLUSA DE TULE BETH','ROSÊ'),('BLUSA DE TULE BETH','ROYAL'),('BLUSA DE TULE BETH','RUBI'),('BLUSA DE TULE BETH','VERMELHO'),('CALÇA JOGGER','GRAFITE'),('CALÇA JOGGER','MESCLA'),('CALÇA JOGGER','PRETO'),('CALÇA LEGGING','CHUMBO'),('CALÇA LEGGING','FROZEN'),('CALÇA LEGGING','MARINHO'),('CALÇA LEGGING','MARROM'),('CALÇA LEGGING','PRETO'),('CALÇA LEGGING','VERDE MILITAR'),('CALÇA LEGGING','VINHO'),('CALÇA LEGGING SUBLIMADA','SORTIDOS'),('CALÇA LEGGING SUBLIMADA','SUBLIMADA'),('CALÇA LEGGING TIKTOK','BIC'),('CALÇA LEGGING TIKTOK','CAPPUCINO'),('CALÇA LEGGING TIKTOK','CHUMBO'),('CALÇA LEGGING TIKTOK','FROZEN'),('CALÇA LEGGING TIKTOK','GRAFITE'),('CALÇA LEGGING TIKTOK','LILÁS'),('CALÇA LEGGING TIKTOK','MARAGOGI'),('CALÇA LEGGING TIKTOK','MARINHO'),('CALÇA LEGGING TIKTOK','MARROM'),('CALÇA LEGGING TIKTOK','MERLOT'),('CALÇA LEGGING TIKTOK','ODALISCA'),('CALÇA LEGGING TIKTOK','PRETO'),('CALÇA LEGGING TIKTOK','VERDE LIMA'),('CALÇA LEGGING TIKTOK','VERDE MILITAR'),('CALÇA LEGGING TIKTOK','VINHO'),('CALÇA LEGGING TIKTOK','VULCANO'),('CALÇA LEGGING WORK','PRETO'),('CAMISOLA AMAMENTAÇÃO','SORTIDOS'),('CASACO BOLSO LATERAL','GRAFITE'),('CASACO BOLSO LATERAL','PRETO'),('CASACO CANGURU','GRAFITE'),('CASACO CANGURU','MARINHO'),('CASACO CANGURU','MESCLA'),('CASACO CANGURU','PRETO'),('CJ CASACO + JOGGER','CAPPUCINO'),('CJ CASACO + JOGGER','GRAFITE'),('CJ CASACO + JOGGER','MARINHO'),('CJ CASACO + JOGGER','MARROM'),('CJ CASACO + JOGGER','MESCLA'),('CJ CASACO + JOGGER','PRETO'),('CJ CASACO + JOGGER','ROSA'),('CONJ CAROL BLACKOUT','AMARELO'),('CONJ CAROL BLACKOUT','AZUL CLARO'),('CONJ CAROL BLACKOUT','BIC'),('CONJ CAROL BLACKOUT','BRANCO'),('CONJ CAROL BLACKOUT','CAPPUCINO'),('CONJ CAROL BLACKOUT','LILÁS'),('CONJ CAROL BLACKOUT','MARAGOGI'),('CONJ CAROL BLACKOUT','MARINHO'),('CONJ CAROL BLACKOUT','MARROM'),('CONJ CAROL BLACKOUT','MERLOT'),('CONJ CAROL BLACKOUT','PRETO'),('CONJ CAROL BLACKOUT','ROSA BEBÊ'),('CONJ CAROL BLACKOUT','VERDE CLARO'),('CONJ CAROL BLACKOUT','VERDE MILITAR'),('CONJ CAROL BLACKOUT','VERDE OLIVA'),('CONJ CAROL BLACKOUT','VERMELHO'),('CONJ CAROL BLACKOUT','VINHO'),('CONJ CAROL BLACKOUT','VULCANO'),('CONJ VIRGINIA BLACKOUT','BIC'),('CONJ VIRGINIA BLACKOUT','CAPPUCINO'),('CONJ VIRGINIA BLACKOUT','CHUMBO'),('CONJ VIRGINIA BLACKOUT','LILÁS'),('CONJ VIRGINIA BLACKOUT','MARAGOGI'),('CONJ VIRGINIA BLACKOUT','MARINHO'),('CONJ VIRGINIA BLACKOUT','MARROM'),('CONJ VIRGINIA BLACKOUT','MERLOT'),('CONJ VIRGINIA BLACKOUT','PRETO'),('CONJ VIRGINIA BLACKOUT','ROSA'),('CONJ VIRGINIA BLACKOUT','ROYAL'),('CONJ VIRGINIA BLACKOUT','VERDE MILITAR'),('CONJ VIRGINIA BLACKOUT','VINHO'),('CONJ VIRGINIA BLACKOUT','VULCANO'),('CONJUNTO CANELADO','AZULEJO'),('CONJUNTO CANELADO','CINZA'),('CONJUNTO CANELADO','MARINHO'),('CONJUNTO CANELADO','MARROM'),('CONJUNTO CANELADO','ODALISCA'),('CONJUNTO CANELADO','PRETO'),('CONJUNTO CANELADO','VERDE LIMA'),('CONJUNTO CANELADO','VERDE MILITAR'),('CONJUNTO CAROL','AZUL CLARO'),('CONJUNTO CAROL','BIC'),('CONJUNTO CAROL','CAPPUCINO'),('CONJUNTO CAROL','CHUMBO'),('CONJUNTO CAROL','CINZA'),('CONJUNTO CAROL','FROZEN'),('CONJUNTO CAROL','GRAFITE'),('CONJUNTO CAROL','LILÁS'),('CONJUNTO CAROL','MARINHO'),('CONJUNTO CAROL','MARROM'),('CONJUNTO CAROL','MERLOT'),('CONJUNTO CAROL','PINK'),('CONJUNTO CAROL','PRETO'),('CONJUNTO CAROL','ROSA'),('CONJUNTO CAROL','VERDE LIMA'),('CONJUNTO CAROL','VERDE MILITAR'),('CONJUNTO CAROL','VERMELHO'),('CONJUNTO CAROL','VINHO'),('CONJUNTO CAROL','VULCANO'),('CONJUNTO VIRGÍNIA','BIC'),('CONJUNTO VIRGÍNIA','CAPPUCINO'),('CONJUNTO VIRGÍNIA','CHUMBO'),('CONJUNTO VIRGÍNIA','CINZA'),('CONJUNTO VIRGÍNIA','FROZEN'),('CONJUNTO VIRGÍNIA','GRAFITE'),('CONJUNTO VIRGÍNIA','LILÁS'),('CONJUNTO VIRGÍNIA','MARINHO'),('CONJUNTO VIRGÍNIA','MARROM'),('CONJUNTO VIRGÍNIA','MESCLA'),('CONJUNTO VIRGÍNIA','PINK'),('CONJUNTO VIRGÍNIA','PRETO'),('CONJUNTO VIRGÍNIA','ROSA'),('CONJUNTO VIRGÍNIA','VERDE LIMA'),('CONJUNTO VIRGÍNIA','VERDE MILITAR'),('CONJUNTO VIRGÍNIA','VERMELHO'),('CONJUNTO VIRGÍNIA','VINHO'),('CROPPED DE TULE','SORTIDOS'),('CROPPED TULE ANITA','SORTIDOS'),('DOLL AMAMENTAÇÃO','SORTIDOS'),('MACAQUINHO','BIC'),('MACAQUINHO','CHUMBO'),('MACAQUINHO','CINZA'),('MACAQUINHO','GRAFITE'),('MACAQUINHO','MARAGOGI'),('MACAQUINHO','MARINHO'),('MACAQUINHO','MARROM'),('MACAQUINHO','MERLOT'),('MACAQUINHO','ODALISCA'),('MACAQUINHO','PRETO'),('MACAQUINHO','VERDE LIMA'),('MACAQUINHO','VERDE MILITAR'),('MACAQUINHO','VERDE OLIVA'),('MACAQUINHO','VERMELHO'),('MACAQUINHO','VINHO'),('PIJAMA','SORTIDOS'),('PIJAMA AMAMENTAÇÃO','SORTIDOS'),('REGATA ENJOY','MARINHO'),('REGATA ENJOY','PRETO'),('REGATA SLIM','BRANCO'),('REGATA SLIM','MARINHO'),('REGATA SLIM','MARROM'),('REGATA SLIM','PRETO'),('REGATA SLIM','VINHO'),('SHORT CRIS','CAPPUCINO'),('SHORT CRIS','GRAFITE'),('SHORT CRIS','MARROM'),('SHORT CRIS','MESCLA'),('SHORT CRIS','PRETO'),('SHORT ESTAMPADO','SORTIDOS'),('SUTIÃ AMAMENTAÇÃO 02','BEGE'),('SUTIÃ AMAMENTAÇÃO 02','BRANCO'),('SUTIÃ AMAMENTAÇÃO 02','PRETO'),('SUTIÃ AMAMENTAÇÃO 02','ROSA'),('TANGA CANELADA FIO','MARROM'),('TANGA CANELADA FIO','ODALISCA'),('TANGA CANELADA FIO','PRETO'),('TOP DOLL BLOGUEIRA','SORTIDOS'),('TOP DOLL VIRGINIA','SORTIDOS'),('TOP VIRGINIA','BIC')),
liga as (
  select p.id produto_id, c.id cor_id from est
  join mali.produtos p on mali._norm_nome(p.nome) = mali._norm_nome(est.modelo)
  join mali.cores c on mali._norm_nome(c.nome) = mali._norm_nome(est.cor)
  union
  select ct.produto_id, cc.cor_id from mali.cortes ct join mali.corte_cores cc on cc.corte_id = ct.id where cc.cor_id is not null
)
insert into mali.produto_cores(produto_id, cor_id)
select produto_id, cor_id from liga
union
select co.componente_id, l.cor_id from liga l join mali.composicao co on co.produto_id = l.produto_id and co.ativo
on conflict do nothing;
