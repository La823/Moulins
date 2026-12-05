package cheques

// Month by month and supplier by supplier: what was billed, what was paid
// against it, what went out each month, and — supplier by supplier — whether
// our register agrees with the supplier's ledger in Marg.
//
// Marg's side is its ledger (v_marg_party_ledger): live from the Corporate EDE
// sync for the current financial year (internal/margede/ledger.go), the Day
// Book uploads before that. Each payment voucher to a supplier carries the
// cheque number in its narration ("Cheque No. : 1622 … Ag. 26/27/00090").
// While the live ledger is fresh, comparisons run to today and use Marg's
// live balances; else they stop at the ledger's last date (LedgerEnd). A supplier is
// the manufacturer its Marg party is linked to, or else the party itself —
// keyed "m:<manufacturer id>" or "p:<party code>".

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"sync"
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

// LedgerState is how far Marg's ledger reaches: today while the live sync is
// fresh (Live), else the last date it has ("" when there is none).
type LedgerState struct {
	End      string     `json:"end"`
	Live     bool       `json:"live"`
	SyncedAt *time.Time `json:"synced_at"`
}

// liveFresh: a live ledger synced this long ago still counts as today's.
const liveFresh = 3 * time.Hour

func GetLedgerState(ctx context.Context, db *pgxpool.Pool) LedgerState {
	var s LedgerState
	var liveEnd, bookEnd *string
	_ = db.QueryRow(ctx, `
		SELECT (SELECT MAX(synced_at) FROM marg_ede_party_balances),
		       (SELECT to_char(MAX(line_date), 'YYYY-MM-DD') FROM marg_ede_account_lines),
		       (SELECT to_char(MAX(voucher_date), 'YYYY-MM-DD') FROM marg_daybook_vouchers)`).Scan(&s.SyncedAt, &liveEnd, &bookEnd)
	if liveEnd != nil && s.SyncedAt != nil && time.Since(*s.SyncedAt) < liveFresh {
		s.Live = true
		s.End = time.Now().In(time.FixedZone("IST", 5*3600+1800)).Format("2006-01-02")
		return s
	}
	for _, e := range []*string{liveEnd, bookEnd} {
		if e != nil && *e > s.End {
			s.End = *e
		}
	}
	return s
}

// LedgerEnd is the date comparisons with Marg's ledger run to ("" when there is none).
func LedgerEnd(ctx context.Context, db *pgxpool.Pool) string { return GetLedgerState(ctx, db).End }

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
	end := LedgerEnd(ctx, db)
	rows, err := db.Query(ctx, `
		WITH months AS (SELECT generate_series($1::date, $2::date, interval '1 month')::date AS m),
		bills AS (
			SELECT date_trunc('month', i.bill_date)::date AS m,
				COUNT(*) FILTER (WHERE i.kind = 'invoice') AS n,
				COALESCE(SUM(i.total) FILTER (WHERE i.kind = 'invoice'), 0) AS total,
				COALESCE(SUM(ABS(i.total)) FILTER (WHERE i.kind = 'debit_note'), 0) AS notes,
				COALESCE(SUM(LEAST(i.total, i.used)) FILTER (WHERE i.kind = 'invoice'), 0) AS paid,
				COALESCE(SUM(GREATEST(i.total - i.used, 0)) FILTER (WHERE i.kind = 'invoice'), 0) AS unpaid
			FROM (SELECT i.*, `+usedSQL+` AS used FROM v_purchase_invoices i WHERE i.bill_date BETWEEN $1::date AND $2::date AND i.source <> 'app') i
			GROUP BY 1),
		outgoing AS (
			SELECT date_trunc('month', p.payment_date)::date AS m,
				COUNT(*) FILTER (WHERE p.method = 'cheque') AS cheques,
				COALESCE(SUM(p.amount) FILTER (WHERE p.method = 'cheque'), 0) AS cheques_total,
				COALESCE(SUM(p.amount) FILTER (WHERE p.method <> 'cheque'), 0) AS transfers,
				COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'cleared' OR p.method <> 'cheque'), 0) AS cleared
			FROM supplier_payments p
			WHERE p.status NOT IN ('cancelled', 'queued') AND p.source <> 'import' AND p.payment_date BETWEEN $1::date AND $2::date
			GROUP BY 1),
		marg AS (
			SELECT date_trunc('month', l.voucher_date)::date AS m, COALESCE(SUM(l.debit), 0) AS paid
			FROM v_marg_party_ledger l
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
	Key        string   `json:"key"`
	Name       string   `json:"name"`
	Code       *string  `json:"code"` // MFR code, when a manufacturer
	PartyCodes []string `json:"party_codes"`
	Bills      int      `json:"bills"`
	BillsTotal float64  `json:"bills_total"`
	Notes      float64  `json:"notes"`
	// debit notes in Marg's ledger this year, and how much of them isn't on
	// its bill list (passed as accounts entries)
	LedgerNotes  *float64 `json:"ledger_notes,omitempty"`
	NotesOffList *float64 `json:"notes_off_list,omitempty"`
	Unpaid       float64  `json:"unpaid"`
	Payments     int      `json:"payments"`
	PaidTotal    float64  `json:"paid_total"`
	LastPayment  *string  `json:"last_payment"`
	OursToEnd    float64  `json:"ours_to_end"`  // our payments up to the Day Book's last date
	MargToEnd    *float64 `json:"marg_to_end"`  // Marg's payments to them up to then (nil: no ledger lines)
	MargBills    *float64 `json:"marg_bills"`   // Marg's purchases from them up to then
	MargBalance  *float64 `json:"marg_balance"` // what Marg's live ledger says we owe them now (− an advance); nil without a live balance
	BillsToEnd   float64  `json:"bills_to_end"` // our bills from them up to then

	// Marg's own figures adding up (the current year, all from Marg):
	// opening + bills - debit notes - payments - other entries = what we
	// should owe; Diff = that - what Marg says we owe (0: they match).
	Opening   *float64 `json:"opening"`    // we owed at the start of the year (Marg)
	MargPaid  float64  `json:"marg_paid"`  // payments to them this year in Marg's ledger
	MargOther float64  `json:"marg_other"` // other entries this year (journals, credit notes...): + took off what we owe
	Expected  *float64 `json:"expected"`   // what we should owe by the sum
	Diff      *float64 `json:"diff"`       // expected - Marg's balance
}

// Accounts lists every supplier with a bill or a payment in the year.
func Accounts(ctx context.Context, db *pgxpool.Pool, fy string) ([]SupplierAccount, string, error) {
	return accounts(ctx, db, fy, "")
}

// accounts is Accounts, for one supplier only when `only` is a key.
func accounts(ctx context.Context, db *pgxpool.Pool, fy, only string) ([]SupplierAccount, string, error) {
	from, to, err := FYRange(fy)
	if err != nil {
		return nil, "", err
	}
	end := LedgerEnd(ctx, db)
	cmpTo := to
	if end != "" && end < cmpTo {
		cmpTo = end
	}
	// The four reads don't depend on each other: each pays a round trip to
	// the database, so they run side by side and are merged after.
	type billRow struct {
		k, name                     string
		code                        *string
		n                           int
		total, notes, unpaid, toEnd float64
	}
	type payRow struct {
		k, payee     string
		n            int
		total, toEnd float64
		last         *string
	}
	type margRow struct {
		k            string
		paid, bought float64
	}
	type nameRow struct {
		k, name string
		code    *string
		codes   []string
	}
	var bills []billRow
	var pays []payRow
	var margs []margRow
	var names []nameRow
	type balRow struct {
		k        string
		owe, opn float64
	}
	type yearRow struct {
		k                  string
		paid, other, notes float64
	}
	var years []yearRow
	var bals []balRow
	err = parallel(
		func() error { // bills: the year's, and those up to the comparison date
			rows, err := db.Query(ctx, `
				SELECT `+billKeySQL+`, `+supplierNameSQL+`, m.code,
					COUNT(*) FILTER (WHERE i.kind = 'invoice'),
					COALESCE(SUM(i.total) FILTER (WHERE i.kind = 'invoice'), 0)::float8,
					COALESCE(SUM(ABS(i.total)) FILTER (WHERE i.kind = 'debit_note'), 0)::float8,
					COALESCE(SUM(GREATEST(i.total - `+usedSQL+`, 0)) FILTER (WHERE i.kind = 'invoice'), 0)::float8,
					COALESCE(SUM(i.total) FILTER (WHERE i.kind = 'invoice' AND i.bill_date <= $3::date), 0)::float8
				FROM v_purchase_invoices i `+invSupplierSQL+`
				WHERE i.bill_date BETWEEN $1::date AND $2::date AND i.source <> 'app' AND ($4 = '' OR `+billKeySQL+` = $4)
				GROUP BY 1, 2, 3`, from, to, cmpTo, only)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var r billRow
				if err := rows.Scan(&r.k, &r.name, &r.code, &r.n, &r.total, &r.notes, &r.unpaid, &r.toEnd); err != nil {
					return err
				}
				bills = append(bills, r)
			}
			return rows.Err()
		},
		func() error { // payments in the register
			rows, err := db.Query(ctx, `
				SELECT `+payKeySQL+` AS k, COUNT(*), COALESCE(SUM(p.amount), 0)::float8,
					COALESCE(SUM(p.amount) FILTER (WHERE p.payment_date <= $3::date), 0)::float8,
					to_char(MAX(p.payment_date), 'YYYY-MM-DD'), MAX(p.payee)
				FROM supplier_payments p
				WHERE p.status NOT IN ('cancelled', 'queued') AND p.source <> 'import' AND p.payment_date BETWEEN $1::date AND $2::date
				  AND ($4 = '' OR `+payKeySQL+` = $4)
				GROUP BY 1 HAVING `+payKeySQL+` IS NOT NULL`, from, to, cmpTo, only)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var r payRow
				if err := rows.Scan(&r.k, &r.n, &r.total, &r.toEnd, &r.last, &r.payee); err != nil {
					return err
				}
				pays = append(pays, r)
			}
			return rows.Err()
		},
		func() error { // Marg's ledger up to the comparison date
			if end == "" || from > end {
				return nil
			}
			rows, err := db.Query(ctx, `
				SELECT `+ledgerKeySQL+` AS k,
					COALESCE(SUM(l.debit) FILTER (WHERE l.voucher_kind = 'payment'), 0)::float8,
					COALESCE(SUM(l.credit) FILTER (WHERE l.voucher_kind = 'purchase'), 0)::float8
				FROM v_marg_party_ledger l
				WHERE l.voucher_date BETWEEN $1::date AND $2::date AND `+supplierLedgerSQL+`
				  AND ($3 = '' OR `+ledgerKeySQL+` = $3)
				GROUP BY 1`, from, cmpTo, only)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var r margRow
				if err := rows.Scan(&r.k, &r.paid, &r.bought); err != nil {
					return err
				}
				margs = append(margs, r)
			}
			return rows.Err()
		},
		func() error { // Marg's live balances (− credit: what we owe)
			rows, err := db.Query(ctx, `
				SELECT `+ledgerKeySQL+` AS k, -SUM(l.balance)::float8, -SUM(l.opening)::float8
				FROM marg_ede_party_balances l
				WHERE $1 = '' OR `+ledgerKeySQL+` = $1
				GROUP BY 1`, only)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var r balRow
				if err := rows.Scan(&r.k, &r.owe, &r.opn); err != nil {
					return err
				}
				bals = append(bals, r)
			}
			return rows.Err()
		},
		func() error { // the year's payments and other entries in Marg's ledger
			rows, err := db.Query(ctx, `
				SELECT `+ledgerKeySQL+` AS k,
					COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.voucher_kind = 'payment'), 0)::float8,
					COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.voucher_kind NOT IN ('purchase', 'payment', 'debit_note')), 0)::float8,
					COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.voucher_kind = 'debit_note'), 0)::float8
				FROM v_marg_party_ledger l
				WHERE l.voucher_date BETWEEN $1::date AND $2::date AND `+supplierLedgerSQL+`
				  AND ($3 = '' OR `+ledgerKeySQL+` = $3)
				GROUP BY 1`, from, to, only)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var r yearRow
				if err := rows.Scan(&r.k, &r.paid, &r.other, &r.notes); err != nil {
					return err
				}
				years = append(years, r)
			}
			return rows.Err()
		},
		func() error { // manufacturers' names, MFR codes and Marg parties
			rows, err := db.Query(ctx, `
				SELECT 'm:' || m.id::text, m.name, m.code, COALESCE(array_agg(x.party_code ORDER BY x.party_code) FILTER (WHERE x.party_code IS NOT NULL), '{}')
				FROM manufacturers m LEFT JOIN manufacturer_marg_parties x ON x.manufacturer_id = m.id
				WHERE $1 = '' OR 'm:' || m.id::text = $1
				GROUP BY m.id, m.name, m.code`, only)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var r nameRow
				if err := rows.Scan(&r.k, &r.name, &r.code, &r.codes); err != nil {
					return err
				}
				names = append(names, r)
			}
			return rows.Err()
		},
	)
	if err != nil {
		return nil, "", err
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
	for _, r := range bills {
		a := get(r.k)
		a.Name, a.Code = r.name, r.code
		a.Bills += r.n
		a.BillsTotal += r.total
		a.Notes += r.notes
		a.Unpaid += r.unpaid
		a.BillsToEnd += r.toEnd
	}
	for _, r := range pays {
		a := get(r.k)
		if a.Name == "" {
			a.Name = r.payee
		}
		a.Payments, a.PaidTotal, a.OursToEnd, a.LastPayment = r.n, r.total, r.toEnd, r.last
	}
	for _, r := range margs {
		if a, ok := accts[r.k]; ok { // only suppliers with a bill or payment this year
			p, b := r.paid, r.bought
			a.MargToEnd, a.MargBills = &p, &b
		}
	}
	current := fy == CurrentFY()
	for _, r := range bals {
		if a, ok := accts[r.k]; ok {
			v, o := r.owe, r.opn
			a.MargBalance = &v
			if current { // Marg's opening is the current year's
				a.Opening = &o
			}
		}
	}
	for _, r := range years {
		if a, ok := accts[r.k]; ok {
			a.MargPaid, a.MargOther = r.paid, r.other
			n := r.notes
			a.LedgerNotes = &n
		}
	}
	// does it add up? opening + bills - notes - payments - other = balance.
	// Debit notes as Marg's ledger has them: some are passed as accounts
	// entries and never reach its bill list (Smayan's ₹5,229 of 7 May 2026).
	for _, a := range accts {
		if a.Opening != nil && a.MargBalance != nil {
			notes := a.Notes
			if a.LedgerNotes != nil {
				notes = *a.LedgerNotes
				off := *a.LedgerNotes - a.Notes
				a.NotesOffList = &off
			}
			e := *a.Opening + a.BillsTotal - notes - a.MargPaid - a.MargOther
			d := e - *a.MargBalance
			a.Expected, a.Diff = &e, &d
		}
	}
	for _, r := range names {
		if a, ok := accts[r.k]; ok {
			a.Name, a.Code, a.PartyCodes = r.name, r.code, r.codes
		}
	}
	for k, a := range accts {
		if strings.HasPrefix(k, "p:") && len(a.PartyCodes) == 0 {
			a.PartyCodes = []string{strings.TrimPrefix(k, "p:")}
		}
	}
	out := make([]SupplierAccount, 0, len(accts))
	for _, a := range accts {
		out = append(out, *a)
	}
	sort.Slice(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out, end, nil
}

// parallel runs fns side by side and returns the first error.
func parallel(fns ...func() error) error {
	errs := make([]error, len(fns))
	var wg sync.WaitGroup
	for i, fn := range fns {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs[i] = fn()
		}()
	}
	wg.Wait()
	return errors.Join(errs...)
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
	ID           int64    `json:"id"`
	Method       string   `json:"method"`
	ChequeNo     *string  `json:"cheque_no"`
	Bank         *string  `json:"bank"`
	PaymentDate  *string  `json:"payment_date"`
	Amount       float64  `json:"amount"`
	Status       string   `json:"status"`
	Match        string   `json:"match"` // matched | amount_differs | number_differs | not_in_marg | after_upload | no_number
	MargAmount   *float64 `json:"marg_amount,omitempty"`
	MargDate     *string  `json:"marg_date,omitempty"`
	MargChequeNo *string  `json:"marg_cheque_no,omitempty"` // Marg's number for it (number_differs)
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
	DaybookEnd     string           `json:"daybook_end"` // the date Marg's ledger reaches (kept for the page)
	Ledger         LedgerState      `json:"ledger"`
	CompareTo      string           `json:"compare_to"`
	BillsList      []AccountBill    `json:"bills_list"`
	PaymentsList   []AccountPayment `json:"payments_list"`
	MargOnly       []MargPayment    `json:"marg_only"`
	MargNotesToEnd float64          `json:"marg_notes_to_end"`
	// What we owe them at the comparison date, all time (not just this
	// year): by Marg's ledger (its running balance), and by our own
	// figures — every bill less debit notes less every payment in the
	// register (made or later; queued cheques left out).
	MargOwed   *float64 `json:"marg_owed"`
	OursOwed   float64  `json:"ours_owed"`
	NotesToEnd float64  `json:"notes_to_end"`
}

var margChequeNoRe = regexp.MustCompile(`(?i)cheque\s*no\.?\s*:?\s*([0-9]+)`)

func normNo(s string) string { return strings.TrimLeft(strings.TrimSpace(s), "0") }

// Account is one supplier's bills, payments and the cheque-by-cheque
// comparison with Marg's ledger, for a financial year.
func Account(ctx context.Context, db *pgxpool.Pool, key, fy string) (*AccountDetail, error) {
	list, end, err := accounts(ctx, db, fy, key)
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
	d.Ledger = GetLedgerState(ctx, db)
	d.DaybookEnd, d.CompareTo = end, to
	if end != "" && end < to {
		d.CompareTo = end
	}

	// Marg's payments to them, up to the comparison date
	type margLine struct {
		MargPayment
		used bool
	}
	var marg []*margLine
	d.BillsList = []AccountBill{}
	d.PaymentsList = []AccountPayment{}

	// five reads, each filling its own part of d, side by side
	err = parallel(
		func() error { // what we owe them at the comparison date, by our figures
			return db.QueryRow(ctx, `
				SELECT
					COALESCE((SELECT SUM(CASE WHEN i.kind = 'invoice' THEN i.total ELSE -ABS(i.total) END)
						FROM v_purchase_invoices i `+invSupplierSQL+`
						WHERE `+billKeySQL+` = $1 AND i.bill_date <= $2::date AND i.source <> 'app'), 0)::float8
					- COALESCE((SELECT SUM(p.amount) FROM supplier_payments p
						WHERE `+payKeySQL+` = $1 AND p.status NOT IN ('cancelled', 'queued') AND p.payment_date <= $2::date), 0)::float8`,
				key, d.CompareTo).Scan(&d.OursOwed)
		},
		func() error { // …and by Marg: its live balance, else the Day Book's running balance at its last line
			if end == "" {
				return nil
			}
			if d.Ledger.Live {
				d.MargOwed = d.MargBalance
				return nil
			}
			return db.QueryRow(ctx, `
				SELECT -SUM(last.balance)::float8 FROM (
					SELECT DISTINCT ON (l.party_code) l.balance FROM v_marg_daybook_ledger l
					WHERE l.party_code = ANY($1) AND l.voucher_date <= $2::date
					ORDER BY l.party_code, l.voucher_date DESC, l.entry_id DESC) last`, d.PartyCodes, d.CompareTo).Scan(&d.MargOwed)
		},
		func() error { // bills and the payments against each
			rows, err := db.Query(ctx, `
				SELECT i.invoice_key, i.kind, i.marg_no, i.supplier_bill_no, to_char(i.bill_date, 'YYYY-MM-DD'), i.total::float8,
					`+usedSQL+`::float8,
					CASE WHEN i.kind = 'invoice' THEN to_char(i.bill_date + `+creditDaysSQL+`, 'YYYY-MM-DD') END,
					COALESCE((SELECT json_agg(json_build_object('id', p.id, 'method', p.method, 'cheque_no', p.cheque_no, 'bank', p.bank,
						'status', p.status, 'amount', ABS(a.amount)) ORDER BY p.payment_date, p.id)
						FROM supplier_payment_invoices a JOIN supplier_payments p ON p.id = a.payment_id
						WHERE a.invoice_key = i.invoice_key AND p.status <> 'cancelled'), '[]'::json)
				FROM v_purchase_invoices i `+invSupplierSQL+`
				WHERE `+billKeySQL+` = $1 AND i.bill_date BETWEEN $2::date AND $3::date AND i.source <> 'app'
				ORDER BY i.bill_date DESC, i.invoice_key`, key, from, to)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var b AccountBill
				if err := rows.Scan(&b.InvoiceKey, &b.Kind, &b.MargNo, &b.SupplierBillNo, &b.BillDate, &b.Total, &b.Used, &b.DueOn, &b.Payments); err != nil {
					return err
				}
				d.BillsList = append(d.BillsList, b)
				if b.Kind == "debit_note" && b.BillDate <= d.CompareTo {
					d.NotesToEnd += b.Total
				}
			}
			return rows.Err()
		},
		func() error { // Marg's payments (and debit notes) to them
			if end == "" || from > end {
				return nil
			}
			rows, err := db.Query(ctx, `
				SELECT to_char(l.voucher_date, 'YYYY-MM-DD'), l.voucher_kind, l.debit::float8, l.credit::float8, COALESCE(l.narration, '')
				FROM v_marg_party_ledger l
				WHERE l.party_code = ANY($1) AND l.voucher_date BETWEEN $2::date AND $3::date
				  AND l.voucher_kind IN ('payment', 'debit_note')
				ORDER BY l.voucher_date, l.entry_id`, d.PartyCodes, from, d.CompareTo)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var date, kind, narr string
				var debit, credit float64
				if err := rows.Scan(&date, &kind, &debit, &credit, &narr); err != nil {
					return err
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
			return rows.Err()
		},
		func() error { // our payments
			rows, err := db.Query(ctx, `
				SELECT p.id, p.method, p.cheque_no, p.bank, to_char(p.payment_date, 'YYYY-MM-DD'), p.amount::float8, p.status
				FROM supplier_payments p
				WHERE `+payKeySQL+` = $1 AND p.status NOT IN ('cancelled', 'queued') AND p.payment_date BETWEEN $2::date AND $3::date
				  AND p.source <> 'import' -- the Excel import's cheques: Marg has those payments already
				ORDER BY p.payment_date DESC, p.id DESC`, key, from, to)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var p AccountPayment
				if err := rows.Scan(&p.ID, &p.Method, &p.ChequeNo, &p.Bank, &p.PaymentDate, &p.Amount, &p.Status); err != nil {
					return err
				}
				d.PaymentsList = append(d.PaymentsList, p)
			}
			return rows.Err()
		},
	)
	if err != nil {
		return nil, err
	}

	// each of our payments matched to Marg's line: first by cheque number (all
	// of them, so a number match is never taken by a guess); then a transfer
	// or a cheque with no number by amount within a week; then — the number
	// typed differently on one side (19 Sep 2026: our HDFC 138 is Marg's 139) —
	// the same amount within 3 days, marked number_differs
	near := func(a, b string, days int) bool {
		x, e1 := time.Parse("2006-01-02", a)
		y, e2 := time.Parse("2006-01-02", b)
		return e1 == nil && e2 == nil && x.Sub(y).Abs() <= time.Duration(days)*24*time.Hour
	}
	hits := make([]*margLine, len(d.PaymentsList))
	differs := make([]bool, len(d.PaymentsList))
	sameNo := func(p *AccountPayment, ml *margLine) bool {
		return p.ChequeNo != nil && ml.ChequeNo != nil && normNo(*p.ChequeNo) != "" && normNo(*ml.ChequeNo) == normNo(*p.ChequeNo)
	}
	// pass runs one rule over the payments still unmatched
	pass := func(rule func(p *AccountPayment, ml *margLine) bool, differ bool) {
		for i := range d.PaymentsList {
			p := &d.PaymentsList[i]
			if hits[i] != nil {
				continue
			}
			for _, ml := range marg {
				if !ml.used && rule(p, ml) {
					ml.used, hits[i], differs[i] = true, ml, differ
					break
				}
			}
		}
	}
	// 1. the same number and amount
	pass(func(p *AccountPayment, ml *margLine) bool { return sameNo(p, ml) && absf(ml.Amount-p.Amount) < 1 }, false)
	// 2. no number on one side: the amount within a week
	pass(func(p *AccountPayment, ml *margLine) bool {
		return (ml.ChequeNo == nil || p.ChequeNo == nil) && p.PaymentDate != nil && absf(ml.Amount-p.Amount) < 1 && near(ml.Date, *p.PaymentDate, 7)
	}, false)
	// 3. the same amount within 3 days, a different number
	pass(func(p *AccountPayment, ml *margLine) bool {
		return p.PaymentDate != nil && absf(ml.Amount-p.Amount) < 1 && near(ml.Date, *p.PaymentDate, 3)
	}, true)
	// 3b. the same amount on our date with its day and month swapped (the
	// Excel import's mistake) — exactly that, nothing wider
	pass(func(p *AccountPayment, ml *margLine) bool {
		sw := swappedDate(p.PaymentDate)
		return sw != nil && absf(ml.Amount-p.Amount) < 1 && near(ml.Date, *sw, 3)
	}, true)
	// 4. the same number, a different amount
	pass(sameNo, false)
	for i := range d.PaymentsList {
		p := &d.PaymentsList[i]
		hit := hits[i]
		if hit == nil {
			// dated after Marg's ledger reaches: it can't be there yet (by number
			// it would have matched above — a mistyped date doesn't hide a match)
			if p.PaymentDate != nil && *p.PaymentDate > d.CompareTo {
				p.Match = "after_upload"
			} else {
				p.Match = "not_in_marg"
			}
			continue
		}
		amt, date := hit.Amount, hit.Date
		p.MargAmount, p.MargDate, p.MargChequeNo = &amt, &date, hit.ChequeNo
		switch {
		case differs[i]:
			p.Match = "number_differs"
		case absf(hit.Amount-p.Amount) < 1:
			p.Match = "matched"
		default:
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
