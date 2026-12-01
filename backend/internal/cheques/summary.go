package cheques

// The Cheques page's summary cards in one query: what is owed and when it
// falls due, the print queue, post-dated cheques. Leaves out the bills'
// supplier bill numbers (a costly lookup in v_purchase_invoices), so the
// cards load in one quick round trip instead of waiting on the full lists.

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

// DueBucket is the open bills falling in a window: their unpaid amount, how
// many bills and how many suppliers.
type DueBucket struct {
	Amount    float64 `json:"amount"`
	Bills     int     `json:"bills"`
	Suppliers int     `json:"suppliers"`
}

type Summary struct {
	Balance    float64   `json:"balance"`   // unpaid bills less unused debit notes
	Suppliers  int       `json:"suppliers"` // with something unpaid
	Overdue    DueBucket `json:"overdue"`
	Due7       DueBucket `json:"due_7"`  // due today to 6 days on
	Due30      DueBucket `json:"due_30"` // due today to 29 days on
	QueueCount int       `json:"queue_count"`
	QueueTotal float64   `json:"queue_total"`
	PostDated  int       `json:"post_dated"`  // cheques dated after today, not yet cleared or cancelled
	HandedOver int       `json:"handed_over"` // handed over, not cleared
}

// GetSummary counts bills from `from` (all of them with older), as To pay does.
func GetSummary(ctx context.Context, db *pgxpool.Pool, from string, older bool) (Summary, error) {
	var s Summary
	err := db.QueryRow(ctx, `
		WITH open AS (
			SELECT i.kind, COALESCE(m.id::text, i.party_code) AS supplier,
				GREATEST(ABS(i.total) - `+usedSQL+`, 0) AS left_amt,
				CASE WHEN i.kind = 'invoice' THEN i.bill_date + `+creditDaysSQL+` END AS due_on
			FROM v_purchase_invoices i `+invSupplierSQL+`
			WHERE ($2 OR i.bill_date >= $1::date)),
		o AS (SELECT * FROM open WHERE left_amt > 0.5),
		t AS (SELECT (NOW() AT TIME ZONE 'Asia/Kolkata')::date AS d)
		SELECT
			COALESCE(SUM(CASE WHEN o.kind = 'invoice' THEN o.left_amt ELSE -o.left_amt END), 0)::float8,
			COUNT(DISTINCT o.supplier) FILTER (WHERE o.kind = 'invoice'),
			COALESCE(SUM(o.left_amt) FILTER (WHERE o.due_on < t.d), 0)::float8,
			COUNT(*) FILTER (WHERE o.due_on < t.d),
			COUNT(DISTINCT o.supplier) FILTER (WHERE o.due_on < t.d),
			COALESCE(SUM(o.left_amt) FILTER (WHERE o.due_on >= t.d AND o.due_on < t.d + 7), 0)::float8,
			COUNT(*) FILTER (WHERE o.due_on >= t.d AND o.due_on < t.d + 7),
			COUNT(DISTINCT o.supplier) FILTER (WHERE o.due_on >= t.d AND o.due_on < t.d + 7),
			COALESCE(SUM(o.left_amt) FILTER (WHERE o.due_on >= t.d AND o.due_on < t.d + 30), 0)::float8,
			COUNT(*) FILTER (WHERE o.due_on >= t.d AND o.due_on < t.d + 30),
			COUNT(DISTINCT o.supplier) FILTER (WHERE o.due_on >= t.d AND o.due_on < t.d + 30),
			(SELECT COUNT(*) FROM supplier_payments WHERE status = 'queued'),
			(SELECT COALESCE(SUM(amount), 0)::float8 FROM supplier_payments WHERE status = 'queued'),
			(SELECT COUNT(*) FROM supplier_payments p WHERE `+postDatedSQL+`),
			(SELECT COUNT(*) FROM supplier_payments WHERE status = 'handed_over')
		FROM t LEFT JOIN o ON TRUE
		GROUP BY t.d`, from, older).Scan(
		&s.Balance, &s.Suppliers,
		&s.Overdue.Amount, &s.Overdue.Bills, &s.Overdue.Suppliers,
		&s.Due7.Amount, &s.Due7.Bills, &s.Due7.Suppliers,
		&s.Due30.Amount, &s.Due30.Bills, &s.Due30.Suppliers,
		&s.QueueCount, &s.QueueTotal, &s.PostDated, &s.HandedOver)
	return s, err
}
