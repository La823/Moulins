package cheques

// Month by month and supplier by supplier: what was billed, what was paid
// against it, what went out each month, and — supplier by supplier — whether
// our register agrees with the supplier's ledger in Marg.
//
// Marg's side comes from the Day Book upload (v_marg_daybook_ledger): every
// payment voucher to a supplier, whose narration carries the cheque number
// ("Cheque No. : 1622 … Ag. 26/27/00090"). It is only as fresh as the last
// upload, so comparisons stop at its last date (DaybookEnd). A supplier is
// the manufacturer its Marg party is linked to, or else the party itself —
// keyed "m:<manufacturer id>" or "p:<party code>".

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrBadFY: a financial year not written like "2026-27".
var ErrBadFY = errors.New("financial year like 2026-27")

// FYRange is the first and last day of an Indian financial year "2026-27".
func FYRange(fy string) (string, string, error) {
	var y, z int
	if _, err := fmt.Sscanf(fy, "%d-%d", &y, &z); err != nil || y < 2000 || y > 2100 || (y+1)%100 != z {
		return "", "", ErrBadFY
	}
	return fmt.Sprintf("%d-04-01", y), fmt.Sprintf("%d-03-31", y+1), nil
}

// CurrentFY is the financial year today falls in (India time).
func CurrentFY() string {
	t := time.Now().In(time.FixedZone("IST", 5*3600+1800))
	y := t.Year()
	if t.Month() < time.April {
		y--
	}
	return fmt.Sprintf("%d-%02d", y, (y+1)%100)
}

// DaybookEnd is the last date in the Day Book upload ("" when there is none).
func DaybookEnd(ctx context.Context, db *pgxpool.Pool) string {
	var d *string
	_ = db.QueryRow(ctx, `SELECT to_char(MAX(voucher_date), 'YYYY-MM-DD') FROM marg_daybook_vouchers`).Scan(&d)
	if d == nil {
		return ""
	}
	return *d
}

// the supplier key of a bill (i: v_purchase_invoices, joined with invSupplierSQL)
const billKeySQL = `COALESCE('m:' || m.id::text, 'p:' || i.party_code)`

// the supplier key of a payment p (its manufacturer, or the manufacturer of
// its Marg party, or the party)
const payKeySQL = `COALESCE('m:' || p.manufacturer_id::text,
	'm:' || (SELECT x.manufacturer_id::text FROM manufacturer_marg_parties x WHERE x.party_code = p.marg_party_code LIMIT 1),
	'p:' || NULLIF(p.marg_party_code, ''))`

// the supplier key of a Day Book line l
const ledgerKeySQL = `COALESCE('m:' || (SELECT x.manufacturer_id::text FROM manufacturer_marg_parties x WHERE x.party_code = l.party_code LIMIT 1),
	'p:' || l.party_code)`

// supplierLedgerSQL limits Day Book lines to supplier accounts: parties we buy from.
const supplierLedgerSQL = `l.party_code IN (SELECT DISTINCT party_code FROM v_purchase_invoices WHERE party_code IS NOT NULL)`

// ---- month by month ------------------------------------------------------------

// MonthRow is one month of a financial year.
type MonthRow struct {
	Month        string   `json:"month"` // YYYY-MM
	Bills        int      `json:"bills"`
	BillsTotal   float64  `json:"bills_total"`
	Notes        float64  `json:"notes"`         // debit notes dated that month
	Paid         float64  `json:"paid"`          // of those bills, what payments in the register cover
	Unpaid       float64  `json:"unpaid"`        // of those bills, what is still open
	Cheques      int      `json:"cheques"`       // cheques dated that month (made, not cancelled or still queued)
	ChequesTotal float64  `json:"cheques_total"` // their amount
	Transfers    float64  `json:"transfers"`     // NEFT, RTGS, UPI, cash… dated that month
	Cleared      float64  `json:"cleared"`       // of the outgoing, what has cleared (transfers count as cleared)
	MargPaid     *float64 `json:"marg_paid"`     // payments to suppliers in Marg's Day Book that month (nil after the last upload)
}

// Months is a financial year month by month.
func Months(ctx context.Context, db *pgxpool.Pool, fy string) ([]MonthRow, error) {
	from, to, err := FYRange(fy)
	if err != nil {
		return nil, err
	}
	end := DaybookEnd(ctx, db)
	rows, err := db.Query(ctx, `
		WITH months AS (SELECT generate_series($1::date, $2::date, interval '1 month')::date AS m),
		bills AS (
			SELECT date_trunc('month', i.bill_date)::date AS m,
				COUNT(*) FILTER (WHERE i.kind = 'invoice') AS n,
				COALESCE(SUM(i.total) FILTER (WHERE i.kind = 'invoice'), 0) AS total,
				COALESCE(SUM(ABS(i.total)) FILTER (WHERE i.kind = 'debit_note'), 0) AS notes,
				COALESCE(SUM(LEAST(i.total, i.used)) FILTER (WHERE i.kind = 'invoice'), 0) AS paid,
				COALESCE(SUM(GREATEST(i.total - i.used, 0)) FILTER (WHERE i.kind = 'invoice'), 0) AS unpaid
			FROM (SELECT i.*, `+usedSQL+` AS used FROM v_purchase_invoices i WHERE i.bill_date BETWEEN $1::date AND $2::date) i
			GROUP BY 1),
		outgoing AS (
			SELECT date_trunc('month', p.payment_date)::date AS m,
				COUNT(*) FILTER (WHERE p.method = 'cheque') AS cheques,
				COALESCE(SUM(p.amount) FILTER (WHERE p.method = 'cheque'), 0) AS cheques_total,
				COALESCE(SUM(p.amount) FILTER (WHERE p.method <> 'cheque'), 0) AS transfers,
				COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'cleared' OR p.method <> 'cheque'), 0) AS cleared
			FROM supplier_payments p
			WHERE p.status NOT IN ('cancelled', 'queued') AND p.payment_date BETWEEN $1::date AND $2::date
			GROUP BY 1),
		marg AS (
			SELECT date_trunc('month', l.voucher_date)::date AS m, COALESCE(SUM(l.debit), 0) AS paid
			FROM v_marg_daybook_ledger l
			WHERE l.voucher_kind = 'payment' AND l.voucher_date BETWEEN $1::date AND $2::date AND `+supplierLedgerSQL+`
			GROUP BY 1)
		SELECT to_char(months.m, 'YYYY-MM'), COALESCE(b.n, 0), COALESCE(b.total, 0)::float8, COALESCE(b.notes, 0)::float8,
			COALESCE(b.paid, 0)::float8, COALESCE(b.unpaid, 0)::float8,
			COALESCE(o.cheques, 0), COALESCE(o.cheques_total, 0)::float8, COALESCE(o.transfers, 0)::float8, COALESCE(o.cleared, 0)::float8,
			CASE WHEN $3 <> '' AND months.m <= date_trunc('month', $3::date) THEN COALESCE(mg.paid, 0)::float8 END
		FROM months
		LEFT JOIN bills b ON b.m = months.m
		LEFT JOIN outgoing o ON o.m = months.m
		LEFT JOIN marg mg ON mg.m = months.m
		ORDER BY months.m`, from, to, end)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MonthRow{}
	for rows.Next() {
		var r MonthRow
		if err := rows.Scan(&r.Month, &r.Bills, &r.BillsTotal, &r.Notes, &r.Paid, &r.Unpaid,
			&r.Cheques, &r.ChequesTotal, &r.Transfers, &r.Cleared, &r.MargPaid); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ---- supplier by supplier ----------------------------------------------------------

// SupplierAccount is one supplier's year: bills, payments, and how our
// payments compare with Marg's ledger up to the last Day Book date.
type SupplierAccount struct {
	Key         string   `json:"key"`
	Name        string   `json:"name"`
	Code        *string  `json:"code"` // MFR code, when a manufacturer
	PartyCodes  []string `json:"party_codes"`
	Bills       int      `json:"bills"`
	BillsTotal  float64  `json:"bills_total"`
	Notes       float64  `json:"notes"`
	Unpaid      float64  `json:"unpaid"`
	Payments    int      `json:"payments"`
	PaidTotal   float64  `json:"paid_total"`
	LastPayment *string  `json:"last_payment"`
	OursToEnd   float64  `json:"ours_to_end"`  // our payments up to the Day Book's last date
	MargToEnd   *float64 `json:"marg_to_end"`  // Marg's payments to them up to then (nil: no ledger lines)
	MargBills   *float64 `json:"marg_bills"`   // Marg's purchases from them up to then
	BillsToEnd  float64  `json:"bills_to_end"` // our bills from them up to then
}

type acctAgg struct {
	n       int
	a, b, c float64
	last    *string
}

// Accounts lists every supplier with a bill or a payment in the year.
func Accounts(ctx context.Context, db *pgxpool.Pool, fy string) ([]SupplierAccount, string, error) {
	from, to, err := FYRange(fy)
	if err != nil {
		return nil, "", err
	}
	end := DaybookEnd(ctx, db)
	cmpTo := to
	if end != "" && end < cmpTo {
		cmpTo = end
	}
	accts := map[string]*SupplierAccount{}
	get := func(k string) *SupplierAccount {
		if a, ok := accts[k]; ok {
			return a
		}
		a := &SupplierAccount{Key: k, PartyCodes: []string{}}
		accts[k] = a
		return a
	}

	// bills: the year's, and those up to the comparison date
	rows, err := db.Query(ctx, `
		SELECT `+billKeySQL+`, `+supplierNameSQL+`, m.code,
			COUNT(*) FILTER (WHERE i.kind = 'invoice'),
			COALESCE(SUM(i.total) FILTER (WHERE i.kind = 'invoice'), 0)::float8,
			COALESCE(SUM(ABS(i.total)) FILTER (WHERE i.kind = 'debit_note'), 0)::float8,
			COALESCE(SUM(GREATEST(i.total - `+usedSQL+`, 0)) FILTER (WHERE i.kind = 'invoice'), 0)::float8,
			COALESCE(SUM(i.total) FILTER (WHERE i.kind = 'invoice' AND i.bill_date <= $3::date), 0)::float8
		FROM v_purchase_invoices i `+invSupplierSQL+`
		WHERE i.bill_date BETWEEN $1::date AND $2::date
		GROUP BY 1, 2, 3`, from, to, cmpTo)
	if err != nil {
		return nil, "", err
	}
	for rows.Next() {
		var k, name string
		var code *string
		var n int
		var total, notes, unpaid, toEnd float64
		if err := rows.Scan(&k, &name, &code, &n, &total, &notes, &unpaid, &toEnd); err != nil {
			rows.Close()
			return nil, "", err
		}
		a := get(k)
		a.Name, a.Code = name, code
		a.Bills += n
		a.BillsTotal += total
		a.Notes += notes
		a.Unpaid += unpaid
		a.BillsToEnd += toEnd
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, "", err
	}

	// payments in the register
	rows, err = db.Query(ctx, `
		SELECT `+payKeySQL+` AS k, COUNT(*), COALESCE(SUM(p.amount), 0)::float8,
			COALESCE(SUM(p.amount) FILTER (WHERE p.payment_date <= $3::date), 0)::float8,
			to_char(MAX(p.payment_date), 'YYYY-MM-DD'), MAX(p.payee)
		FROM supplier_payments p
		WHERE p.status NOT IN ('cancelled', 'queued') AND p.payment_date BETWEEN $1::date AND $2::date
		GROUP BY 1 HAVING `+payKeySQL+` IS NOT NULL`, from, to, cmpTo)
	if err != nil {
		return nil, "", err
	}
	for rows.Next() {
		var k, payee string
		var n int
		var total, toEnd float64
		var last *string
		if err := rows.Scan(&k, &n, &total, &toEnd, &last, &payee); err != nil {
			rows.Close()
			return nil, "", err
		}
		a := get(k)
		if a.Name == "" {
			a.Name = payee
		}
		a.Payments, a.PaidTotal, a.OursToEnd, a.LastPayment = n, total, toEnd, last
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, "", err
	}

	// Marg's ledger up to the comparison date
	if end != "" && from <= end {
		rows, err = db.Query(ctx, `
			SELECT `+ledgerKeySQL+` AS k,
				COALESCE(SUM(l.debit) FILTER (WHERE l.voucher_kind = 'payment'), 0)::float8,
				COALESCE(SUM(l.credit) FILTER (WHERE l.voucher_kind = 'purchase'), 0)::float8
			FROM v_marg_daybook_ledger l
			WHERE l.voucher_date BETWEEN $1::date AND $2::date AND `+supplierLedgerSQL+`
			GROUP BY 1`, from, cmpTo)
		if err != nil {
			return nil, "", err
		}
		for rows.Next() {
			var k string
			var paid, bought float64
			if err := rows.Scan(&k, &paid, &bought); err != nil {
				rows.Close()
				return nil, "", err
			}
			if a, ok := accts[k]; ok { // only suppliers with a bill or payment this year
				p, b := paid, bought
				a.MargToEnd, a.MargBills = &p, &b
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, "", err
		}
	}

	if err := fillNames(ctx, db, accts); err != nil {
		return nil, "", err
	}
	out := make([]SupplierAccount, 0, len(accts))
	for _, a := range accts {
		out = append(out, *a)
	}
	sort.Slice(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out, end, nil
}

// fillNames gives each account its party codes, and a name and MFR code
// where only payments named it.
func fillNames(ctx context.Context, db *pgxpool.Pool, accts map[string]*SupplierAccount) error {
	rows, err := db.Query(ctx, `
		SELECT 'm:' || m.id::text, m.name, m.code, COALESCE(array_agg(x.party_code ORDER BY x.party_code) FILTER (WHERE x.party_code IS NOT NULL), '{}')
		FROM manufacturers m LEFT JOIN manufacturer_marg_parties x ON x.manufacturer_id = m.id
		GROUP BY m.id, m.name, m.code`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var k, name string
		var code *string
		var codes []string
		if err := rows.Scan(&k, &name, &code, &codes); err != nil {
			return err
		}
		if a, ok := accts[k]; ok {
			a.Name, a.Code, a.PartyCodes = name, code, codes
		}
	}
	for k, a := range accts {
		if strings.HasPrefix(k, "p:") && len(a.PartyCodes) == 0 {
			a.PartyCodes = []string{strings.TrimPrefix(k, "p:")}
		}
	}
	return rows.Err()
}

// ---- one supplier -------------------------------------------------------------------

// AccountBill is one of the supplier's bills (or debit notes) and the
// payments against it.
type AccountBill struct {
	InvoiceKey     string           `json:"invoice_key"`
	Kind           string           `json:"kind"`
	MargNo         *string          `json:"marg_no"`
	SupplierBillNo *string          `json:"supplier_bill_no"`
	BillDate       string           `json:"bill_date"`
	Total          float64          `json:"total"`
	Used           float64          `json:"used"`
	DueOn          *string          `json:"due_on"`
	Payments       []BillPaymentRef `json:"payments"`
}

// BillPaymentRef is a payment as it shows against a bill.
type BillPaymentRef struct {
	ID       int64   `json:"id"`
	Method   string  `json:"method"`
	ChequeNo *string `json:"cheque_no"`
	Bank     *string `json:"bank"`
	Status   string  `json:"status"`
	Amount   float64 `json:"amount"` // this payment's share of the bill
}

// AccountPayment is one of our payments to the supplier, and what Marg's
// ledger shows for it.
type AccountPayment struct {
	ID          int64    `json:"id"`
	Method      string   `json:"method"`
	ChequeNo    *string  `json:"cheque_no"`
	Bank        *string  `json:"bank"`
	PaymentDate *string  `json:"payment_date"`
	Amount      float64  `json:"amount"`
	Status      string   `json:"status"`
	Match       string   `json:"match"` // matched | amount_differs | not_in_marg | after_upload | no_number
	MargAmount  *float64 `json:"marg_amount,omitempty"`
	MargDate    *string  `json:"marg_date,omitempty"`
}

// MargPayment is a payment to the supplier in Marg's ledger that no register
// payment accounts for.
type MargPayment struct {
	Date      string  `json:"date"`
	ChequeNo  *string `json:"cheque_no"`
	Amount    float64 `json:"amount"`
	Narration string  `json:"narration"`
}

// AccountDetail is one supplier's year in full.
type AccountDetail struct {
	SupplierAccount
	DaybookEnd     string           `json:"daybook_end"`
	CompareTo      string           `json:"compare_to"`
	BillsList      []AccountBill    `json:"bills_list"`
	PaymentsList   []AccountPayment `json:"payments_list"`
	MargOnly       []MargPayment    `json:"marg_only"`
	MargNotesToEnd float64          `json:"marg_notes_to_end"`
	NotesToEnd     float64          `json:"notes_to_end"`
}

var margChequeNoRe = regexp.MustCompile(`(?i)cheque\s*no\.?\s*:?\s*([0-9]+)`)

func normNo(s string) string { return strings.TrimLeft(strings.TrimSpace(s), "0") }

// Account is one supplier's bills, payments and the cheque-by-cheque
// comparison with Marg's ledger, for a financial year.
func Account(ctx context.Context, db *pgxpool.Pool, key, fy string) (*AccountDetail, error) {
	list, end, err := Accounts(ctx, db, fy)
	if err != nil {
		return nil, err
	}
	var d *AccountDetail
	for _, a := range list {
		if a.Key == key {
			d = &AccountDetail{SupplierAccount: a}
			break
		}
	}
	if d == nil {
		return nil, ErrNotFound
	}
	from, to, _ := FYRange(fy)
	d.DaybookEnd, d.CompareTo = end, to
	if end != "" && end < to {
		d.CompareTo = end
	}

	// bills and the payments against each
	rows, err := db.Query(ctx, `
		SELECT i.invoice_key, i.kind, i.marg_no, i.supplier_bill_no, to_char(i.bill_date, 'YYYY-MM-DD'), i.total::float8,
			`+usedSQL+`::float8,
			CASE WHEN i.kind = 'invoice' THEN to_char(i.bill_date + `+creditDaysSQL+`, 'YYYY-MM-DD') END,
			COALESCE((SELECT json_agg(json_build_object('id', p.id, 'method', p.method, 'cheque_no', p.cheque_no, 'bank', p.bank,
				'status', p.status, 'amount', ABS(a.amount)) ORDER BY p.payment_date, p.id)
				FROM supplier_payment_invoices a JOIN supplier_payments p ON p.id = a.payment_id
				WHERE a.invoice_key = i.invoice_key AND p.status <> 'cancelled'), '[]'::json)
		FROM v_purchase_invoices i `+invSupplierSQL+`
		WHERE `+billKeySQL+` = $1 AND i.bill_date BETWEEN $2::date AND $3::date
		ORDER BY i.bill_date DESC, i.invoice_key`, key, from, to)
	if err != nil {
		return nil, err
	}
	d.BillsList = []AccountBill{}
	for rows.Next() {
		var b AccountBill
		if err := rows.Scan(&b.InvoiceKey, &b.Kind, &b.MargNo, &b.SupplierBillNo, &b.BillDate, &b.Total, &b.Used, &b.DueOn, &b.Payments); err != nil {
			rows.Close()
			return nil, err
		}
		d.BillsList = append(d.BillsList, b)
		if b.Kind == "debit_note" && b.BillDate <= d.CompareTo {
			d.NotesToEnd += b.Total
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Marg's payments to them, up to the comparison date
	type margLine struct {
		MargPayment
		used bool
	}
	var marg []*margLine
	if end != "" && from <= end {
		rows, err = db.Query(ctx, `
			SELECT to_char(l.voucher_date, 'YYYY-MM-DD'), l.voucher_kind, l.debit::float8, l.credit::float8, COALESCE(l.narration, '')
			FROM v_marg_daybook_ledger l
			WHERE l.party_code = ANY($1) AND l.voucher_date BETWEEN $2::date AND $3::date
			  AND l.voucher_kind IN ('payment', 'debit_note')
			ORDER BY l.voucher_date, l.entry_id`, d.PartyCodes, from, d.CompareTo)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var date, kind, narr string
			var debit, credit float64
			if err := rows.Scan(&date, &kind, &debit, &credit, &narr); err != nil {
				rows.Close()
				return nil, err
			}
			if kind == "debit_note" {
				d.MargNotesToEnd += debit
				continue
			}
			if debit <= 0 {
				continue
			}
			ml := &margLine{MargPayment: MargPayment{Date: date, Amount: debit, Narration: strings.Join(strings.Fields(narr), " ")}}
			if m := margChequeNoRe.FindStringSubmatch(narr); m != nil {
				no := m[1]
				ml.ChequeNo = &no
			}
			marg = append(marg, ml)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return nil, err
		}
	}

	// our payments, each matched to Marg's line: by cheque number, else (a
	// transfer, or a cheque with no number) by amount within a week
	rows, err = db.Query(ctx, `
		SELECT p.id, p.method, p.cheque_no, p.bank, to_char(p.payment_date, 'YYYY-MM-DD'), p.amount::float8, p.status
		FROM supplier_payments p
		WHERE `+payKeySQL+` = $1 AND p.status NOT IN ('cancelled', 'queued') AND p.payment_date BETWEEN $2::date AND $3::date
		ORDER BY p.payment_date DESC, p.id DESC`, key, from, to)
	if err != nil {
		return nil, err
	}
	d.PaymentsList = []AccountPayment{}
	for rows.Next() {
		var p AccountPayment
		if err := rows.Scan(&p.ID, &p.Method, &p.ChequeNo, &p.Bank, &p.PaymentDate, &p.Amount, &p.Status); err != nil {
			rows.Close()
			return nil, err
		}
		d.PaymentsList = append(d.PaymentsList, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	near := func(a, b string) bool {
		x, e1 := time.Parse("2006-01-02", a)
		y, e2 := time.Parse("2006-01-02", b)
		return e1 == nil && e2 == nil && x.Sub(y).Abs() <= 7*24*time.Hour
	}
	for i := range d.PaymentsList {
		p := &d.PaymentsList[i]
		if p.PaymentDate != nil && *p.PaymentDate > d.CompareTo {
			p.Match = "after_upload"
			continue
		}
		var hit *margLine
		if p.ChequeNo != nil && normNo(*p.ChequeNo) != "" {
			for _, ml := range marg {
				if !ml.used && ml.ChequeNo != nil && normNo(*ml.ChequeNo) == normNo(*p.ChequeNo) {
					hit = ml
					break
				}
			}
		}
		if hit == nil && p.PaymentDate != nil {
			for _, ml := range marg {
				if !ml.used && (ml.ChequeNo == nil || p.ChequeNo == nil) && absf(ml.Amount-p.Amount) < 1 && near(ml.Date, *p.PaymentDate) {
					hit = ml
					break
				}
			}
		}
		if hit == nil {
			p.Match = "not_in_marg"
			continue
		}
		hit.used = true
		amt, date := hit.Amount, hit.Date
		p.MargAmount, p.MargDate = &amt, &date
		if absf(hit.Amount-p.Amount) < 1 {
			p.Match = "matched"
		} else {
			p.Match = "amount_differs"
		}
	}
	d.MargOnly = []MargPayment{}
	for _, ml := range marg {
		if !ml.used {
			d.MargOnly = append(d.MargOnly, ml.MargPayment)
		}
	}
	return d, nil
}

func absf(x float64) float64 {
	if x < 0 {
		return -x
	}
	return x
}
