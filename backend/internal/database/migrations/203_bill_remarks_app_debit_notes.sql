-- Cheque Register: remarks on purchase bills, and debit notes made in the app.
--
-- A remark is a note staff leave on a bill ("rate diff of ₹2 on 40 strips —
-- asked for a debit note"); a bill can have several, each with who and when.
--
-- An app debit note is a credit staff raise against a supplier — usually
-- against one bill — before (or instead of) the accountant entering it in
-- Marg. It counts at once: it takes the amount off that bill's cheque (or off
-- the next cheque to the supplier), exactly like a Marg debit note. When the
-- accountant enters it in Marg, it is linked to Marg's note (status in_marg)
-- and from then on only Marg's note counts, so it is never counted twice.
-- Cancelling one gives back what it took off a cheque still in the queue.

CREATE TABLE IF NOT EXISTS purchase_bill_remarks (
    id          BIGSERIAL PRIMARY KEY,
    invoice_key TEXT NOT NULL,                 -- v_purchase_invoices.invoice_key
    note        TEXT NOT NULL,
    created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS purchase_bill_remarks_key_idx ON purchase_bill_remarks (invoice_key, created_at);

CREATE TABLE IF NOT EXISTS app_debit_notes (
    id                  BIGSERIAL PRIMARY KEY,
    party_code          TEXT NOT NULL,         -- the supplier's Marg party
    against_invoice_key TEXT,                  -- the bill it is against (none: the supplier in general)
    note_date           DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Kolkata')::date),
    amount              NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    reason              TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_marg', 'cancelled')),
    marg_invoice_key    TEXT,                  -- the Marg debit note it became (in_marg)
    created_by          UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS app_debit_notes_party_idx ON app_debit_notes (party_code, status);
CREATE INDEX IF NOT EXISTS app_debit_notes_against_idx ON app_debit_notes (against_invoice_key) WHERE status = 'open';

-- v_purchase_invoices as in 200, plus the open app debit notes (source 'app',
-- key 'app:<id>'), so To pay, the dues and the cheque amounts count them.
CREATE OR REPLACE VIEW v_purchase_invoices AS
 SELECT 'ede:'::text || b.voucher::text AS invoice_key,
        CASE
            WHEN b.bill_type = 'P'::text THEN 'invoice'::text
            ELSE 'debit_note'::text
        END AS kind,
    'api'::text AS source,
    b.party_code,
    b.bill_no AS marg_no,
    ( SELECT string_agg(DISTINCT st.supplier_invoice, ', '::text) AS string_agg
           FROM marg_ede_bill_items i
             JOIN v_marg_ede_stock st ON st.product_pid = i.product_pid AND st.batch = i.batch
          WHERE i.voucher = b.voucher AND NOT i.is_deleted AND st.supplier_invoice IS NOT NULL AND b.bill_type = 'P'::text) AS supplier_bill_no,
    b.bill_date,
    b.total
   FROM marg_ede_bills b
  WHERE (b.bill_type = ANY (ARRAY['P'::text, 'B'::text, 'u'::text])) AND NOT b.is_deleted AND NOT b.is_cancelled
UNION ALL
 SELECT 'daybook:'::text || v.id::text AS invoice_key,
        CASE
            WHEN v.kind = 'purchase'::text THEN 'invoice'::text
            ELSE 'debit_note'::text
        END AS kind,
    'daybook'::text AS source,
    v.party_code,
    v.entry_no AS marg_no,
    NULLIF(TRIM(BOTH FROM v.ref_no), ''::text) AS supplier_bill_no,
    COALESCE(v.ref_date, v.voucher_date) AS bill_date,
    v.total
   FROM marg_daybook_vouchers v
  WHERE v.kind = ANY (ARRAY['purchase'::text, 'debit_note'::text])
    AND v.fy < '2026-27'
UNION ALL
 SELECT 'app:'::text || n.id::text AS invoice_key,
    'debit_note'::text AS kind,
    'app'::text AS source,
    n.party_code,
    NULL::text AS marg_no,
    NULL::text AS supplier_bill_no,
    n.note_date AS bill_date,
    n.amount AS total
   FROM app_debit_notes n
  WHERE n.status = 'open';
