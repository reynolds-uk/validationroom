-- Passports, badges and receipt pages look a repository's receipts up by name,
-- newest first. The log is small enough to work without this for now.
create index if not exists receipts_repo_seq_idx on public.receipts (repo, seq desc);
