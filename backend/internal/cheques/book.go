package cheques

// The cheque book: every cheque of a bank in number order, so a number never
// written down shows up as a gap to fill in — a cheque to a supplier, another
// payment, or a cancelled (spoiled) leaf.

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

// BookCheque is one recorded cheque: the numbers it stands for (an entry
// like "1599-1600" or "1806, 1807, 1808" covers several leaves).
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
	Duplicated bool       `json:"duplicated"` // another live cheque of this bank has a number it has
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
	rows, err := db.Query(ctx, `
		SELECT COALESCE(NULLIF(btrim(bank), ''), '(no bank)'), COUNT(*) FROM supplier_payments
		WHERE method = 'cheque' GROUP BY 1 ORDER BY 2 DESC`)
	if err != nil {
		return b, err
	}
	for rows.Next() {
		var c BankCount
		if err := rows.Scan(&c.Bank, &c.Count); err != nil {
			rows.Close()
			return b, err
		}
		b.Banks = append(b.Banks, c)
	}
	rows.Close()
	if bank == "" && len(b.Banks) > 0 {
		bank = b.Banks[0].Bank
	}

	rows, err = db.Query(ctx, `
		SELECT p.id, COALESCE(p.cheque_no, ''), to_char(p.payment_date, 'YYYY-MM-DD'), p.payee, p.amount::float8, p.status, p.source,
		       COALESCE(nb.n, 0)::int, p.manufacturer_id, to_char(p.created_at, 'YYYY-MM-DD')
		FROM supplier_payments p
		LEFT JOIN (SELECT payment_id, COUNT(*) AS n FROM supplier_payment_invoices WHERE amount > 0 GROUP BY 1) nb ON nb.payment_id = p.id
		WHERE p.method = 'cheque' AND COALESCE(NULLIF(btrim(p.bank), ''), '(no bank)') = $1`, bank)
	if err != nil {
		return b, err
	}
	defer rows.Close()
	for rows.Next() {
		var c BookCheque
		if err := rows.Scan(&c.ID, &c.ChequeNo, &c.Date, &c.Payee, &c.Amount, &c.Status, &c.Source, &c.Bills, &c.Supplier, &c.CreatedAt); err != nil {
			return b, err
		}
		c.Numbers = chequeNumbers(c.ChequeNo)
		if len(c.Numbers) == 0 {
			b.Unnumbered = append(b.Unnumbered, c)
			continue
		}
		b.Cheques = append(b.Cheques, c)
	}
	if err := rows.Err(); err != nil {
		return b, err
	}
	sort.SliceStable(b.Cheques, func(i, j int) bool {
		if b.Cheques[i].Numbers[0] != b.Cheques[j].Numbers[0] {
			return b.Cheques[i].Numbers[0] < b.Cheques[j].Numbers[0]
		}
		return b.Cheques[i].ID < b.Cheques[j].ID
	})
	// a number two live cheques share (a spoiled leaf recorded as cancelled
	// alongside the real cheque is fine)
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
