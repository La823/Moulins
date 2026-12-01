-- One-click cheques from the Cheque Register's bill list are numbered from a
-- running counter: the bank they are drawn on and the next cheque number
-- (goes up by one per cheque; editable on the page). Starting point: HDFC,
-- after cheque 363, the latest HDFC cheque in the register on 1 Dec 2026.
INSERT INTO supplier_payment_settings (key, value) VALUES
    ('bill_cheque_bank', 'HDFC'),
    ('bill_cheque_next', '364')
ON CONFLICT (key) DO NOTHING;
