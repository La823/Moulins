-- Marg's ledger pull sometimes carries a supplier bill's purchase and GST
-- lines (code1 = the supplier) but not the supplier's own line, though its
-- balance counts the bill: Biodeal (QF) P000632, Rs 2,66,175, 31 Aug 2026,
-- found 5 Dec 2026. A party's own line is always minus the lines against it
-- (1,730 of 1,731 supplier vouchers checked), so the view puts the missing
-- one back for parties linked to a manufacturer. Nothing is stored; the
-- columns are unchanged.
CREATE OR REPLACE VIEW v_marg_party_ledger AS
SELECT l.code AS party_code,
       l.line_date AS voucher_date,
       CASE l.book WHEN 'A' THEN 'purchase' WHEN 'P' THEN 'payment' WHEN 'R' THEN 'receipt' WHEN 'S' THEN 'sale'
                   WHEN 'D' THEN 'debit_note' WHEN 'E' THEN 'credit_note' WHEN 'J' THEN 'journal' WHEN 'C' THEN 'contra'
                   ELSE lower(l.book) END AS voucher_kind,
       GREATEST(l.amount, 0) AS debit,
       GREATEST(-l.amount, 0) AS credit,
       l.remark AS narration,
       l.voucher AS voucher_id,
       l.id AS entry_id,
       'live'::text AS source
FROM marg_ede_account_lines l
UNION ALL
SELECT m.party_code, m.voucher_date,
       CASE m.book WHEN 'A' THEN 'purchase' WHEN 'P' THEN 'payment' WHEN 'R' THEN 'receipt' WHEN 'S' THEN 'sale'
                   WHEN 'D' THEN 'debit_note' WHEN 'E' THEN 'credit_note' WHEN 'J' THEN 'journal' WHEN 'C' THEN 'contra'
                   ELSE lower(m.book) END,
       GREATEST(m.amount, 0), GREATEST(-m.amount, 0), m.remark, m.voucher, m.entry_id, 'live'::text
FROM (
    SELECT l.code1 AS party_code, MIN(l.line_date) AS voucher_date, MIN(l.book) AS book, -SUM(l.amount) AS amount,
           MIN(l.remark) AS remark, l.voucher, -MIN(l.id) AS entry_id
    FROM marg_ede_account_lines l
    WHERE l.code1 IN (SELECT party_code FROM manufacturer_marg_parties) AND l.code <> l.code1
      AND NOT EXISTS (SELECT 1 FROM marg_ede_account_lines o WHERE o.voucher = l.voucher AND o.code = l.code1)
    GROUP BY l.code1, l.voucher
) m
UNION ALL
SELECT d.party_code, d.voucher_date, d.voucher_kind, d.debit, d.credit, d.narration, d.voucher_id, d.entry_id, 'daybook'::text
FROM v_marg_daybook_ledger d
WHERE d.voucher_date < COALESCE((SELECT MIN(line_date) FROM marg_ede_account_lines), 'infinity'::date);
