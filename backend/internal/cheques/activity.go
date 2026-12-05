package cheques

// The cheque register's activity log (table cheque_activity, migration 206):
// every action, who did it and when. Payment events reach it by a trigger;
// everything else (debit notes, credit periods, Marg links, settings, queue
// removals, letters) is logged here by the handlers. Logging never fails the
// action it records: errors are only printed.

import (
	"context"
	"log"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Activity is one line of the log.
type Activity struct {
	ID           int64     `json:"id"`
	At           time.Time `json:"at"`
	ActorID      *string   `json:"actor_id"`
	Actor        string    `json:"actor"` // the person's name, or what did it
	Action       string    `json:"action"`
	SupplierKey  *string   `json:"supplier_key"`
	SupplierName *string   `json:"supplier_name"`
	PaymentID    *int64    `json:"payment_id"`
	ChequeNo     *string   `json:"cheque_no"`
	Bank         *string   `json:"bank"`
	Amount       *float64  `json:"amount"`
	NoteRef      *string   `json:"note_ref"`
	Summary      string    `json:"summary"`
}

// LogEntry is what a handler records.
type LogEntry struct {
	Actor       *uuid.UUID
	Action      string
	SupplierKey string // "" when not about one supplier
	PaymentID   *int64
	Amount      *float64
	NoteRef     string
	Summary     string
}

// LogActivity records one entry. The supplier's name, and a cheque's number
// and bank, are filled in from the key and the payment.
func LogActivity(ctx context.Context, db *pgxpool.Pool, e LogEntry) {
	_, err := db.Exec(context.WithoutCancel(ctx), `
		INSERT INTO cheque_activity (actor_id, action, supplier_key, supplier_name, payment_id, cheque_no, bank, amount, note_ref, summary)
		SELECT $1, $2, NULLIF($3, ''),
		       CASE WHEN $3 LIKE 'm:%' THEN (SELECT name FROM manufacturers WHERE id::text = substr($3, 3))
		            WHEN $3 LIKE 'p:%' THEN COALESCE((SELECT trim(COALESCE(NULLIF(short_name, ''), name)) FROM marg_ede_ledger WHERE party_code = substr($3, 3) LIMIT 1), substr($3, 3)) END,
		       $4, (SELECT NULLIF(btrim(cheque_no), '') FROM supplier_payments WHERE id = $4), (SELECT bank FROM supplier_payments WHERE id = $4),
		       $5, NULLIF($6, ''), $7`,
		e.Actor, e.Action, e.SupplierKey, e.PaymentID, e.Amount, e.NoteRef, e.Summary)
	if err != nil {
		log.Printf("cheque activity %s: %v", e.Action, err)
	}
}

// PartyKey is the supplier key of a Marg party: its manufacturer's, or the party's own.
func PartyKey(ctx context.Context, db *pgxpool.Pool, party string) string {
	var k string
	if err := db.QueryRow(ctx, `SELECT COALESCE('m:' || (SELECT manufacturer_id::text FROM manufacturer_marg_parties WHERE party_code = $1 LIMIT 1), 'p:' || $1)`, party).Scan(&k); err != nil {
		return "p:" + party
	}
	return k
}

// ActivityFilter narrows the log; empty fields don't.
type ActivityFilter struct {
	Actor    string // a user id
	Action   string // an action, or a prefix ending in "_" (payment_, note_)
	Supplier string // a supplier key
	From, To string // YYYY-MM-DD (India time)
	Search   string
	Limit    int
	Offset   int
}

// ActivityPerson is someone who appears in the log, for the filter.
type ActivityPerson struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	N    int    `json:"n"`
}

// ListActivity returns a page of the log, newest first, with the total
// matching and the people in the whole log.
func ListActivity(ctx context.Context, db *pgxpool.Pool, f ActivityFilter) ([]Activity, int, []ActivityPerson, error) {
	where, args := []string{"true"}, []any{}
	add := func(cond string, v any) {
		args = append(args, v)
		where = append(where, strings.ReplaceAll(cond, "$?", "$"+strconv.Itoa(len(args))))
	}
	if f.Actor != "" {
		add("a.actor_id::text = $?", f.Actor)
	}
	if f.Action != "" {
		if strings.HasSuffix(f.Action, "_") {
			add("a.action LIKE $? || '%'", f.Action)
		} else {
			add("a.action = $?", f.Action)
		}
	}
	if f.Supplier != "" {
		add("a.supplier_key = $?", f.Supplier)
	}
	if isDate(f.From) {
		add("(a.created_at AT TIME ZONE 'Asia/Kolkata')::date >= $?::date", f.From)
	}
	if isDate(f.To) {
		add("(a.created_at AT TIME ZONE 'Asia/Kolkata')::date <= $?::date", f.To)
	}
	if s := strings.TrimSpace(f.Search); s != "" {
		add("(a.summary ILIKE '%' || $? || '%' OR a.supplier_name ILIKE '%' || $? || '%' OR a.cheque_no ILIKE $? || '%')", s)
	}
	cond := strings.Join(where, " AND ")
	var total int
	if err := db.QueryRow(ctx, `SELECT COUNT(*) FROM cheque_activity a WHERE `+cond, args...).Scan(&total); err != nil {
		return nil, 0, nil, err
	}
	if f.Limit <= 0 || f.Limit > 500 {
		f.Limit = 100
	}
	rows, err := db.Query(ctx, `
		SELECT a.id, a.created_at, a.actor_id::text, COALESCE(NULLIF(u.username, ''), a.actor_name, 'System'), a.action,
		       a.supplier_key, a.supplier_name, a.payment_id, a.cheque_no, a.bank, a.amount::float8, a.note_ref, a.summary
		FROM cheque_activity a LEFT JOIN users u ON u.id = a.actor_id
		WHERE `+cond+`
		ORDER BY a.created_at DESC, a.id DESC
		LIMIT `+strconv.Itoa(f.Limit)+` OFFSET `+strconv.Itoa(max(0, f.Offset)), args...)
	if err != nil {
		return nil, 0, nil, err
	}
	defer rows.Close()
	out := []Activity{}
	for rows.Next() {
		var a Activity
		if err := rows.Scan(&a.ID, &a.At, &a.ActorID, &a.Actor, &a.Action, &a.SupplierKey, &a.SupplierName, &a.PaymentID,
			&a.ChequeNo, &a.Bank, &a.Amount, &a.NoteRef, &a.Summary); err != nil {
			return nil, 0, nil, err
		}
		out = append(out, a)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, nil, err
	}
	people := []ActivityPerson{}
	prow, err := db.Query(ctx, `
		SELECT a.actor_id::text, COALESCE(NULLIF(u.username, ''), 'Someone'), COUNT(*)
		FROM cheque_activity a LEFT JOIN users u ON u.id = a.actor_id
		WHERE a.actor_id IS NOT NULL GROUP BY 1, 2 ORDER BY 3 DESC`)
	if err == nil {
		defer prow.Close()
		for prow.Next() {
			var p ActivityPerson
			if prow.Scan(&p.ID, &p.Name, &p.N) == nil {
				people = append(people, p)
			}
		}
	}
	return out, total, people, nil
}

// BillSupplierKey is the supplier key of a bill (or debit note) by its invoice key.
func BillSupplierKey(ctx context.Context, db *pgxpool.Pool, invoiceKey string) string {
	var k string
	_ = db.QueryRow(ctx, `SELECT `+billKeySQL+` FROM v_purchase_invoices i `+invSupplierSQL+` WHERE i.invoice_key = $1`, invoiceKey).Scan(&k)
	return k
}

// BillLabel is how a bill is named on screen: the supplier's bill no., else Marg's.
func BillLabel(ctx context.Context, db *pgxpool.Pool, invoiceKey string) string {
	var l string
	if err := db.QueryRow(ctx, `SELECT COALESCE(NULLIF(i.supplier_bill_no, ''), i.marg_no, i.invoice_key) FROM v_purchase_invoices i WHERE i.invoice_key = $1`, invoiceKey).Scan(&l); err != nil {
		return invoiceKey
	}
	return l
}
