-- Server-only. Device credentials and QR codes are never stored in plaintext.
create table if not exists pairing_labels (
  device_id text primary key,
  claim_hash text unique,
  token_hash text unique,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  check ((used_at is null and claim_hash is not null and token_hash is not null)
     or (used_at is not null and claim_hash is null and token_hash is null))
);
alter table pairing_labels enable row level security;
revoke all on pairing_labels from public;
