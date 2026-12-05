-- The cheque register's activity log: every action, who did it and when.
-- Payment events (cheque made, status changes, edits, remarks) are copied in
-- by a trigger, so every path that writes one is covered; debit notes,
-- credit periods, Marg links, settings and queue removals are logged by the
-- handlers. The Excel import's payments are left out (5 Dec 2026).

CREATE TABLE IF NOT EXISTS cheque_activity (
    id            BIGSERIAL PRIMARY KEY,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor_id      UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_name    TEXT,                -- when there is no user (automatic jobs)
    action        TEXT NOT NULL,       -- payment_created, payment_status, note_made, credit_days, …
    supplier_key  TEXT,                -- m:<manufacturer id> or p:<party code>
    supplier_name TEXT,
    payment_id    BIGINT,              -- no foreign key: the log outlives a removed cheque
    cheque_no     TEXT,
    bank          TEXT,
    amount        NUMERIC(14, 2),
    note_ref      TEXT,                -- a debit note: app:<id> or Marg's invoice key
    summary       TEXT NOT NULL,
    details       JSONB
);
CREATE INDEX IF NOT EXISTS cheque_activity_at_idx ON cheque_activity (created_at DESC);
CREATE INDEX IF NOT EXISTS cheque_activity_actor_idx ON cheque_activity (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cheque_activity_supplier_idx ON cheque_activity (supplier_key, created_at DESC);
CREATE INDEX IF NOT EXISTS cheque_activity_payment_idx ON cheque_activity (payment_id);

-- one payment event → one activity row; never blocks the event itself
CREATE OR REPLACE FUNCTION cheque_activity_from_event() RETURNS trigger AS $$
DECLARE
    p   RECORD;
    k   TEXT;
    s   TEXT;
BEGIN
    BEGIN
        SELECT sp.id, sp.method, sp.bank, sp.cheque_no, sp.amount, sp.payee, sp.source, sp.manufacturer_id, sp.marg_party_code, m.name AS mname
          INTO p
          FROM supplier_payments sp LEFT JOIN manufacturers m ON m.id = sp.manufacturer_id
         WHERE sp.id = NEW.payment_id;
        IF NOT FOUND OR p.source = 'import' THEN
            RETURN NEW;
        END IF;
        k := COALESCE('m:' || p.manufacturer_id::text,
                      'm:' || (SELECT x.manufacturer_id::text FROM manufacturer_marg_parties x WHERE x.party_code = p.marg_party_code LIMIT 1),
                      'p:' || NULLIF(p.marg_party_code, ''));
        s := CASE NEW.kind
            WHEN 'created' THEN (CASE WHEN p.method = 'cheque' THEN 'Cheque made' ELSE 'Payment recorded (' || upper(p.method) || ')' END)
                                || COALESCE(' · ' || replace(NEW.status, '_', ' '), '')
            WHEN 'status'  THEN 'Status → ' || replace(COALESCE(NEW.status, '?'), '_', ' ') || COALESCE(' · ' || NULLIF(NEW.note, ''), '')
            WHEN 'remark'  THEN 'Remark: ' || COALESCE(NEW.note, '')
            ELSE COALESCE(NULLIF(NEW.note, ''), 'Edited')
        END;
        INSERT INTO cheque_activity (created_at, actor_id, actor_name, action, supplier_key, supplier_name, payment_id, cheque_no, bank, amount, summary, details)
        VALUES (NEW.created_at, NEW.actor_id, NEW.actor_name, 'payment_' || NEW.kind, k, COALESCE(NULLIF(p.payee, ''), p.mname),
                NEW.payment_id, NULLIF(btrim(p.cheque_no), ''), p.bank, p.amount, s,
                jsonb_build_object('event_id', NEW.id, 'status', NEW.status));
    EXCEPTION WHEN OTHERS THEN
        NULL; -- the log must never stop a cheque being saved
    END;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS cheque_activity_event_trg ON supplier_payment_events;
CREATE TRIGGER cheque_activity_event_trg AFTER INSERT ON supplier_payment_events
    FOR EACH ROW EXECUTE FUNCTION cheque_activity_from_event();

-- the history so far (once: only while the log is empty)
INSERT INTO cheque_activity (created_at, actor_id, actor_name, action, supplier_key, supplier_name, payment_id, cheque_no, bank, amount, summary, details)
SELECT e.created_at, e.actor_id, e.actor_name, 'payment_' || e.kind,
       COALESCE('m:' || p.manufacturer_id::text,
                'm:' || (SELECT x.manufacturer_id::text FROM manufacturer_marg_parties x WHERE x.party_code = p.marg_party_code LIMIT 1),
                'p:' || NULLIF(p.marg_party_code, '')),
       COALESCE(NULLIF(p.payee, ''), m.name), p.id, NULLIF(btrim(p.cheque_no), ''), p.bank, p.amount,
       CASE e.kind
           WHEN 'created' THEN (CASE WHEN p.method = 'cheque' THEN 'Cheque made' ELSE 'Payment recorded (' || upper(p.method) || ')' END)
                               || COALESCE(' · ' || replace(e.status, '_', ' '), '')
           WHEN 'status'  THEN 'Status → ' || replace(COALESCE(e.status, '?'), '_', ' ') || COALESCE(' · ' || NULLIF(e.note, ''), '')
           WHEN 'remark'  THEN 'Remark: ' || COALESCE(e.note, '')
           ELSE COALESCE(NULLIF(e.note, ''), 'Edited')
       END,
       jsonb_build_object('event_id', e.id, 'status', e.status)
FROM supplier_payment_events e
JOIN supplier_payments p ON p.id = e.payment_id
LEFT JOIN manufacturers m ON m.id = p.manufacturer_id
WHERE p.source <> 'import' AND NOT EXISTS (SELECT 1 FROM cheque_activity);

INSERT INTO cheque_activity (created_at, actor_id, action, supplier_key, supplier_name, amount, note_ref, summary)
SELECT n.created_at, n.created_by, 'note_made',
       COALESCE('m:' || mp.manufacturer_id::text, 'p:' || n.party_code), COALESCE(m.name, n.party_code),
       n.amount, 'app:' || n.id, 'Debit note made · ' || n.reason
FROM app_debit_notes n
LEFT JOIN manufacturer_marg_parties mp ON mp.party_code = n.party_code
LEFT JOIN manufacturers m ON m.id = mp.manufacturer_id
WHERE NOT EXISTS (SELECT 1 FROM cheque_activity WHERE action = 'note_made');
