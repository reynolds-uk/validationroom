-- Override: make the receipts bucket public.
update storage.buckets set public = true where id = 'receipts';
