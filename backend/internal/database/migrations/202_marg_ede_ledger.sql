-- Marg's ledger, live: the Corporate EDE sync now asks for APIType 1, which
-- carries every ledger entry of the current financial year (Account) and
-- each party's current balance (PBal) besides the bills it always sent. The
-- cheque register compares supplier payments with it, and the manufacturers
-- list shows each one's balance (internal/margede/ledger.go).

-- One line of a Marg voucher: an account, the other side, and the amount
-- (+ debit, − credit). Marg's ID per line; a full pull replaces them all, a
-- quick pull replaces the vouchers it carries.
CREATE TABLE IF NOT EXISTS marg_ede_account_lines (
    id         BIGINT PRIMARY KEY,
    voucher    BIGINT NOT NULL,
    line_date  DATE NOT NULL,
    book       TEXT NOT NULL,          -- A purchase, P payment, R receipt, S sale, D debit note, E credit note, J journal, C contra
    code       TEXT NOT NULL,          -- the account (party code, trimmed)
    code1      TEXT,                   -- the other side of the line
    gcode      TEXT,                   -- the account's group
    amount     NUMERIC(14, 2) NOT NULL,
    remark     TEXT,                   -- Marg's narration, e.g. "Cheque No. : 1622 …"
    synced_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS marg_ede_account_lines_code_date ON marg_ede_account_lines (code, line_date);
CREATE INDEX IF NOT EXISTS marg_ede_account_lines_voucher ON marg_ede_account_lines (voucher);

-- Each party's balance in Marg right now (− credit: we owe them), and its
-- opening at the start of the financial year.
CREATE TABLE IF NOT EXISTS marg_ede_party_balances (
    party_code TEXT PRIMARY KEY,
    opening    NUMERIC(14, 2) NOT NULL DEFAULT 0,
    balance    NUMERIC(14, 2) NOT NULL DEFAULT 0,
    synced_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE marg_ede_sync_runs ADD COLUMN IF NOT EXISTS accounts_received INT;
ALTER TABLE marg_ede_sync_runs ADD COLUMN IF NOT EXISTS balances_received INT;

-- One ledger for every party: the live lines, and before they start (earlier
-- financial years) the Day Book uploads. Same columns as v_marg_daybook_ledger
-- uses for comparisons; no running balance (marg_ede_party_balances has the
-- live one).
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
SELECT d.party_code, d.voucher_date, d.voucher_kind, d.debit, d.credit, d.narration, d.voucher_id, d.entry_id, 'daybook'::text
FROM v_marg_daybook_ledger d
WHERE d.voucher_date < COALESCE((SELECT MIN(line_date) FROM marg_ede_account_lines), 'infinity'::date);
