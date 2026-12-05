package cheques

// The Cheques page's summary cards in one query: what is owed and when it
// falls due, the print queue, post-dated cheques. Leaves out the bills'
// supplier bill numbers (a costly lookup in v_purchase_invoices), so the
// cards load in one quick round trip instead of waiting on the full lists.

import (
	"context"
	"time"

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
	Balance    float64   `json:"balance"`   // to pay: Marg's balances less what Marg doesn't have yet
	Suppliers  int       `json:"suppliers"` // with something unpaid
	Overdue    DueBucket `json:"overdue"`
	Due7       DueBucket `json:"due_7"`  // due today to 6 days on
	Due30      DueBucket `json:"due_30"` // due today to 29 days on
	QueueCount int       `json:"queue_count"`
	QueueTotal float64   `json:"queue_total"`
	PostDated  int       `json:"post_dated"`  // cheques dated after today, not yet cleared or cancelled
	HandedOver int       `json:"handed_over"` // handed over, not cleared
}

// GetSummary: what is owed by Marg (GetMargOwe — every supplier Marg has a
// balance for) and when it falls due (each bill's date + credit days; what
// is owed from before the bills we have counts as overdue), the print queue,
// post-dated cheques. from/older are kept for the old callers: Marg's
// balance doesn't depend on them.
func GetSummary(ctx context.Context, db *pgxpool.Pool, from string, older bool) (Summary, error) {
	var s Summary
	mo, err := AllOwe(ctx, db)
	if err != nil {
		return s, err
	}
	keys := []string{}
	for k, b := range mo.Bills {
		if b.ToPay > 0.5 {
			keys = append(keys, k)
		}
	}
	due := map[string]string{}
	sup := map[string]string{}
	rows, err := db.Query(ctx, `
		SELECT invoice_key, k, to_char(d + COALESCE(cd, (SELECT NULLIF(value, '')::int FROM supplier_payment_settings WHERE key = '`+DefaultCreditDaysKey+`'), 75), 'YYYY-MM-DD')
		FROM (
			SELECT 'ede:' || b.voucher::text AS invoice_key, COALESCE('m:' || x.manufacturer_id::text, 'p:' || b.party_code) AS k, b.bill_date AS d, m.credit_days AS cd
			FROM marg_ede_bills b LEFT JOIN manufacturer_marg_parties x ON x.party_code = b.party_code LEFT JOIN manufacturers m ON m.id = x.manufacturer_id
			WHERE 'ede:' || b.voucher::text = ANY($1)
			UNION ALL
			SELECT 'daybook:' || v.id::text, COALESCE('m:' || x.manufacturer_id::text, 'p:' || v.party_code), COALESCE(v.ref_date, v.voucher_date), m.credit_days
			FROM marg_daybook_vouchers v LEFT JOIN manufacturer_marg_parties x ON x.party_code = v.party_code LEFT JOIN manufacturers m ON m.id = x.manufacturer_id
			WHERE 'daybook:' || v.id::text = ANY($1)) y`, keys)
	if err != nil {
		return s, err
	}
	for rows.Next() {
		var inv, k, d string
		if err := rows.Scan(&inv, &k, &d); err != nil {
			rows.Close()
			return s, err
		}
		due[inv], sup[inv] = d, k
	}
	rows.Close()
	today := todayIST()
	in := func(days int) string {
		t, _ := time.Parse("2006-01-02", today)
		return t.AddDate(0, 0, days).Format("2006-01-02")
	}
	d7, d30 := in(7), in(30)
	owing := map[string]bool{}
	sets := map[*DueBucket]map[string]bool{&s.Overdue: {}, &s.Due7: {}, &s.Due30: {}}
	add := func(b *DueBucket, amt float64, k string) {
		b.Amount += amt
		b.Bills++
		sets[b][k] = true
	}
	for k, b := range mo.Bills {
		if b.ToPay <= 0.5 {
			continue
		}
		key, d := sup[k], due[k]
		owing[key] = true
		switch {
		case d < today:
			add(&s.Overdue, b.ToPay, key)
		default:
			if d < d7 {
				add(&s.Due7, b.ToPay, key)
			}
			if d < d30 {
				add(&s.Due30, b.ToPay, key)
			}
		}
	}
	for k, x := range mo.Suppliers {
		if !mo.Known(k) {
			continue
		}
		s.Balance += x.ToPay
		if x.OlderOwed > 0.5 {
			owing[k] = true
			s.Overdue.Amount += x.OlderOwed
			sets[&s.Overdue][k] = true
		}
	}
	s.Suppliers = len(owing)
	for b, set := range sets {
		b.Suppliers = len(set)
		b.Amount = round2(b.Amount)
	}
	s.Balance = round2(s.Balance)
	err = db.QueryRow(ctx, `
		SELECT (SELECT COUNT(*) FROM supplier_payments WHERE status = 'queued'),
			(SELECT COALESCE(SUM(amount), 0)::float8 FROM supplier_payments WHERE status = 'queued'),
			(SELECT COUNT(*) FROM supplier_payments p WHERE p.source <> 'import' AND `+postDatedSQL+`),
			(SELECT COUNT(*) FROM supplier_payments WHERE status = 'handed_over' AND source <> 'import')`).
		Scan(&s.QueueCount, &s.QueueTotal, &s.PostDated, &s.HandedOver)
	return s, err
}
