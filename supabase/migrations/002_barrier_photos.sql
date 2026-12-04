-- Report images are already processed by the client and displayed by public URL.
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('barrier-photos', 'barrier-photos', true, array['image/jpeg'])
on conflict (id) do nothing;

create policy "Reporters can upload photos to their own folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'barrier-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
