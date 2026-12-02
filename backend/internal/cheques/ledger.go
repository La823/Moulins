package cheques

// A manufacturer's account in Marg's live ledger (internal/margede/ledger.go)
// for the manufacturers list: what we owe now, the year's purchases and
// payments, and its latest entries with the balance after each. Admin only.

import (
	"context"
	"sort"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// LedgerBalance is a manufacturer's balance in Marg now: Owed > 0 we owe
// them, < 0 an advance.
type LedgerBalance struct {
	ManufacturerID uuid.UUID `json:"manufacturer_id"`
	Owed           float64   `json:"owed"`
}

// LedgerBalances is every linked manufacturer's live balance.
func LedgerBalances(ctx context.Context, db *pgxpool.Pool) ([]LedgerBalance, LedgerState, error) {
	rows, err := db.Query(ctx, `
		SELECT x.manufacturer_id, -SUM(b.balance)::float8
		FROM manufacturer_marg_parties x JOIN marg_ede_party_balances b ON b.party_code = x.party_code
		GROUP BY x.manufacturer_id`)
	if err != nil {
		return nil, LedgerState{}, err
	}
	defer rows.Close()
	out := []LedgerBalance{}
	for rows.Next() {
		var b LedgerBalance
		if err := rows.Scan(&b.ManufacturerID, &b.Owed); err != nil {
			return nil, LedgerState{}, err
		}
		out = append(out, b)
	}
	return out, GetLedgerState(ctx, db), rows.Err()
}

// LedgerEntry is one line of a party's account: + debit (we paid / they owe),
// − credit (a bill: we owe); Balance is what we owe after it.
type LedgerEntry struct {
	Date      string  `json:"date"`
	Kind      string  `json:"kind"` // purchase | payment | debit_note | credit_note | journal | …
	Amount    float64 `json:"amount"`
	Balance   float64 `json:"balance"` // we owe after this line
	ChequeNo  *string `json:"cheque_no,omitempty"`
	Narration string  `json:"narration"`
	// something to check about this line (see LedgerCheck.Kind)
	Flag string `json:"flag,omitempty"`
}

// LedgerMonth is one month of the account, as Marg's monthly ledger shows it:
// Debit (payments, debit notes, sales to them), Credit (bills), and the
// balance after the month (> 0: we owe them — Marg's "Cr").
type LedgerMonth struct {
	Month   string        `json:"month"` // YYYY-MM
	Debit   float64       `json:"debit"`
	Credit  float64       `json:"credit"`
	Balance float64       `json:"balance"`
	Entries []LedgerEntry `json:"entries"` // oldest first
}

// LedgerCheck is something in the year's account worth a look: a Marg entry
// that isn't a purchase bill, debit-note bill or payment we know, or one of
// our cheques Marg doesn't have.
//
//	note_off_list   a debit note in Marg's ledger that isn't on its bill list
//	                (passed as an accounts entry)
//	sale, receipt, journal, credit_note, contra
//	                Marg entries that change what we owe but aren't bills or payments
//	marg_not_ours   a Marg payment whose cheque number isn't in our cheques
//	amount_differs  the same cheque number, a different amount
//	ours_not_in_marg one of our cheques Marg doesn't have
//	ours_dated_later one of our cheques dated after today (Marg can't have it yet)
type LedgerCheck struct {
	Kind       string   `json:"kind"`
	Date       string   `json:"date"`
	Amount     float64  `json:"amount"`
	Text       string   `json:"text"`
	ChequeNo   *string  `json:"cheque_no,omitempty"`
	Bank       *string  `json:"bank,omitempty"`
	PaymentID  *int64   `json:"payment_id,omitempty"`
	MargAmount *float64 `json:"marg_amount,omitempty"`
}

// ManufacturerAccount is a manufacturer's year in Marg's live ledger.
type ManufacturerAccount struct {
	PartyCodes []string      `json:"party_codes"`
	Opening    float64       `json:"opening"` // we owed at the start of the year
	Owed       *float64      `json:"owed"`    // we owe now (nil: no live balance)
	Purchases  float64       `json:"purchases"`
	Payments   float64       `json:"payments"`
	Notes      float64       `json:"notes"` // debit notes less credit notes
	Lines      int           `json:"lines"`
	Entries    []LedgerEntry `json:"entries"` // newest first, the latest ones
	Ledger     LedgerState   `json:"ledger"`
	Checks     []LedgerCheck `json:"checks"`       // the year's things to check, oldest first
	NoChequeNo int           `json:"no_cheque_no"` // Marg payments with no cheque number in them
	Months     []LedgerMonth `json:"months"`       // April to March, as Marg's monthly ledger shows them
}

const accountEntries = 40

var bookKinds = map[string]string{"A": "purchase", "P": "payment", "R": "receipt", "S": "sale", "D": "debit_note", "E": "credit_note", "J": "journal", "C": "contra"}

// ManufacturerLedger is one manufacturer's account, all its Marg parties together.
func ManufacturerLedger(ctx context.Context, db *pgxpool.Pool, id uuid.UUID) (*ManufacturerAccount, error) {
	var codes []string
	if err := db.QueryRow(ctx, `
		SELECT COALESCE(array_agg(party_code ORDER BY party_code), '{}') FROM manufacturer_marg_parties WHERE manufacturer_id = $1`, id).Scan(&codes); err != nil {
		return nil, err
	}
	return partyLedger(ctx, db, codes)
}

// KeyLedger is a supplier's account by its key: "m:<manufacturer id>" or "p:<party code>".
func KeyLedger(ctx context.Context, db *pgxpool.Pool, key string) (*ManufacturerAccount, error) {
	if strings.HasPrefix(key, "m:") {
		id, err := uuid.Parse(strings.TrimPrefix(key, "m:"))
		if err != nil {
			return nil, ErrNotFound
		}
		return ManufacturerLedger(ctx, db, id)
	}
	if c := strings.TrimSpace(strings.TrimPrefix(key, "p:")); strings.HasPrefix(key, "p:") && c != "" {
		return partyLedger(ctx, db, []string{c})
	}
	return nil, ErrNotFound
}

// partyLedger is the account of these Marg parties together.
func partyLedger(ctx context.Context, db *pgxpool.Pool, codes []string) (*ManufacturerAccount, error) {
	a := &ManufacturerAccount{PartyCodes: codes, Entries: []LedgerEntry{}, Checks: []LedgerCheck{}}
	if a.PartyCodes == nil {
		a.PartyCodes = []string{}
	}
	a.Ledger = GetLedgerState(ctx, db)
	if len(a.PartyCodes) == 0 {
		return a, nil
	}
	var opening, owed *float64
	if err := db.QueryRow(ctx, `
		SELECT -SUM(opening)::float8, -SUM(balance)::float8 FROM marg_ede_party_balances WHERE party_code = ANY($1)`, a.PartyCodes).Scan(&opening, &owed); err != nil {
		return nil, err
	}
	if opening != nil {
		a.Opening = *opening
	}
	a.Owed = owed

	rows, err := db.Query(ctx, `
		SELECT to_char(line_date, 'YYYY-MM-DD'), book, amount::float8, COALESCE(remark, '')
		FROM marg_ede_account_lines WHERE code = ANY($1)
		ORDER BY line_date, voucher, id`, a.PartyCodes)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	owe := a.Opening
	var all []LedgerEntry
	for rows.Next() {
		var e LedgerEntry
		var book string
		if err := rows.Scan(&e.Date, &book, &e.Amount, &e.Narration); err != nil {
			return nil, err
		}
		e.Kind = bookKinds[strings.TrimSpace(book)]
		if e.Kind == "" {
			e.Kind = strings.ToLower(strings.TrimSpace(book))
		}
		owe -= e.Amount // a debit (payment) lowers what we owe; a credit (bill) raises it
		e.Balance = owe
		if m := margChequeNoRe.FindStringSubmatch(e.Narration); m != nil {
			no := m[1]
			e.ChequeNo = &no
		}
		switch e.Kind {
		case "purchase":
			a.Purchases += -e.Amount
		case "payment":
			a.Payments += e.Amount
		case "debit_note", "credit_note":
			a.Notes += e.Amount
		}
		all = append(all, e)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	a.Lines = len(all)
	if err := ledgerChecks(ctx, db, a, all); err != nil {
		return nil, err
	}
	a.Months = ledgerMonths(a.Opening, all)
	// newest first, the latest ones
	for i := len(all) - 1; i >= 0 && len(a.Entries) < accountEntries; i-- {
		a.Entries = append(a.Entries, all[i])
	}
	return a, nil
}

// ledgerChecks fills a.Checks and flags the lines of all (in place).
func ledgerChecks(ctx context.Context, db *pgxpool.Pool, a *ManufacturerAccount, all []LedgerEntry) error {
	from, _, _ := FYRange(CurrentFY())
	today := todayIST()

	// Marg's debit-note bills, to tell which ledger notes are on its bill list
	type dn struct {
		date string
		amt  float64
		used bool
	}
	var notes []*dn
	rows, err := db.Query(ctx, `
		SELECT to_char(bill_date, 'YYYY-MM-DD'), ABS(total)::float8 FROM marg_ede_bills
		WHERE party_code = ANY($1) AND bill_type IN ('B', 'u') AND NOT is_deleted AND NOT is_cancelled`, a.PartyCodes)
	if err != nil {
		return err
	}
	for rows.Next() {
		n := &dn{}
		if err := rows.Scan(&n.date, &n.amt); err != nil {
			rows.Close()
			return err
		}
		notes = append(notes, n)
	}
	rows.Close()

	// our cheques to them this year
	type ours struct {
		id     int64
		no     *string
		bank   *string
		date   *string
		amount float64
		nums   []string
		hit    bool
	}
	var mine []*ours
	rows, err = db.Query(ctx, `
		SELECT p.id, p.cheque_no, p.bank, to_char(p.payment_date, 'YYYY-MM-DD'), p.amount::float8
		FROM supplier_payments p
		WHERE p.method = 'cheque' AND p.status NOT IN ('cancelled', 'queued') AND p.payment_date >= $2::date
		  AND (p.manufacturer_id IN (SELECT manufacturer_id FROM manufacturer_marg_parties WHERE party_code = ANY($1))
		       OR p.marg_party_code = ANY($1))
		ORDER BY p.payment_date, p.id`, a.PartyCodes, from)
	if err != nil {
		return err
	}
	byNo := map[string][]*ours{}
	for rows.Next() {
		o := &ours{}
		if err := rows.Scan(&o.id, &o.no, &o.bank, &o.date, &o.amount); err != nil {
			rows.Close()
			return err
		}
		if o.no != nil {
			for _, n := range chequeNumbers(*o.no) {
				k := normNo(strconv.FormatInt(n, 10))
				o.nums = append(o.nums, k)
				byNo[k] = append(byNo[k], o)
			}
		}
		mine = append(mine, o)
	}
	rows.Close()

	for i := range all {
		e := &all[i]
		switch e.Kind {
		case "debit_note":
			var hit *dn
			for _, n := range notes {
				if !n.used && absf(n.amt-absf(e.Amount)) < 1 && n.date == e.Date {
					hit = n
					break
				}
			}
			if hit != nil {
				hit.used = true
				continue
			}
			e.Flag = "note_off_list"
		case "sale", "receipt", "journal", "credit_note", "contra":
			e.Flag = e.Kind
		case "payment":
			if e.Amount <= 0 {
				continue
			}
			if e.ChequeNo == nil {
				a.NoChequeNo++
				continue
			}
			list := byNo[normNo(*e.ChequeNo)]
			if len(list) == 0 {
				e.Flag = "marg_not_ours"
				break
			}
			var best *ours
			for _, o := range list {
				if !o.hit && absf(o.amount-e.Amount) < 1 {
					best = o
					break
				}
			}
			if best == nil {
				for _, o := range list {
					if !o.hit {
						best = o
						break
					}
				}
			}
			if best == nil {
				continue
			}
			best.hit = true
			if absf(best.amount-e.Amount) >= 1 {
				e.Flag = "amount_differs"
				id, amt := best.id, e.Amount
				a.Checks = append(a.Checks, LedgerCheck{Kind: "amount_differs", Date: e.Date, Amount: best.amount, MargAmount: &amt,
					Text: e.Narration, ChequeNo: e.ChequeNo, Bank: best.bank, PaymentID: &id})
			}
			continue
		default:
			continue
		}
		if e.Flag != "" {
			amt := absf(e.Amount)
			a.Checks = append(a.Checks, LedgerCheck{Kind: e.Flag, Date: e.Date, Amount: amt, Text: e.Narration, ChequeNo: e.ChequeNo})
		}
	}
	for _, o := range mine {
		if o.hit {
			continue
		}
		kind := "ours_not_in_marg"
		if o.date != nil && *o.date > today {
			kind = "ours_dated_later"
		}
		d := ""
		if o.date != nil {
			d = *o.date
		}
		id := o.id
		a.Checks = append(a.Checks, LedgerCheck{Kind: kind, Date: d, Amount: o.amount, ChequeNo: o.no, Bank: o.bank, PaymentID: &id})
	}
	sort.SliceStable(a.Checks, func(i, j int) bool { return a.Checks[i].Date < a.Checks[j].Date })
	return nil
}

// ledgerMonths: the year April to March (the months still to come empty, as
// Marg lists them), each with its entries and the balance after it.
func ledgerMonths(opening float64, all []LedgerEntry) []LedgerMonth {
	from, _, _ := FYRange(CurrentFY())
	y, _ := strconv.Atoi(from[:4])
	out := make([]LedgerMonth, 12)
	idx := map[string]int{}
	for i := 0; i < 12; i++ {
		m, yy := 4+i, y
		if m > 12 {
			m, yy = m-12, y+1
		}
		k := strconv.Itoa(yy) + "-" + fmt2(m)
		out[i] = LedgerMonth{Month: k, Entries: []LedgerEntry{}}
		idx[k] = i
	}
	for _, e := range all {
		if len(e.Date) < 7 {
			continue
		}
		i, ok := idx[e.Date[:7]]
		if !ok {
			continue
		}
		if e.Amount > 0 {
			out[i].Debit += e.Amount
		} else {
			out[i].Credit += -e.Amount
		}
		out[i].Entries = append(out[i].Entries, e)
	}
	bal := opening
	for i := range out {
		bal += out[i].Credit - out[i].Debit
		out[i].Debit, out[i].Credit, out[i].Balance = round2(out[i].Debit), round2(out[i].Credit), round2(bal)
	}
	return out
}

func fmt2(n int) string {
	if n < 10 {
		return "0" + strconv.Itoa(n)
	}
	return strconv.Itoa(n)
}
