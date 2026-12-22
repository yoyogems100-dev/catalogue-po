-- GST bill maker (Admin > GST bills): the tax invoices YOYO GEMS used to make
-- in an Excel bill book, one sheet per bill. Three new private tables; nothing
-- existing changes. Only the admin (service role) reads or writes them:
-- RLS is on with no policies, and anon/authenticated have no grants.
-- Repeat-safe.
begin;

-- Customers the bills are made out to. `defaults` holds what their next bill
-- starts from (last description, HSN, unit, rate, tax).
create table if not exists gst_bill_parties (
  id bigserial primary key,
  name text not null check (btrim(name) <> ''),
  address text not null default '',
  gstin text not null default '',
  email text not null default '',
  defaults jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row per bill. The buyer, lines and seller are copies as printed, so
-- editing a customer or the seller details later leaves past bills alone.
-- Amounts are what the bill shows; lines hold qty/rate/unit/disc per row.
create table if not exists gst_bills (
  id bigserial primary key,
  fy text not null check (fy ~ '^\d{4}-\d{2}$'),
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
  -- PDF file name without .pdf, e.g. '283- Gold Prince (GST-E)'; '' = made from the number and customer.
  file_name text not null default '' check (length(file_name) <= 120),
  source text not null default 'app' check (source in ('app', 'excel')),
  cancelled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (fy, invoice_no)
);
create index if not exists gst_bills_party_idx on gst_bills (party_id);
create index if not exists gst_bills_date_idx on gst_bills (bill_date desc);

-- The seller block, bank details and footer printed on new bills.
create table if not exists gst_bill_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table gst_bill_parties enable row level security;
alter table gst_bills enable row level security;
alter table gst_bill_settings enable row level security;
revoke all on gst_bill_parties, gst_bills, gst_bill_settings from anon, authenticated;
revoke all on sequence gst_bill_parties_id_seq, gst_bills_id_seq from anon, authenticated;

commit;
