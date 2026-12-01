package cheques

// One-click cheques from the bill list: a cheque for exactly one purchase
// bill — to its supplier, for what is left to pay on it, dated today — put
// in the print queue (status queued, already numbered; printing marks it
// made), numbered from a running counter (register settings bill_cheque_next and
// bill_cheque_bank) that goes up by one each time. The counter can be
// changed when the cheque book changes or a leaf is spoilt.

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	BillChequeNextKey = "bill_cheque_next"
	BillChequeBankKey = "bill_cheque_bank"
)

var (
	ErrNoNextCheque = errors.New("no next cheque number set")
	ErrBillPaid     = errors.New("bill already paid")
	ErrChequeUsed   = errors.New("cheque number already used")
)

// NextChequeNo is the number after n, keeping its width ("000452" → "000453").
func NextChequeNo(n string) (string, error) {
	n = strings.TrimSpace(n)
	v, err := strconv.ParseInt(n, 10, 64)
	if err != nil || v < 0 {
		return "", fmt.Errorf("not a cheque number: %q", n)
	}
	return fmt.Sprintf("%0*d", len(n), v+1), nil
}

// BillChequeSettings is the counter: the bank and the next cheque number.
// On reads it also says whether that number is already in the register (the
// cheque that has it) and the first free number from there, so the page can
// warn and offer the fix before anyone clicks.
type BillChequeSettings struct {
	Bank     string      `json:"bank"`
	NextNo   string      `json:"next_no"`
	NextFree string      `json:"next_free,omitempty"`
	UsedBy   *UsedCheque `json:"used_by,omitempty"`
}

// UsedCheque is the live cheque that already has a number.
type UsedCheque struct {
	ID     int64   `json:"id"`
	Payee  string  `json:"payee"`
	Date   *string `json:"date"`
	Status string  `json:"status"`
}

func GetBillChequeSettings(ctx context.Context, db *pgxpool.Pool) BillChequeSettings {
	s := BillChequeSettings{Bank: Setting(ctx, db, BillChequeBankKey, ""), NextNo: Setting(ctx, db, BillChequeNextKey, "")}
	if _, err := NextChequeNo(s.NextNo); err != nil {
		return s
	}
	var u UsedCheque
	err := db.QueryRow(ctx, `
		SELECT id, payee, to_char(payment_date, 'YYYY-MM-DD'), status FROM supplier_payments
		WHERE method = 'cheque' AND status <> 'cancelled' AND btrim(cheque_no) = $1 AND COALESCE(bank, '') = $2
		ORDER BY id LIMIT 1`, strings.TrimSpace(s.NextNo), strings.TrimSpace(s.Bank)).Scan(&u.ID, &u.Payee, &u.Date, &u.Status)
	if err != nil {
		s.NextFree = s.NextNo // free (or can't tell)
		return s
	}
	u.Payee = strings.Join(strings.Fields(u.Payee), " ")
	s.UsedBy = &u
	// the first free number after it: the used numbers just above, in one read
	rows, err := db.Query(ctx, `
		SELECT btrim(cheque_no) FROM supplier_payments
		WHERE method = 'cheque' AND status <> 'cancelled' AND COALESCE(bank, '') = $1
		  AND btrim(cheque_no) ~ '^[0-9]{1,15}$' AND btrim(cheque_no)::bigint BETWEEN $2::bigint AND $2::bigint + $3`,
		strings.TrimSpace(s.Bank), strings.TrimSpace(s.NextNo), maxSkip)
	if err != nil {
		return s
	}
	used := map[string]bool{}
	for rows.Next() {
		var n string
		if rows.Scan(&n) == nil {
			used[n] = true
		}
	}
	rows.Close()
	n := strings.TrimSpace(s.NextNo)
	for i := 0; i <= maxSkip && used[n]; i++ {
		n, _ = NextChequeNo(n)
	}
	if !used[n] {
		s.NextFree = n
	}
	return s
}

// BillChequeResult is the cheque made for a bill.
type BillChequeResult struct {
	PaymentID int64    `json:"payment_id"`
	ChequeNo  string   `json:"cheque_no"`
	Bank      string   `json:"bank"`
	Payee     string   `json:"payee"`
	Amount    float64  `json:"amount"`
	NextNo    string   `json:"next_no"`
	Skipped   []string `json:"skipped"`  // numbers passed over: already in the register on this bank
	Numbered  bool     `json:"numbered"` // an existing queued cheque was given the number
}

// maxSkip is how many used numbers in a row are passed over before giving up
// (the counter is then surely wrong and needs setting by hand).
const maxSkip = 200

// MakeBillCheque makes the cheque for one bill and moves the counter on, in
// one transaction (the counter row is locked, so two clicks at once get two
// numbers). Numbers already used on that bank are skipped. A bill already
// on a queued cheque with no number yet gets that cheque numbered instead.
func MakeBillCheque(ctx context.Context, db *pgxpool.Pool, invoiceKey string, actor *uuid.UUID) (BillChequeResult, error) {
	var res BillChequeResult
	tx, err := db.Begin(ctx)
	if err != nil {
		return res, err
	}
	defer tx.Rollback(ctx)

	var no string
	err = tx.QueryRow(ctx, `SELECT value FROM supplier_payment_settings WHERE key = $1 FOR UPDATE`, BillChequeNextKey).Scan(&no)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && strings.TrimSpace(no) == "") {
		return res, ErrNoNextCheque
	}
	if err != nil {
		return res, err
	}
	no = strings.TrimSpace(no)
	if _, err := NextChequeNo(no); err != nil {
		return res, ErrNoNextCheque
	}
	var bank string
	_ = tx.QueryRow(ctx, `SELECT value FROM supplier_payment_settings WHERE key = $1`, BillChequeBankKey).Scan(&bank)
	bank = strings.TrimSpace(bank)

	// the bill: who it is from and what is left to pay
	var (
		kind      string
		total     float64
		used      float64
		mfrID     *uuid.UUID
		supplier  string
		partyCode *string
	)
	err = tx.QueryRow(ctx, `
		SELECT i.kind, i.total::float8, `+usedSQL+`::float8, m.id, `+supplierNameSQL+`, i.party_code
		FROM v_purchase_invoices i `+invSupplierSQL+`
		WHERE i.invoice_key = $1`, invoiceKey).Scan(&kind, &total, &used, &mfrID, &supplier, &partyCode)
	if errors.Is(err, pgx.ErrNoRows) {
		return res, ErrUnknownInvoice
	}
	if err != nil {
		return res, err
	}
	amount := float64(int64((total-used)*100+0.5)) / 100

	// a queued cheque for this bill still waiting for its number
	var queuedID int64
	var queuedAmt float64
	err = tx.QueryRow(ctx, `
		SELECT p.id, p.amount::float8 FROM supplier_payment_invoices a JOIN supplier_payments p ON p.id = a.payment_id
		WHERE a.invoice_key = $1 AND p.status = 'queued' AND COALESCE(btrim(p.cheque_no), '') = ''
		ORDER BY p.id LIMIT 1 FOR UPDATE OF p`, invoiceKey).Scan(&queuedID, &queuedAmt)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return res, err
	}
	if kind != "invoice" || (queuedID == 0 && amount <= 0.5) {
		return res, ErrBillPaid
	}

	// the same leaf can't be used twice on a live payment: pass over used ones
	var skipped []string
	for {
		var clash bool
		if err := tx.QueryRow(ctx, `
			SELECT EXISTS (SELECT 1 FROM supplier_payments
			               WHERE method = 'cheque' AND status <> 'cancelled' AND btrim(cheque_no) = $1
			                 AND COALESCE(bank, '') = $2)`, no, bank).Scan(&clash); err != nil {
			return res, err
		}
		if !clash {
			break
		}
		if len(skipped) >= maxSkip {
			return BillChequeResult{ChequeNo: no, Bank: bank}, ErrChequeUsed
		}
		skipped = append(skipped, no)
		no, _ = NextChequeNo(no)
	}
	next, _ := NextChequeNo(no)

	if queuedID != 0 {
		if _, err := tx.Exec(ctx, `
			UPDATE supplier_payments SET cheque_no = $2, bank = NULLIF($3, ''), updated_at = NOW(),
			       payment_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
			WHERE id = $1`, queuedID, no, bank); err != nil {
			return res, err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO supplier_payment_events (payment_id, kind, note, actor_id) VALUES ($1, 'edited', 'Numbered ' || $2 || ' from the bill list', $3)`, queuedID, no, actor); err != nil {
			return res, err
		}
		if _, err := tx.Exec(ctx, `UPDATE supplier_payment_settings SET value = $2, updated_at = NOW() WHERE key = $1`, BillChequeNextKey, next); err != nil {
			return res, err
		}
		if err := tx.Commit(ctx); err != nil {
			return res, err
		}
		return BillChequeResult{PaymentID: queuedID, ChequeNo: no, Bank: bank, Payee: supplier, Amount: queuedAmt, NextNo: next, Skipped: skipped, Numbered: true}, nil
	}

	var id int64
	err = tx.QueryRow(ctx, `
		INSERT INTO supplier_payments (method, bank, cheque_no, payment_date, payee, manufacturer_id, amount, status, source, created_by, marg_party_code, queue_order)
		VALUES ('cheque', NULLIF($1, ''), $2, (NOW() AT TIME ZONE 'Asia/Kolkata')::date, $3, $4, $5, 'queued', 'app', $6, $7,
		        (SELECT COALESCE(MAX(queue_order), 0) + 1 FROM supplier_payments WHERE status = 'queued'))
		RETURNING id`, bank, no, supplier, mfrID, amount, actor, partyCode).Scan(&id)
	if err != nil {
		return res, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO supplier_payment_invoices (payment_id, invoice_key, amount) VALUES ($1, $2, $3)`, id, invoiceKey, amount); err != nil {
		return res, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO supplier_payment_events (payment_id, kind, status, note, actor_id) VALUES ($1, 'created', 'queued', 'Queued for printing from the bill list', $2)`, id, actor); err != nil {
		return res, err
	}
	if _, err := tx.Exec(ctx, `UPDATE supplier_payment_settings SET value = $2, updated_at = NOW() WHERE key = $1`, BillChequeNextKey, next); err != nil {
		return res, err
	}
	if err := tx.Commit(ctx); err != nil {
		return res, err
	}
	return BillChequeResult{PaymentID: id, ChequeNo: no, Bank: bank, Payee: supplier, Amount: amount, NextNo: next, Skipped: skipped}, nil
}
