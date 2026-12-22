-- 20261222 — Vendor details: what the brand's own vendor list keeps on a company.
--
-- Shown in Business admin → Vendors → Details. contact_email is only a contact:
-- it is never a sign-in, which still comes from inviting an owner.
-- vendor_code is the brand's own number for the company (e.g. from its ERP),
-- not one of the join codes in vendor_codes. Re-running changes nothing.

ALTER TABLE public.vendors
    ADD COLUMN IF NOT EXISTS vendor_code   text,
    ADD COLUMN IF NOT EXISTS zone          text,
    ADD COLUMN IF NOT EXISTS contact_name  text,
    ADD COLUMN IF NOT EXISTS contact_phone text,
    ADD COLUMN IF NOT EXISTS contact_email text,
    ADD COLUMN IF NOT EXISTS pan           text,
    ADD COLUMN IF NOT EXISTS address       text;
