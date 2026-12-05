package cheques

// How much we owe a supplier, and what to pay now — worked out from Marg.
//
//   owed on 1 April (Marg's opening)
//   + this year's purchase bills
//   − debit notes − payments − other entries (all as Marg has them)
//   = what we owe now (Marg's live balance)
//
// Payments clear the oldest bills first (Marg's own rule when a payment isn't
// set against a particular bill), so what is owed sits on the newest bills.
// From each bill's share comes off what Marg doesn't know yet: cheques we
// have written (queued, or given but not entered in Marg) and debit notes
// made here. What is left is to pay — now if the bill is due (bill date +
// credit days), else on its due date.

import (
	"context"
	"sort"

	"github.com/jackc/pgx/v5/pgxpool"
)

// OwedBill is a bill that still has something owed on it.
type OwedBill struct {
	InvoiceKey     string           `json:"invoice_key"`
	BillNo         string           `json:"bill_no"` // the supplier's, else Marg's
	MargNo         *string          `json:"marg_no"`
	BillDate       string           `json:"bill_date"`
	DueOn          *string          `json:"due_on"`
	Total          float64          `json:"total"`
	Owed           float64          `json:"owed"`            // its share of Marg's balance
	PendingCheques float64          `json:"pending_cheques"` // our cheques on it Marg doesn't have yet
	PendingNotes   float64          `json:"pending_notes"`   // debit notes made here on it, not yet in Marg
	ToPay          float64          `json:"to_pay"`
	Due            bool             `json:"due"` // due today or before
	Payments       []BillPaymentRef `json:"payments"`
}

// PendingCheque is one of our cheques Marg doesn't have yet.
type PendingCheque struct {
	ID       int64   `json:"id"`
	ChequeNo *string `json:"cheque_no"`
	Bank     *string `json:"bank"`
	Date     *string `json:"date"`
	Amount   float64 `json:"amount"`
	Status   string  `json:"status"`
	Why      string  `json:"why"` // queued | not_in_marg | dated_later
}

// Owed is the whole calculation for one supplier.
type Owed struct {
	Key      string      `json:"key"`
	Name     string      `json:"name"`
	FY       string      `json:"fy"`
	Live     bool        `json:"live"` // Marg's balance is live (synced in the last 3 hours)
	Ledger   LedgerState `json:"ledger"`
	Opening  float64     `json:"opening"`
	Bills    float64     `json:"bills"`
	BillsN   int         `json:"bills_n"`
	Notes    float64     `json:"notes"` // Marg's debit notes
	Paid     float64     `json:"paid"`  // Marg's payments
	PaidN    int         `json:"paid_n"`
	Other    float64     `json:"other"` // journals and the like
	MargOwed *float64    `json:"marg_owed"`
	SumsUp   bool        `json:"sums_up"` // opening + bills − notes − paid − other = Marg's balance
	SumDiff  float64     `json:"sum_diff"`

	Pending      []PendingCheque `json:"pending"`
	PendingTotal float64         `json:"pending_total"`
	AppNotes     float64         `json:"app_notes"`    // debit notes made here, not yet taken off a cheque
	OlderOwed    float64         `json:"older_owed"`   // owed beyond this year's bills (before 1 April)
	ToPay        float64         `json:"to_pay"`       // what is left to pay
	DueNow       float64         `json:"due_now"`      // of that, due today or before
	OpenBills    []OwedBill      `json:"open_bills"`   // oldest first
	PaidBillsN   int             `json:"paid_bills_n"` // this year's bills fully cleared
}

func GetOwed(ctx context.Context, db *pgxpool.Pool, key string) (*Owed, error) {
	fy := CurrentFY()
	d, err := Account(ctx, db, key, fy)
	if err != nil {
		return nil, err
	}
	o := &Owed{Key: key, Name: d.Name, FY: fy, Ledger: d.Ledger, Live: d.Ledger.Live, Opening: deref(d.Opening),
		Notes: d.MargNotesToEnd, Paid: d.MargPaid, Other: d.MargOther, MargOwed: d.MargOwed,
		Pending: []PendingCheque{}, OpenBills: []OwedBill{}}
	today := todayIST()

	// Marg's figures: bills from its ledger year; how many payments
	o.Bills = deref(d.MargBills)
	var bills []AccountBill
	for _, b := range d.BillsList {
		if b.Kind == "invoice" {
			bills = append(bills, b)
			o.BillsN++
		}
	}
	for _, p := range d.PaymentsList {
		if p.Match == "matched" || p.Match == "amount_differs" || p.Match == "number_differs" {
			o.PaidN++
		}
	}
	o.PaidN += len(d.MargOnly)
	if o.MargOwed != nil {
		o.SumDiff = round2(o.Opening + o.Bills - o.Notes - o.Paid - o.Other - *o.MargOwed)
		o.SumsUp = absf(o.SumDiff) < 1
	}

	// what Marg doesn't have yet and each bill's share: the same calculation
	// the To pay list uses (GetMargOwe), for this one supplier
	mo, err := GetMargOwe(ctx, db, key)
	if err != nil {
		return nil, err
	}
	s := mo.Suppliers[key]
	if s == nil {
		s = &SupplierOwe{Key: key}
	}
	o.AppNotes, o.OlderOwed = s.Notes, s.OlderOwed
	if len(s.PendingIDs) > 0 {
		rows, err := db.Query(ctx, `
			SELECT p.id, p.cheque_no, p.bank, to_char(p.payment_date, 'YYYY-MM-DD'), p.amount::float8, p.status
			FROM supplier_payments p WHERE p.id = ANY($1) ORDER BY p.payment_date, p.id`, s.PendingIDs)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var c PendingCheque
			if err := rows.Scan(&c.ID, &c.ChequeNo, &c.Bank, &c.Date, &c.Amount, &c.Status); err != nil {
				rows.Close()
				return nil, err
			}
			switch {
			case c.Status == "queued":
				c.Why = "queued"
			case c.Date != nil && *c.Date > today:
				c.Why = "dated_later"
			default:
				c.Why = "not_in_marg"
			}
			o.Pending = append(o.Pending, c)
			o.PendingTotal += c.Amount
		}
		rows.Close()
	}
	// the year's bills with something owed, oldest first; owed bills from
	// before 1 April join "from before 1 April"
	inYear := map[string]bool{}
	open := []OwedBill{} // never null: a supplier owed nothing gets an empty list
	for _, b := range bills {
		inYear[b.InvoiceKey] = true
		bo := mo.Bills[b.InvoiceKey]
		if bo == nil || bo.Owed <= 0.5 {
			o.PaidBillsN++
			continue
		}
		ob := OwedBill{InvoiceKey: b.InvoiceKey, MargNo: b.MargNo, BillDate: b.BillDate, DueOn: b.DueOn, Total: b.Total,
			Owed: bo.Owed, PendingCheques: bo.PendingCheques, PendingNotes: bo.PendingNotes, ToPay: bo.ToPay, Payments: b.Payments}
		if b.SupplierBillNo != nil && *b.SupplierBillNo != "" {
			ob.BillNo = *b.SupplierBillNo
		} else if b.MargNo != nil {
			ob.BillNo = *b.MargNo
		}
		ob.Due = ob.DueOn == nil || *ob.DueOn <= today
		open = append(open, ob)
	}
	for k, bo := range mo.Bills {
		if !inYear[k] {
			o.OlderOwed += bo.ToPay
		}
	}
	o.OlderOwed = round2(o.OlderOwed)
	sort.SliceStable(open, func(i, j int) bool { return open[i].BillDate < open[j].BillDate })
	for _, b := range open {
		o.ToPay += b.ToPay
		if b.Due {
			o.DueNow += b.ToPay
		}
	}
	o.ToPay, o.DueNow = round2(o.ToPay+o.OlderOwed), round2(o.DueNow+o.OlderOwed)
	o.OpenBills = open
	return o, nil
}

func max0(v float64) float64 {
	if v < 0 {
		return 0
	}
	return v
}

func deref(p *float64) float64 {
	if p == nil {
		return 0
	}
	return *p
}
