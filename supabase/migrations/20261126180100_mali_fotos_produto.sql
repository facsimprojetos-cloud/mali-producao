-- Fotos do produto (frente/costas) no Supabase Storage: bucket "mali-produtos".
-- Leitura pública (as fotos saem na ficha impressa e na tela); gravar/trocar/apagar só com o perfil "cadastros".
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'Sem schema storage (ambiente de teste): bucket não criado.';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('mali-produtos', 'mali-produtos', true, 5242880, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

  execute $p$create policy mali_fotos_le on storage.objects for select to authenticated
    using (bucket_id = 'mali-produtos')$p$;
  execute $p$create policy mali_fotos_insere on storage.objects for insert to authenticated
    with check (bucket_id = 'mali-produtos' and (select mali.tem_perfil('cadastros')))$p$;
  execute $p$create policy mali_fotos_altera on storage.objects for update to authenticated
    using (bucket_id = 'mali-produtos' and (select mali.tem_perfil('cadastros')))
    with check (bucket_id = 'mali-produtos' and (select mali.tem_perfil('cadastros')))$p$;
  execute $p$create policy mali_fotos_exclui on storage.objects for delete to authenticated
    using (bucket_id = 'mali-produtos' and (select mali.tem_perfil('cadastros')))$p$;
end $$;
