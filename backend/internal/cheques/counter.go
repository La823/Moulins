package cheques

// The cheque book counter (register settings bill_cheque_next and
// bill_cheque_bank): the one place cheque numbers come from. Every cheque
// put in the print queue takes the next free number as it is queued — from
// the bill list, the payment schedule or the cheque writer — and a cheque
// printed or recorded with a number typed by hand moves the counter past it.

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
)

// takeChequeNo gives out the next free cheque number in tx and moves the
// counter on. The counter row stays locked until tx ends, so two cheques
// queued at once get two numbers. Numbers already on a live cheque of the
// counter's bank are passed over (returned in skipped).
func takeChequeNo(ctx context.Context, tx pgx.Tx) (no, bank string, skipped []string, err error) {
	err = tx.QueryRow(ctx, `SELECT value FROM supplier_payment_settings WHERE key = $1 FOR UPDATE`, BillChequeNextKey).Scan(&no)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && strings.TrimSpace(no) == "") {
		return "", "", nil, ErrNoNextCheque
	}
	if err != nil {
		return "", "", nil, err
	}
	no = strings.TrimSpace(no)
	if _, err := NextChequeNo(no); err != nil {
		return "", "", nil, ErrNoNextCheque
	}
	_ = tx.QueryRow(ctx, `SELECT value FROM supplier_payment_settings WHERE key = $1`, BillChequeBankKey).Scan(&bank)
	bank = strings.TrimSpace(bank)

	// the same leaf can't be used twice on a live payment: pass over used ones
	for {
		var clash bool
		if err := tx.QueryRow(ctx, `
			SELECT EXISTS (SELECT 1 FROM supplier_payments
			               WHERE method = 'cheque' AND status <> 'cancelled' AND btrim(cheque_no) = $1
			                 AND COALESCE(bank, '') = $2)`, no, bank).Scan(&clash); err != nil {
			return "", "", nil, err
		}
		if !clash {
			break
		}
		if len(skipped) >= maxSkip {
			return no, bank, skipped, ErrChequeUsed
		}
		skipped = append(skipped, no)
		no, _ = NextChequeNo(no)
	}
	next, _ := NextChequeNo(no)
	if _, err := tx.Exec(ctx, `UPDATE supplier_payment_settings SET value = $2, updated_at = NOW() WHERE key = $1`, BillChequeNextKey, next); err != nil {
		return "", "", nil, err
	}
	return no, bank, skipped, nil
}

// passCounter moves the counter past numbers just used by hand (typed in the
// writer, or given at printing), when it points at one of them — so the next
// queued cheque doesn't start on a leaf already written.
func passCounter(ctx context.Context, tx pgx.Tx, nos ...string) error {
	used := map[string]bool{}
	for _, n := range nos {
		if n = strings.TrimSpace(n); n != "" {
			used[n] = true
		}
	}
	if len(used) == 0 {
		return nil
	}
	var cur string
	err := tx.QueryRow(ctx, `SELECT value FROM supplier_payment_settings WHERE key = $1 FOR UPDATE`, BillChequeNextKey).Scan(&cur)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	n := strings.TrimSpace(cur)
	if !used[n] {
		return nil
	}
	for i := 0; i <= len(used) && used[n]; i++ {
		if n, err = NextChequeNo(n); err != nil {
			return nil // the counter isn't a number: left for the page to flag
		}
	}
	_, err = tx.Exec(ctx, `UPDATE supplier_payment_settings SET value = $2, updated_at = NOW() WHERE key = $1`, BillChequeNextKey, n)
	return err
}
