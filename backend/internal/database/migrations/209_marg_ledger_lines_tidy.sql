-- Marg's ledger pull (APIType 1) has two faults, found 5 Dec 2026; Marg's
-- party balances are right, the lines are not:
--  1. A purchase bill cancelled in Marg keeps its lines in the pull, but the
--     balance leaves it out (Yaxon P000740 Rs 2,18,400, Vrindavan P000221,
--     Megma P000531, Akshar P000795). Those lines are now marked is_deleted.
--     Only type P: a cancelled return challan's debit note still counts
--     (Smayan PD00002).
--  2. A bill sometimes comes without the supplier's own line, only the
--     purchase/GST lines against it (Biodeal P000632 Rs 2,66,175). The party
--     line is always minus the lines against it (1,730 of 1,731 supplier
--     vouchers), so it is stored, rebuilt = true, id = minus Marg's lowest
--     line id of the voucher. Suppliers (manufacturer-linked parties) only.
-- Triggers keep this right after every sync, whatever code runs it: a full
-- pull deletes and re-inserts every line; a quick pull replaces the vouchers
-- it carries; a bill can be cancelled in a later pull. A failure only warns,
-- it never stops a sync. With this, every supplier's lines (not deleted)
-- add up to Marg's balance. Replaces the read-time repairs of 207/208.

ALTER TABLE marg_ede_account_lines ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE marg_ede_account_lines ADD COLUMN IF NOT EXISTS rebuilt BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION marg_ledger_lines_tidy() RETURNS void AS $$
BEGIN
    -- 1. lines of cancelled / deleted purchase bills: deleted (and back if a bill is restored)
    UPDATE marg_ede_account_lines l SET is_deleted = true
    WHERE NOT l.is_deleted
      AND EXISTS (SELECT 1 FROM marg_ede_bills b WHERE b.voucher = l.voucher AND b.bill_type = 'P' AND (b.is_cancelled OR b.is_deleted));
    UPDATE marg_ede_account_lines l SET is_deleted = false
    WHERE l.is_deleted
      AND NOT EXISTS (SELECT 1 FROM marg_ede_bills b WHERE b.voucher = l.voucher AND b.bill_type = 'P' AND (b.is_cancelled OR b.is_deleted));

    -- 2. rebuilt supplier lines no longer needed: Marg sent the real one, or the bill was cancelled
    DELETE FROM marg_ede_account_lines r
    WHERE r.rebuilt
      AND (r.is_deleted
           OR EXISTS (SELECT 1 FROM marg_ede_account_lines o WHERE o.voucher = r.voucher AND o.code = r.code AND NOT o.rebuilt)
           OR NOT EXISTS (SELECT 1 FROM marg_ede_account_lines c WHERE c.voucher = r.voucher AND c.code1 = r.code AND c.code <> c.code1 AND NOT c.rebuilt));

    -- ... and the missing ones put back
    INSERT INTO marg_ede_account_lines (id, voucher, line_date, book, code, amount, remark, synced_at, rebuilt)
    SELECT -MIN(l.id), l.voucher, MIN(l.line_date), MIN(l.book), l.code1, -SUM(l.amount), MIN(l.remark), NOW(), true
    FROM marg_ede_account_lines l
    WHERE l.code1 IN (SELECT party_code FROM manufacturer_marg_parties)
      AND l.code <> l.code1 AND NOT l.rebuilt AND NOT l.is_deleted
      AND NOT EXISTS (SELECT 1 FROM marg_ede_account_lines o WHERE o.voucher = l.voucher AND o.code = l.code1)
    GROUP BY l.voucher, l.code1
    ON CONFLICT (id) DO NOTHING;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION marg_ledger_lines_tidy_trg() RETURNS trigger AS $$
BEGIN
    IF pg_trigger_depth() > 1 THEN
        RETURN NULL; -- the tidy's own writes
    END IF;
    BEGIN
        PERFORM marg_ledger_lines_tidy();
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'marg ledger lines tidy: %', SQLERRM; -- never stop a sync
    END;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS marg_ledger_lines_tidy_lines ON marg_ede_account_lines;
CREATE TRIGGER marg_ledger_lines_tidy_lines AFTER INSERT ON marg_ede_account_lines
    FOR EACH STATEMENT EXECUTE FUNCTION marg_ledger_lines_tidy_trg();

DROP TRIGGER IF EXISTS marg_ledger_lines_tidy_bills ON marg_ede_bills;
CREATE TRIGGER marg_ledger_lines_tidy_bills AFTER INSERT OR UPDATE ON marg_ede_bills
    FOR EACH STATEMENT EXECUTE FUNCTION marg_ledger_lines_tidy_trg();

SELECT marg_ledger_lines_tidy();

-- the ledger view: the stored lines that count, and the Day Book before them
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
WHERE NOT l.is_deleted
UNION ALL
SELECT d.party_code, d.voucher_date, d.voucher_kind, d.debit, d.credit, d.narration, d.voucher_id, d.entry_id, 'daybook'::text
FROM v_marg_daybook_ledger d
WHERE d.voucher_date < COALESCE((SELECT MIN(line_date) FROM marg_ede_account_lines), 'infinity'::date);
