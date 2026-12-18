-- Link a GST bill customer to the matching row in Admin > Customers,
-- so the bill's customer search shows each firm once.
begin;
alter table gst_bill_parties
  add column if not exists customer_id bigint references customers(id) on delete set null;
create index if not exists gst_bill_parties_customer_id_idx on gst_bill_parties(customer_id);
commit;
