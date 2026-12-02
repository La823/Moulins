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
	// the bill's debit notes take it to nothing: no cheque to make
	ErrNotesCoverBill = errors.New("debit notes cover the bill")
	// Marg's balance for the supplier leaves nothing on this bill
	ErrNothingOwed = errors.New("nothing owed on this bill by Marg")
	ErrChequeUsed  = errors.New("cheque number already used")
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
	Date      string   `json:"date"` // the cheque's date: the bill's due date, or today if it has passed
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
// The cheque is post-dated to the bill's due date (bill date + the
// supplier's credit days, 60 by default), or dated today once that has passed.
// amount > 0 sets the cheque's amount (what Marg says is owed on the bill)
// instead of what our own records leave on it.
func MakeBillCheque(ctx context.Context, db *pgxpool.Pool, invoiceKey string, amountOverride float64, actor *uuid.UUID) (BillChequeResult, error) {
	var res BillChequeResult
	// no amount given: what Marg says is left to pay on the bill (when Marg
	// has the supplier's balance)
	if amountOverride <= 0 {
		var inv Invoice
		err := db.QueryRow(ctx, `SELECT i.kind, i.party_code, m.id FROM v_purchase_invoices i `+invSupplierSQL+` WHERE i.invoice_key = $1`, invoiceKey).
			Scan(&inv.Kind, &inv.PartyCode, &inv.ManufacturerID)
		if errors.Is(err, pgx.ErrNoRows) {
			return res, ErrUnknownInvoice
		}
		if err != nil {
			return res, err
		}
		if k := BillKey(&inv); k != "" {
			mo, err := GetMargOwe(ctx, db, k)
			if err != nil {
				return res, err
			}
			if mo.Known(k) {
				toPay := 0.0
				if b := mo.Bills[invoiceKey]; b != nil {
					toPay = b.ToPay
				}
				// a bill already on a queued cheque still gets its number below
				var queued bool
				_ = db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM supplier_payment_invoices a JOIN supplier_payments p ON p.id = a.payment_id
					WHERE a.invoice_key = $1 AND p.status = 'queued' AND COALESCE(btrim(p.cheque_no), '') = '')`, invoiceKey).Scan(&queued)
				if toPay <= 0.5 && !queued {
					return res, ErrNothingOwed
				}
				amountOverride = toPay
			}
		}
	}
	defer ForgetOwe()
	tx, err := db.Begin(ctx)
	if err != nil {
		return res, err
	}
	defer tx.Rollback(ctx)

	// the bill: who it is from and what is left to pay
	var (
		kind      string
		total     float64
		used      float64
		mfrID     *uuid.UUID
		supplier  string
		partyCode *string
		chqDate   string // the bill's due date (bill date + credit days), or today when that has passed
	)
	err = tx.QueryRow(ctx, `
		SELECT i.kind, i.total::float8, `+usedSQL+`::float8, m.id, `+supplierNameSQL+`, i.party_code,
		       to_char(GREATEST((NOW() AT TIME ZONE 'Asia/Kolkata')::date, i.bill_date + `+creditDaysSQL+`), 'YYYY-MM-DD')
		FROM v_purchase_invoices i `+invSupplierSQL+`
		WHERE i.invoice_key = $1`, invoiceKey).Scan(&kind, &total, &used, &mfrID, &supplier, &partyCode, &chqDate)
	if errors.Is(err, pgx.ErrNoRows) {
		return res, ErrUnknownInvoice
	}
	if err != nil {
		return res, err
	}
	amount := float64(int64((total-used)*100+0.5)) / 100

	// debit notes made in the app against this bill and not used yet come off
	// the cheque (each linked to it as a negative line, as Marg's notes are)
	type openNote struct {
		key string
		amt float64
	}
	var notes []openNote
	var notesTotal float64
	nrows, err := tx.Query(ctx, `
		SELECT 'app:' || n.id, (n.amount - COALESCE((SELECT ABS(SUM(a.amount)) FROM supplier_payment_invoices a
			JOIN supplier_payments sp ON sp.id = a.payment_id WHERE a.invoice_key = 'app:' || n.id AND sp.status <> 'cancelled'), 0))::float8
		FROM app_debit_notes n WHERE n.against_invoice_key = $1 AND n.status = 'open' ORDER BY n.id`, invoiceKey)
	if err != nil {
		return res, err
	}
	for nrows.Next() {
		var n openNote
		if err := nrows.Scan(&n.key, &n.amt); err != nil {
			nrows.Close()
			return res, err
		}
		if n.amt > 0.005 {
			notes = append(notes, n)
			notesTotal += n.amt
		}
	}
	nrows.Close()
	if err := nrows.Err(); err != nil {
		return res, err
	}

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
	if amountOverride > 0.5 && queuedID == 0 {
		// the cheque pays what is owed; the bill's link is that plus its
		// notes (no more than the bill)
		amount = float64(int64((amountOverride+notesTotal)*100+0.5)) / 100
		if amount > total {
			amount = total
		}
	} else if queuedID == 0 && amount-notesTotal <= 0.5 {
		return res, ErrNotesCoverBill
	}

	no, bank, skipped, err := takeChequeNo(ctx, tx)
	if errors.Is(err, ErrChequeUsed) {
		return BillChequeResult{ChequeNo: no, Bank: bank}, err
	}
	if err != nil {
		return res, err
	}
	next, _ := NextChequeNo(no)

	if queuedID != 0 {
		if _, err := tx.Exec(ctx, `
			UPDATE supplier_payments SET cheque_no = $2, bank = NULLIF($3, ''), updated_at = NOW(),
			       payment_date = $4::date
			WHERE id = $1`, queuedID, no, bank, chqDate); err != nil {
			return res, err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO supplier_payment_events (payment_id, kind, note, actor_id) VALUES ($1, 'edited', 'Numbered ' || $2 || ' from the bill list', $3)`, queuedID, no, actor); err != nil {
			return res, err
		}
		if err := tx.Commit(ctx); err != nil {
			return res, err
		}
		return BillChequeResult{PaymentID: queuedID, ChequeNo: no, Bank: bank, Payee: supplier, Amount: queuedAmt, Date: chqDate, NextNo: next, Skipped: skipped, Numbered: true}, nil
	}

	cheque := float64(int64((amount-notesTotal)*100+0.5)) / 100
	var id int64
	err = tx.QueryRow(ctx, `
		INSERT INTO supplier_payments (method, bank, cheque_no, payment_date, payee, manufacturer_id, amount, status, source, created_by, marg_party_code, queue_order)
		VALUES ('cheque', NULLIF($1, ''), $2, $8::date, $3, $4, $5, 'queued', 'app', $6, $7,
		        (SELECT COALESCE(MAX(queue_order), 0) + 1 FROM supplier_payments WHERE status = 'queued'))
		RETURNING id`, bank, no, supplier, mfrID, cheque, actor, partyCode, chqDate).Scan(&id)
	if err != nil {
		return res, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO supplier_payment_invoices (payment_id, invoice_key, amount) VALUES ($1, $2, $3)`, id, invoiceKey, amount); err != nil {
		return res, err
	}
	for _, n := range notes {
		if _, err := tx.Exec(ctx, `INSERT INTO supplier_payment_invoices (payment_id, invoice_key, amount) VALUES ($1, $2, $3)`, id, n.key, -n.amt); err != nil {
			return res, err
		}
	}
	amount = cheque
	if _, err := tx.Exec(ctx, `INSERT INTO supplier_payment_events (payment_id, kind, status, note, actor_id) VALUES ($1, 'created', 'queued', 'Queued for printing from the bill list', $2)`, id, actor); err != nil {
		return res, err
	}
	if err := tx.Commit(ctx); err != nil {
		return res, err
	}
	return BillChequeResult{PaymentID: id, ChequeNo: no, Bank: bank, Payee: supplier, Amount: amount, Date: chqDate, NextNo: next, Skipped: skipped}, nil
}
