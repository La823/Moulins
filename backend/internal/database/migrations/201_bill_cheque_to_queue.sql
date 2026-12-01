-- One-click cheques from the bill list now wait in the print queue (status
-- 'queued', already numbered) instead of being recorded as made. The one
-- made before that change, unprinted, goes into the queue with its number:
-- cheque HDFC 365, CAFOLI LIFECARE, payment 2718 (1 Dec 2026).
WITH moved AS (
    UPDATE supplier_payments
       SET status = 'queued', status_changed_at = NOW(), updated_at = NOW(),
           queue_order = (SELECT COALESCE(MAX(queue_order), 0) + 1 FROM supplier_payments WHERE status = 'queued')
     WHERE id = 2718 AND status = 'made' AND cheque_no = '365' AND bank = 'HDFC'
    RETURNING id
)
INSERT INTO supplier_payment_events (payment_id, kind, status, note)
SELECT id, 'status', 'queued', 'Moved to the print queue (not printed yet)' FROM moved;
