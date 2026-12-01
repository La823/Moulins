-- v_purchase_invoices took every Day Book year. Since FY 2026-27's Day Book
-- was loaded (24 Nov 2026), each of this year's purchase bills appeared twice
-- in the cheque register — once from the live Marg API (ede:…) and once from
-- the Day Book (daybook:…) — doubling "to pay". The live API covers FY
-- 2026-27 onwards, so the Day Book now only supplies the years before it (the
-- same rule the All Bills page uses).
--
-- First, any payment linked to a FY 2026-27 Day Book bill is moved to the same
-- bill from the API (same Marg party and bill no.; on 1 Dec 2026 that was one
-- link: queued cheque 2712, AKSHAR P000687, daybook:19822 → ede:86083).
UPDATE supplier_payment_invoices a
   SET invoice_key = 'ede:' || m.voucher
  FROM marg_daybook_vouchers v
  JOIN LATERAL (
        SELECT b.voucher FROM marg_ede_bills b
         WHERE b.party_code = v.party_code AND b.bill_no = v.entry_no AND NOT b.is_deleted AND NOT b.is_cancelled
         ORDER BY b.voucher LIMIT 1
  ) m ON true
 WHERE a.invoice_key = 'daybook:' || v.id
   AND v.fy >= '2026-27'
   AND NOT EXISTS (SELECT 1 FROM supplier_payment_invoices x WHERE x.payment_id = a.payment_id AND x.invoice_key = 'ede:' || m.voucher);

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
    AND v.fy < '2026-27';
