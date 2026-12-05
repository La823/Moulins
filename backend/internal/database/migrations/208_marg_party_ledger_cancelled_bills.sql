-- A purchase bill cancelled in Marg keeps its ledger lines in the pull, but
-- Marg's balance leaves it out: Yaxon P000740 (Rs 2,18,400), Vrindavan
-- P000221, Megma P000531, Akshar P000795 (found 5 Dec 2026). The view skips
-- the lines of cancelled or deleted purchase bills (type P only: a cancelled
-- return challan's debit note still counts, e.g. Smayan PD00002). With 207's
-- missing-line fix every supplier's lines add up to Marg's balance.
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
WHERE l.voucher NOT IN (SELECT voucher FROM marg_ede_bills WHERE bill_type = 'P' AND (is_cancelled OR is_deleted))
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
      AND l.voucher NOT IN (SELECT voucher FROM marg_ede_bills WHERE bill_type = 'P' AND (is_cancelled OR is_deleted))
      AND NOT EXISTS (SELECT 1 FROM marg_ede_account_lines o WHERE o.voucher = l.voucher AND o.code = l.code1)
    GROUP BY l.code1, l.voucher
) m
UNION ALL
SELECT d.party_code, d.voucher_date, d.voucher_kind, d.debit, d.credit, d.narration, d.voucher_id, d.entry_id, 'daybook'::text
FROM v_marg_daybook_ledger d
WHERE d.voucher_date < COALESCE((SELECT MIN(line_date) FROM marg_ede_account_lines), 'infinity'::date);
