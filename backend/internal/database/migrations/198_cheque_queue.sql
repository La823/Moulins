-- The cheque queue, kept on the server (it was in one browser's
-- localStorage): a cheque made from the register's payment schedule, or
-- added to the queue from the cheque writer, is a supplier_payments row with
-- status 'queued' — in the Cheque Register straight away, with the invoices it
-- pays linked (so no one else can put them on another cheque) — and no cheque
-- number yet. Printing the queue gives each its number and marks it 'made'.
--
-- ac_payee / memo: what the cheque writer prints on it. queue_order: the
-- order the queue prints in (lowest first, then oldest).
ALTER TABLE supplier_payments DROP CONSTRAINT IF EXISTS supplier_payments_status_check;
ALTER TABLE supplier_payments ADD CONSTRAINT supplier_payments_status_check
    CHECK (status IN ('queued', 'made', 'in_office', 'handed_over', 'cleared', 'cancelled'));

ALTER TABLE supplier_payments
    ADD COLUMN IF NOT EXISTS ac_payee    BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS memo        TEXT,
    ADD COLUMN IF NOT EXISTS queue_order INTEGER;
