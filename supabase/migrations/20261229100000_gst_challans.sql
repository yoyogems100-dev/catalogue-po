-- Delivery challans (Admin > Delivery challans): same shape as gst_bills, with
-- their own number series. Customers (gst_bill_parties) and gst_bill_settings are
-- shared. One new private table; nothing existing changes. Repeat-safe.
begin;

create table if not exists gst_challans (
  id bigserial primary key,
  fy text not null check (fy ~ '^\d{4}-\d{2}$'),
  -- The Challan No.; column names match gst_bills so both use the same code.
  invoice_no integer not null check (invoice_no > 0),
  bill_date date not null,
  party_id bigint references gst_bill_parties(id) on delete set null,
  buyer jsonb not null,
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  tax_kind text not null check (tax_kind in ('igst', 'cgst_sgst')),
  tax_rate numeric(7,4) not null check (tax_rate >= 0),
  round_off numeric(12,2) not null default 0,
  total numeric(14,2) not null,
  refs jsonb not null default '{}'::jsonb,
  seller jsonb not null default '{}'::jsonb,
  file_name text not null default '' check (length(file_name) <= 120),
  source text not null default 'app' check (source in ('app', 'excel')),
  cancelled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (fy, invoice_no)
);
create index if not exists gst_challans_party_idx on gst_challans (party_id);
create index if not exists gst_challans_date_idx on gst_challans (bill_date desc);

alter table gst_challans enable row level security;
revoke all on gst_challans from anon, authenticated;
revoke all on sequence gst_challans_id_seq from anon, authenticated;

commit;
