package cheques

// The cheque book: every cheque of a bank in number order — Marg's payments
// (its ledger is the record) plus the cheques made in this app that Marg
// doesn't show yet — so a number not used shows up as a gap to fill in: a
// cheque to a supplier, another payment, or a cancelled (spoiled) leaf.
// Marg's ledger covers this financial year.

import (
	"context"
	"errors"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// BookCheque is one cheque: a payment in Marg's ledger (Source "marg",
// Status "in_marg", ID < 0) or one made in this app Marg doesn't show yet,
// with the numbers it stands for ("1599-1600" covers two leaves).
type BookCheque struct {
	ID         int64      `json:"id"`
	ChequeNo   string     `json:"cheque_no"`
	Numbers    []int64    `json:"numbers"`
	Date       *string    `json:"date"`
	Payee      string     `json:"payee"`
	Amount     float64    `json:"amount"`
	Status     string     `json:"status"`
	Source     string     `json:"source"`
	Bills      int        `json:"bills"` // purchase bills it pays
	Supplier   *uuid.UUID `json:"manufacturer_id"`
	CreatedAt  string     `json:"created_at"`
	Duplicated bool       `json:"duplicated"`          // another live cheque of this bank has a number it has
	Narration  string     `json:"narration,omitempty"` // Marg's entry
}

// BankCount is a bank's cheques, for the bank switch.
type BankCount struct {
	Bank  string `json:"bank"`
	Count int    `json:"count"`
}

// Book is one bank's cheque book.
type Book struct {
	Banks      []BankCount  `json:"banks"`
	Cheques    []BookCheque `json:"cheques"`    // number order
	Unnumbered []BookCheque `json:"unnumbered"` // no number on record ("NA", "UPI", blank)
}

var (
	digitsRe = regexp.MustCompile(`\d+`)
	rangeRe  = regexp.MustCompile(`^\s*(\d+)\s*[-–]\s*(\d+)\s*$`)
)

// chequeNumbers reads the leaves a cheque_no stands for: "364" → [364],
// "1599-1600" → [1599 1600], "1806, 1807, 1808" → all three, "NA" → none.
func chequeNumbers(s string) []int64 {
	if m := rangeRe.FindStringSubmatch(s); m != nil {
		a, _ := strconv.ParseInt(m[1], 10, 64)
		b, _ := strconv.ParseInt(m[2], 10, 64)
		if b >= a && b-a <= 20 {
			out := []int64{}
			for n := a; n <= b; n++ {
				out = append(out, n)
			}
			return out
		}
	}
	out := []int64{}
	for _, d := range digitsRe.FindAllString(s, -1) {
		if n, err := strconv.ParseInt(d, 10, 64); err == nil {
			out = append(out, n)
		}
	}
	return out
}

func ChequeBook(ctx context.Context, db *pgxpool.Pool, bank string) (Book, error) {
	b := Book{Banks: []BankCount{}, Cheques: []BookCheque{}, Unnumbered: []BookCheque{}}

	// Marg's bank accounts, by our bank names (Marg's "ICICI BANK" is ICICI
	// BANK; its "HDFC BANK LTD." accounts are HDFC)
	bankOf := map[string]string{}
	rows, err := db.Query(ctx, `
		SELECT DISTINCT l.code1, COALESCE(g.name, l.code1) FROM marg_ede_account_lines l
		LEFT JOIN marg_ede_ledger g ON g.party_code = l.code1
		WHERE l.book = 'P' AND l.amount > 0`)
	if err != nil {
		return b, err
	}
	for rows.Next() {
		var code, name string
		if err := rows.Scan(&code, &name); err != nil {
			rows.Close()
			return b, err
		}
		u := strings.ToUpper(name)
		switch {
		case strings.Contains(u, "ICICI"):
			bankOf[code] = "ICICI BANK"
		case strings.Contains(u, "HDFC"):
			bankOf[code] = "HDFC"
		case strings.Contains(u, "INDIAN"):
			bankOf[code] = "Indian Bank"
		case strings.Contains(u, "BANK"):
			bankOf[code] = strings.TrimSpace(name)
		}
	}
	rows.Close()

	// every payment in Marg's ledger, from a bank account
	type mrow struct {
		c    BookCheque
		bank string
	}
	var margRows []mrow
	counts := map[string]int{}
	rows, err = db.Query(ctx, `
		SELECT l.id, l.code1, to_char(l.line_date, 'YYYY-MM-DD'), l.amount::float8, COALESCE(l.remark, ''),
			COALESCE(m.name, trim(COALESCE(NULLIF(g.short_name, ''), g.name)), l.code), x.manufacturer_id
		FROM marg_ede_account_lines l
		LEFT JOIN manufacturer_marg_parties x ON x.party_code = l.code
		LEFT JOIN manufacturers m ON m.id = x.manufacturer_id
		LEFT JOIN marg_ede_ledger g ON g.party_code = l.code
		WHERE l.book = 'P' AND l.amount > 0
		ORDER BY l.line_date, l.id`)
	if err != nil {
		return b, err
	}
	for rows.Next() {
		var id int64
		var code, date, remark, payee string
		var amt float64
		var mfr *uuid.UUID
		if err := rows.Scan(&id, &code, &date, &amt, &remark, &payee, &mfr); err != nil {
			rows.Close()
			return b, err
		}
		bk, ok := bankOf[code]
		if !ok {
			continue // cash and the like
		}
		c := BookCheque{ID: -id, Date: &date, Payee: payee, Amount: amt, Status: "in_marg", Source: "marg", Narration: strings.Join(strings.Fields(remark), " "), Supplier: mfr}
		if m := margChequeNoRe.FindStringSubmatch(remark); m != nil {
			c.ChequeNo = m[1]
			c.Numbers = chequeNumbers(m[1])
		}
		counts[bk]++
		margRows = append(margRows, mrow{c, bk})
	}
	rows.Close()

	// the register's cheques: made in this app, or from the Excel import. An
	// imported one Marg shows (same bank and number) is listed once, as
	// Marg's, below; one Marg doesn't have yet (handed over, not entered in
	// Marg) is listed itself — it used to be left out, so its number showed as
	// missing while the register had it (HDFC 251, Dec 2026). Imported cheques
	// from before Marg's ledger starts (last year's) stay out, as before.
	type arow struct {
		c    BookCheque
		bank string
	}
	var appRows []arow
	rows, err = db.Query(ctx, `
		SELECT p.id, COALESCE(NULLIF(btrim(p.bank), ''), '(no bank)'), COALESCE(p.cheque_no, ''), to_char(p.payment_date, 'YYYY-MM-DD'), p.payee,
			p.amount::float8, p.status, p.source, COALESCE(nb.n, 0)::int, p.manufacturer_id, to_char(p.created_at, 'YYYY-MM-DD')
		FROM supplier_payments p
		LEFT JOIN (SELECT payment_id, COUNT(*) AS n FROM supplier_payment_invoices WHERE amount > 0 GROUP BY 1) nb ON nb.payment_id = p.id
		WHERE p.method = 'cheque'
		  AND (p.source <> 'import' OR p.payment_date IS NULL
		       OR p.payment_date >= (SELECT MIN(line_date) FROM marg_ede_account_lines WHERE book = 'P'))`)
	if err != nil {
		return b, err
	}
	for rows.Next() {
		var c BookCheque
		var bk string
		if err := rows.Scan(&c.ID, &bk, &c.ChequeNo, &c.Date, &c.Payee, &c.Amount, &c.Status, &c.Source, &c.Bills, &c.Supplier, &c.CreatedAt); err != nil {
			rows.Close()
			return b, err
		}
		c.Numbers = chequeNumbers(c.ChequeNo)
		appRows = append(appRows, arow{c, bk})
	}
	rows.Close()
	// an app cheque Marg already shows (same bank and number) is listed once, as Marg's
	inMarg := map[string]bool{}
	for _, r := range margRows {
		for _, n := range r.c.Numbers {
			inMarg[r.bank+"|"+strconv.FormatInt(n, 10)] = true
		}
	}
	for _, r := range appRows {
		dup := len(r.c.Numbers) > 0
		for _, n := range r.c.Numbers {
			if !inMarg[r.bank+"|"+strconv.FormatInt(n, 10)] {
				dup = false
			}
		}
		if !dup {
			counts[r.bank]++
		}
	}

	for k, n := range counts {
		b.Banks = append(b.Banks, BankCount{Bank: k, Count: n})
	}
	sort.Slice(b.Banks, func(i, j int) bool { return b.Banks[i].Count > b.Banks[j].Count })
	if bank == "" && len(b.Banks) > 0 {
		bank = b.Banks[0].Bank
	}
	for _, r := range margRows {
		if r.bank != bank {
			continue
		}
		if len(r.c.Numbers) == 0 {
			b.Unnumbered = append(b.Unnumbered, r.c)
		} else {
			b.Cheques = append(b.Cheques, r.c)
		}
	}
	for _, r := range appRows {
		if r.bank != bank {
			continue
		}
		dup := len(r.c.Numbers) > 0
		for _, n := range r.c.Numbers {
			if !inMarg[r.bank+"|"+strconv.FormatInt(n, 10)] {
				dup = false
			}
		}
		if dup {
			continue
		}
		if len(r.c.Numbers) == 0 {
			b.Unnumbered = append(b.Unnumbered, r.c)
		} else {
			b.Cheques = append(b.Cheques, r.c)
		}
	}
	sort.SliceStable(b.Cheques, func(i, j int) bool {
		if b.Cheques[i].Numbers[0] != b.Cheques[j].Numbers[0] {
			return b.Cheques[i].Numbers[0] < b.Cheques[j].Numbers[0]
		}
		return *b.Cheques[i].Date < *b.Cheques[j].Date
	})
	// a number on two live entries
	seen := map[int64]int{}
	for _, c := range b.Cheques {
		if c.Status == "cancelled" {
			continue
		}
		for _, n := range c.Numbers {
			seen[n]++
		}
	}
	for i := range b.Cheques {
		if b.Cheques[i].Status == "cancelled" {
			continue
		}
		for _, n := range b.Cheques[i].Numbers {
			if seen[n] > 1 {
				b.Cheques[i].Duplicated = true
			}
		}
	}
	return b, nil
}

// AddCancelledLeaf records a leaf that was spoiled, torn or voided, so the
// book has no gap there: a cancelled cheque of ₹0 with the reason as its remark.
func AddCancelledLeaf(ctx context.Context, db *pgxpool.Pool, bank, no, date, reason string, actor *uuid.UUID) (int64, error) {
	defer ForgetOwe() // what is owed may have changed
	bank, no = strings.TrimSpace(bank), strings.TrimSpace(no)
	if bank == "" || no == "" {
		return 0, errors.New("bank and cheque number are needed")
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)
	var used bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM supplier_payments WHERE method = 'cheque' AND bank = $1 AND btrim(cheque_no) = $2)`, bank, no).Scan(&used); err != nil {
		return 0, err
	}
	if used {
		return 0, ErrChequeUsed
	}
	var d any
	if strings.TrimSpace(date) != "" {
		d = strings.TrimSpace(date)
	}
	var id int64
	if err := tx.QueryRow(ctx, `
		INSERT INTO supplier_payments (method, bank, cheque_no, payment_date, payee, amount, status, source, created_by)
		VALUES ('cheque', $1, $2, $3::date, 'Cancelled leaf', 0, 'cancelled', 'app', $4) RETURNING id`, bank, no, d, actor).Scan(&id); err != nil {
		return 0, err
	}
	note := "Cancelled leaf added from the cheque book"
	if r := strings.TrimSpace(reason); r != "" {
		note += ": " + r
	}
	if _, err := tx.Exec(ctx, `INSERT INTO supplier_payment_events (payment_id, kind, status, note, actor_id) VALUES ($1, 'created', 'cancelled', $2, $3)`, id, note, actor); err != nil {
		return 0, err
	}
	return id, tx.Commit(ctx)
}
