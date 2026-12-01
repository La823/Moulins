package cheques

// The cheque queue (migration 198): payments with status 'queued' — cheques
// made from the register's payment schedule or added from the cheque writer,
// in the register already, with the invoices they pay, waiting to be printed.
// Printing gives each its cheque number and marks it 'made'.

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotQueued: the payment is no longer waiting in the queue (printed,
// cancelled or removed by someone else meanwhile).
var ErrNotQueued = errors.New("not in the queue")

// Queue lists the queued cheques in print order, each with its invoices.
func Queue(ctx context.Context, db *pgxpool.Pool) ([]Payment, error) {
	rows, err := db.Query(ctx, `SELECT `+paymentColumns+paymentFrom+`
		WHERE p.status = 'queued' ORDER BY p.queue_order NULLS LAST, p.id`)
	if err != nil {
		return nil, err
	}
	out := []Payment{}
	ids := []int64{}
	for rows.Next() {
		p, err := scanPayment(rows)
		if err != nil {
			rows.Close()
			return nil, err
		}
		out = append(out, p)
		ids = append(ids, p.ID)
	}
	rows.Close()
	if err := rows.Err(); err != nil || len(ids) == 0 {
		return out, err
	}
	links, err := invoiceLinks(ctx, db, ids)
	if err != nil {
		return nil, err
	}
	for i := range out {
		out[i].Invoices = links[out[i].ID]
		if out[i].Invoices == nil {
			out[i].Invoices = []InvoiceLink{}
		}
	}
	return out, nil
}

// IsQueued says whether a payment is waiting in the queue.
func IsQueued(ctx context.Context, db *pgxpool.Pool, id int64) (bool, error) {
	var status string
	err := db.QueryRow(ctx, `SELECT status FROM supplier_payments WHERE id = $1`, id).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, ErrNotFound
	}
	return status == "queued", err
}

// HasChequeNo says whether a payment has a cheque number.
func HasChequeNo(ctx context.Context, db *pgxpool.Pool, id int64) (bool, error) {
	var has bool
	err := db.QueryRow(ctx, `SELECT COALESCE(btrim(cheque_no), '') <> '' FROM supplier_payments WHERE id = $1`, id).Scan(&has)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, ErrNotFound
	}
	return has, err
}

// PrintedCheque is one queued cheque that has been printed, and its number.
type PrintedCheque struct {
	ID       int64  `json:"id"`
	ChequeNo string `json:"cheque_no"`
}

// MarkPrinted gives each printed cheque its number and the layout it was
// printed on, and marks it made, in one transaction. It returns the ids it
// marked; one no longer queued is left alone (and not returned).
func MarkPrinted(ctx context.Context, db *pgxpool.Pool, bank string, profileID *int64, items []PrintedCheque, actor *uuid.UUID) ([]int64, error) {
	ids, nos := make([]int64, len(items)), make([]string, len(items))
	for i, it := range items {
		ids[i], nos[i] = it.ID, strings.TrimSpace(it.ChequeNo)
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `
		UPDATE supplier_payments p SET cheque_no = t.no, bank = COALESCE(NULLIF(btrim(p.bank), ''), NULLIF($3, '')), cheque_profile_id = $4, source = 'print',
		       status = 'made', status_changed_at = NOW(), updated_at = NOW(), queue_order = NULL
		FROM unnest($1::bigint[], $2::text[]) AS t(id, no)
		WHERE p.id = t.id AND p.status = 'queued'
		RETURNING p.id`, ids, nos, strings.TrimSpace(bank), profileID)
	if err != nil {
		return nil, err
	}
	done := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		done = append(done, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(done) > 0 {
		if _, err := tx.Exec(ctx, `
			INSERT INTO supplier_payment_events (payment_id, kind, status, note, actor_id)
			SELECT p.id, 'status', 'made', 'Printed as cheque ' || p.cheque_no, $2
			FROM supplier_payments p WHERE p.id = ANY($1)`, done, actor); err != nil {
			return nil, err
		}
	}
	return done, tx.Commit(ctx)
}

// ReorderQueue sets the print order: ids first to last.
func ReorderQueue(ctx context.Context, db *pgxpool.Pool, ids []int64) error {
	_, err := db.Exec(ctx, `
		UPDATE supplier_payments p SET queue_order = t.n
		FROM unnest($1::bigint[]) WITH ORDINALITY AS t(id, n)
		WHERE p.id = t.id AND p.status = 'queued'`, ids)
	return err
}

// RemoveFromQueue deletes a queued cheque (it was never printed), freeing
// the invoices it would have paid.
func RemoveFromQueue(ctx context.Context, db *pgxpool.Pool, id int64) error {
	tag, err := db.Exec(ctx, `DELETE FROM supplier_payments WHERE id = $1 AND status = 'queued'`, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		if _, err := IsQueued(ctx, db, id); err != nil {
			return err
		}
		return ErrNotQueued
	}
	return nil
}
