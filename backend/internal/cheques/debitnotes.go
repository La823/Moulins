package cheques

// Remarks on purchase bills, debit notes made in the app, and one supplier's
// whole picture for the register's side panel (migration 203).
//
// An app debit note counts at once: v_purchase_invoices lists it (key
// "app:<id>") while open, so dues and the summary take it off what is owed.
// Raised against a bill, it also comes off that bill's cheque — the queued
// cheque if there is one, else the cheque "+ Cheque" makes next. When the
// accountant enters it in Marg it is linked to Marg's note: its cheque links
// move to Marg's note and it drops out of the view, so it never counts twice.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNotABill       = errors.New("not a purchase bill")
	ErrNoteTooBig     = errors.New("the debit note is more than the bill")
	ErrUnknownNote    = errors.New("unknown debit note")
	ErrNoteNotOpen    = errors.New("the debit note is not open")
	ErrNoteOnCheque   = errors.New("the debit note is on a cheque already printed")
	ErrMargNoteWrong  = errors.New("that is not one of this supplier's Marg debit notes")
	ErrMargNoteLinked = errors.New("that Marg debit note is already linked to another note")
)

func round2(v float64) float64 { return math.Round(v*100) / 100 }

// ---- remarks ---------------------------------------------------------------

// Remark is a note left on a bill.
type Remark struct {
	ID        int64  `json:"id"`
	Note      string `json:"note"`
	By        string `json:"by"`
	CreatedAt string `json:"created_at"`
}

func AddBillRemark(ctx context.Context, db *pgxpool.Pool, invoiceKey, note string, actor *uuid.UUID) (Remark, error) {
	var r Remark
	err := db.QueryRow(ctx, `
		WITH ins AS (
			INSERT INTO purchase_bill_remarks (invoice_key, note, created_by) VALUES ($1, $2, $3)
			RETURNING id, note, created_by, created_at)
		SELECT ins.id, ins.note, COALESCE(u.username, ''), to_char(ins.created_at, 'YYYY-MM-DD"T"HH24:MI:SSOF')
		FROM ins LEFT JOIN users u ON u.id = ins.created_by`, invoiceKey, note, actor).
		Scan(&r.ID, &r.Note, &r.By, &r.CreatedAt)
	return r, err
}

func DeleteBillRemark(ctx context.Context, db *pgxpool.Pool, id int64) error {
	_, err := db.Exec(ctx, `DELETE FROM purchase_bill_remarks WHERE id = $1`, id)
	return err
}

// remarksFor: the remarks on these bills, oldest first, by bill.
func remarksFor(ctx context.Context, db *pgxpool.Pool, keys []string) (map[string][]Remark, error) {
	out := map[string][]Remark{}
	if len(keys) == 0 {
		return out, nil
	}
	rows, err := db.Query(ctx, `
		SELECT r.invoice_key, r.id, r.note, COALESCE(u.username, ''), to_char(r.created_at, 'YYYY-MM-DD"T"HH24:MI:SSOF')
		FROM purchase_bill_remarks r LEFT JOIN users u ON u.id = r.created_by
		WHERE r.invoice_key = ANY($1) ORDER BY r.created_at, r.id`, keys)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var k string
		var r Remark
		if err := rows.Scan(&k, &r.ID, &r.Note, &r.By, &r.CreatedAt); err != nil {
			return nil, err
		}
		out[k] = append(out[k], r)
	}
	return out, rows.Err()
}

// ---- app debit notes ---------------------------------------------------------

// AppNote is a debit note made in the app.
type AppNote struct {
	ID             int64   `json:"id"`
	Key            string  `json:"invoice_key"` // "app:<id>"
	PartyCode      string  `json:"party_code"`
	AgainstKey     *string `json:"against_invoice_key"`
	AgainstLabel   *string `json:"against_label"` // the bill's no.
	NoteDate       string  `json:"note_date"`
	Amount         float64 `json:"amount"`
	Used           float64 `json:"used"` // taken off cheques
	Reason         string  `json:"reason"`
	Status         string  `json:"status"` // open | in_marg | cancelled
	MargInvoiceKey *string `json:"marg_invoice_key"`
	MargNo         *string `json:"marg_no"` // the Marg note's no., once linked
	By             string  `json:"by"`
	CreatedAt      string  `json:"created_at"`
	Supplier       string  `json:"supplier"`     // the manufacturer, else the Marg party's name
	SupplierKey    string  `json:"supplier_key"` // m:<id> or p:<party>
}

const appNoteColumns = `
	n.id, 'app:' || n.id, n.party_code, n.against_invoice_key,
	(SELECT COALESCE(b.supplier_bill_no, b.marg_no) FROM v_purchase_invoices b WHERE b.invoice_key = n.against_invoice_key),
	to_char(n.note_date, 'YYYY-MM-DD'), n.amount::float8,
	COALESCE((SELECT ABS(SUM(a.amount)) FROM supplier_payment_invoices a JOIN supplier_payments sp ON sp.id = a.payment_id
		WHERE a.invoice_key = 'app:' || n.id AND sp.status <> 'cancelled'), 0)::float8,
	n.reason, n.status, n.marg_invoice_key,
	(SELECT b.marg_no FROM v_purchase_invoices b WHERE b.invoice_key = n.marg_invoice_key),
	COALESCE(u.username, ''), to_char(n.created_at, 'YYYY-MM-DD"T"HH24:MI:SSOF'),
	COALESCE((SELECT m.name FROM manufacturer_marg_parties mp JOIN manufacturers m ON m.id = mp.manufacturer_id WHERE mp.party_code = n.party_code LIMIT 1),
		(SELECT trim(COALESCE(NULLIF(l.short_name, ''), l.name)) FROM marg_ede_ledger l WHERE l.party_code = n.party_code), n.party_code),
	COALESCE((SELECT 'm:' || mp.manufacturer_id FROM manufacturer_marg_parties mp WHERE mp.party_code = n.party_code LIMIT 1), 'p:' || n.party_code)`

func scanAppNotes(rows pgx.Rows) ([]AppNote, error) {
	defer rows.Close()
	out := []AppNote{}
	for rows.Next() {
		var n AppNote
		if err := rows.Scan(&n.ID, &n.Key, &n.PartyCode, &n.AgainstKey, &n.AgainstLabel, &n.NoteDate, &n.Amount, &n.Used,
			&n.Reason, &n.Status, &n.MargInvoiceKey, &n.MargNo, &n.By, &n.CreatedAt, &n.Supplier, &n.SupplierKey); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

// notesAgainst: the open and linked (not cancelled) app notes on these bills.
func notesAgainst(ctx context.Context, db *pgxpool.Pool, keys []string) (map[string][]AppNote, error) {
	out := map[string][]AppNote{}
	if len(keys) == 0 {
		return out, nil
	}
	rows, err := db.Query(ctx, `SELECT `+appNoteColumns+` FROM app_debit_notes n LEFT JOIN users u ON u.id = n.created_by
		WHERE n.against_invoice_key = ANY($1) AND n.status <> 'cancelled' ORDER BY n.id`, keys)
	if err != nil {
		return nil, err
	}
	list, err := scanAppNotes(rows)
	if err != nil {
		return nil, err
	}
	for _, n := range list {
		out[*n.AgainstKey] = append(out[*n.AgainstKey], n)
	}
	return out, nil
}

// NoteInput is a new debit note: against a bill (InvoiceKey), or a supplier
// in general (PartyCode).
type NoteInput struct {
	InvoiceKey string  `json:"invoice_key"`
	PartyCode  string  `json:"party_code"`
	Amount     float64 `json:"amount"`
	Reason     string  `json:"reason"`
	Date       string  `json:"date"` // YYYY-MM-DD; today when empty
}

// NoteResult says what the new note did to a cheque.
type NoteResult struct {
	Note         AppNote  `json:"note"`
	ChequeID     *int64   `json:"cheque_id,omitempty"` // the queued cheque it came off
	ChequeNo     *string  `json:"cheque_no,omitempty"`
	ChequeAmount *float64 `json:"cheque_amount,omitempty"` // that cheque's new amount
	// a printed or handed-over cheque already pays the bill: the note waits
	// for the supplier's next cheque
	OnNextCheque bool `json:"on_next_cheque"`
}

func CreateDebitNote(ctx context.Context, db *pgxpool.Pool, in NoteInput, actor *uuid.UUID) (NoteResult, error) {
	defer ForgetOwe() // what is owed may have changed
	var res NoteResult
	in.Amount = round2(in.Amount)
	tx, err := db.Begin(ctx)
	if err != nil {
		return res, err
	}
	defer tx.Rollback(ctx)

	var against *string
	party := strings.TrimSpace(in.PartyCode)
	if k := strings.TrimSpace(in.InvoiceKey); k != "" {
		var kind string
		var total float64
		var pc *string
		err := tx.QueryRow(ctx, `SELECT i.kind, i.total::float8, i.party_code FROM v_purchase_invoices i WHERE i.invoice_key = $1`, k).Scan(&kind, &total, &pc)
		if errors.Is(err, pgx.ErrNoRows) {
			return res, ErrUnknownInvoice
		}
		if err != nil {
			return res, err
		}
		if kind != "invoice" || pc == nil {
			return res, ErrNotABill
		}
		// with the bill's other open notes, no more than the bill
		var others float64
		_ = tx.QueryRow(ctx, `SELECT COALESCE(SUM(amount), 0)::float8 FROM app_debit_notes WHERE against_invoice_key = $1 AND status <> 'cancelled'`, k).Scan(&others)
		if in.Amount+others > total+0.5 {
			return res, ErrNoteTooBig
		}
		against, party = &k, *pc
	}
	if party == "" {
		return res, ErrUnknownInvoice
	}
	var date any
	if in.Date != "" {
		date = in.Date
	}
	var id int64
	if err := tx.QueryRow(ctx, `
		INSERT INTO app_debit_notes (party_code, against_invoice_key, note_date, amount, reason, created_by)
		VALUES ($1, $2, COALESCE($3::date, (NOW() AT TIME ZONE 'Asia/Kolkata')::date), $4, $5, $6) RETURNING id`,
		party, against, date, in.Amount, strings.TrimSpace(in.Reason), actor).Scan(&id); err != nil {
		return res, err
	}
	key := fmt.Sprintf("app:%d", id)

	// against a bill on a cheque still in the queue: take it off that cheque
	if against != nil {
		var pid int64
		var amt float64
		var no *string
		err := tx.QueryRow(ctx, `
			SELECT p.id, p.amount::float8, NULLIF(btrim(p.cheque_no), '') FROM supplier_payment_invoices a JOIN supplier_payments p ON p.id = a.payment_id
			WHERE a.invoice_key = $1 AND p.status = 'queued' ORDER BY p.id LIMIT 1 FOR UPDATE OF p`, *against).Scan(&pid, &amt, &no)
		switch {
		case err == nil && amt-in.Amount > 0.5:
			newAmt := round2(amt - in.Amount)
			if _, err := tx.Exec(ctx, `UPDATE supplier_payments SET amount = $2, updated_at = NOW() WHERE id = $1`, pid, newAmt); err != nil {
				return res, err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO supplier_payment_invoices (payment_id, invoice_key, amount) VALUES ($1, $2, $3)`, pid, key, -in.Amount); err != nil {
				return res, err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO supplier_payment_events (payment_id, kind, note, actor_id) VALUES ($1, 'edited', $2, $3)`,
				pid, fmt.Sprintf("Debit note of ₹%.2f taken off (%s): ₹%.2f → ₹%.2f", in.Amount, strings.TrimSpace(in.Reason), amt, newAmt), actor); err != nil {
				return res, err
			}
			res.ChequeID, res.ChequeNo, res.ChequeAmount = &pid, no, &newAmt
		case err == nil:
			res.OnNextCheque = true // it would leave the queued cheque at nothing
		case !errors.Is(err, pgx.ErrNoRows):
			return res, err
		default:
			// no queued cheque: is the bill already paid by one past the queue?
			var paid bool
			_ = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM supplier_payment_invoices a JOIN supplier_payments p ON p.id = a.payment_id
				WHERE a.invoice_key = $1 AND p.status NOT IN ('cancelled', 'queued'))`, *against).Scan(&paid)
			res.OnNextCheque = paid
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return res, err
	}
	n, err := GetAppNote(ctx, db, id)
	res.Note = n
	return res, err
}

func GetAppNote(ctx context.Context, db *pgxpool.Pool, id int64) (AppNote, error) {
	rows, err := db.Query(ctx, `SELECT `+appNoteColumns+` FROM app_debit_notes n LEFT JOIN users u ON u.id = n.created_by WHERE n.id = $1`, id)
	if err != nil {
		return AppNote{}, err
	}
	list, err := scanAppNotes(rows)
	if err != nil {
		return AppNote{}, err
	}
	if len(list) == 0 {
		return AppNote{}, ErrUnknownNote
	}
	return list[0], nil
}

// CancelDebitNote drops an open note. What it took off a cheque still in the
// queue goes back on; a cheque already printed can't be changed, so a note on
// one can't be cancelled (cancel or edit the cheque first).
func CancelDebitNote(ctx context.Context, db *pgxpool.Pool, id int64, actor *uuid.UUID) error {
	defer ForgetOwe() // what is owed may have changed
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var status string
	if err := tx.QueryRow(ctx, `SELECT status FROM app_debit_notes WHERE id = $1 FOR UPDATE`, id).Scan(&status); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrUnknownNote
		}
		return err
	}
	if status != "open" {
		return ErrNoteNotOpen
	}
	key := fmt.Sprintf("app:%d", id)
	var printed bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM supplier_payment_invoices a JOIN supplier_payments p ON p.id = a.payment_id
		WHERE a.invoice_key = $1 AND p.status NOT IN ('cancelled', 'queued'))`, key).Scan(&printed); err != nil {
		return err
	}
	if printed {
		return ErrNoteOnCheque
	}
	// give back what it took off queued cheques
	rows, err := tx.Query(ctx, `SELECT a.payment_id, ABS(a.amount)::float8 FROM supplier_payment_invoices a JOIN supplier_payments p ON p.id = a.payment_id
		WHERE a.invoice_key = $1 AND p.status = 'queued'`, key)
	if err != nil {
		return err
	}
	type back struct {
		id  int64
		amt float64
	}
	var backs []back
	for rows.Next() {
		var b back
		if err := rows.Scan(&b.id, &b.amt); err != nil {
			rows.Close()
			return err
		}
		backs = append(backs, b)
	}
	rows.Close()
	for _, b := range backs {
		if _, err := tx.Exec(ctx, `UPDATE supplier_payments SET amount = amount + $2, updated_at = NOW() WHERE id = $1`, b.id, b.amt); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO supplier_payment_events (payment_id, kind, note, actor_id) VALUES ($1, 'edited', $2, $3)`,
			b.id, fmt.Sprintf("Debit note of ₹%.2f cancelled: put back on the cheque", b.amt), actor); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM supplier_payment_invoices a USING supplier_payments p WHERE p.id = a.payment_id AND a.invoice_key = $1 AND p.status IN ('queued', 'cancelled')`, key); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE app_debit_notes SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// LinkDebitNote marks an app note as entered in Marg, as Marg's debit note
// margKey (same supplier). Its cheque links move to Marg's note, and it
// leaves the view: from now on Marg's note is the one that counts.
func LinkDebitNote(ctx context.Context, db *pgxpool.Pool, id int64, margKey string) error {
	defer ForgetOwe() // what is owed may have changed
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var status, party string
	if err := tx.QueryRow(ctx, `SELECT status, party_code FROM app_debit_notes WHERE id = $1 FOR UPDATE`, id).Scan(&status, &party); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrUnknownNote
		}
		return err
	}
	if status != "open" {
		return ErrNoteNotOpen
	}
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM v_purchase_invoices i WHERE i.invoice_key = $1 AND i.kind = 'debit_note' AND i.source <> 'app'
		AND (i.party_code = $2 OR EXISTS (SELECT 1 FROM manufacturer_marg_parties a JOIN manufacturer_marg_parties b ON b.manufacturer_id = a.manufacturer_id
			WHERE a.party_code = $2 AND b.party_code = i.party_code)))`, margKey, party).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return ErrMargNoteWrong
	}
	var taken bool
	_ = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM app_debit_notes WHERE marg_invoice_key = $1 AND status = 'in_marg')`, margKey).Scan(&taken)
	if taken {
		return ErrMargNoteLinked
	}
	key := fmt.Sprintf("app:%d", id)
	// a cheque linked to both: add the app note's amount onto the Marg note's link
	if _, err := tx.Exec(ctx, `
		UPDATE supplier_payment_invoices m SET amount = m.amount + a.amount
		FROM supplier_payment_invoices a
		WHERE a.invoice_key = $1 AND m.invoice_key = $2 AND m.payment_id = a.payment_id`, key, margKey); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM supplier_payment_invoices a WHERE a.invoice_key = $1
		AND EXISTS (SELECT 1 FROM supplier_payment_invoices m WHERE m.payment_id = a.payment_id AND m.invoice_key = $2)`, key, margKey); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE supplier_payment_invoices SET invoice_key = $2 WHERE invoice_key = $1`, key, margKey); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE app_debit_notes SET status = 'in_marg', marg_invoice_key = $2, updated_at = NOW() WHERE id = $1`, id, margKey); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// ---- one supplier, for the side panel ------------------------------------------

// SupplierBill is a bill (or Marg debit note) in the side panel.
type SupplierBill struct {
	Invoice
	Payments   json.RawMessage `json:"payments"`
	Remarks    []Remark        `json:"remarks"`
	DebitNotes []AppNote       `json:"debit_notes"`
	LinkedApp  *int64          `json:"linked_app_note,omitempty"` // a Marg note: the app note it is
}

// SupplierPanel is one supplier's whole picture: who they are, what is owed,
// the bills, Marg's debit notes and the ones made here.
type SupplierPanel struct {
	Key            string         `json:"key"`
	Name           string         `json:"name"`
	Code           *string        `json:"code"`
	ManufacturerID *uuid.UUID     `json:"manufacturer_id"`
	PartyCodes     []string       `json:"party_codes"`
	CreditDays     *int           `json:"credit_days"`
	CreditDefault  bool           `json:"credit_default"`
	ToPay          float64        `json:"to_pay"`     // open bills
	NotesOpen      float64        `json:"notes_open"` // debit notes not yet taken off a cheque
	Overdue        float64        `json:"overdue"`    // open bills past their due date
	InQueue        float64        `json:"in_queue"`   // cheques waiting to be printed
	Bills          []SupplierBill `json:"bills"`      // newest first, the last 12 months
	MargNotes      []SupplierBill `json:"marg_notes"` // Marg's debit notes, the last 12 months
	AppNotes       []AppNote      `json:"app_notes"`  // made here, every one
}

// GetSupplierPanel: key is "m:<manufacturer id>" or "p:<party code>".
func GetSupplierPanel(ctx context.Context, db *pgxpool.Pool, key string) (SupplierPanel, error) {
	p := SupplierPanel{Key: key, PartyCodes: []string{}, Bills: []SupplierBill{}, MargNotes: []SupplierBill{}, AppNotes: []AppNote{}}
	if strings.HasPrefix(key, "m:") {
		id, err := uuid.Parse(strings.TrimPrefix(key, "m:"))
		if err != nil {
			return p, ErrUnknownInvoice
		}
		p.ManufacturerID = &id
		if err := db.QueryRow(ctx, `SELECT m.name, m.code, m.credit_days, `+creditDaysFallbackSQL+`, m.credit_days IS NULL,
			COALESCE((SELECT array_agg(party_code ORDER BY party_code) FROM manufacturer_marg_parties WHERE manufacturer_id = m.id), '{}')
			FROM manufacturers m WHERE m.id = $1`, id).Scan(&p.Name, &p.Code, new(*int), &p.CreditDays, &p.CreditDefault, &p.PartyCodes); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return p, ErrUnknownInvoice
			}
			return p, err
		}
	} else {
		code := strings.TrimPrefix(key, "p:")
		p.PartyCodes = []string{code}
		p.Name = code
		_ = db.QueryRow(ctx, `SELECT trim(COALESCE(NULLIF(short_name, ''), name)) FROM marg_ede_ledger WHERE party_code = $1`, code).Scan(&p.Name)
		_ = db.QueryRow(ctx, creditDaysFallbackSQLAlone).Scan(&p.CreditDays)
		p.CreditDefault = true
	}

	rows, err := db.Query(ctx, `
		SELECT `+invoiceColumns+`,
			COALESCE((SELECT json_agg(json_build_object('id', sp.id, 'method', sp.method, 'cheque_no', sp.cheque_no, 'bank', sp.bank,
				'date', to_char(sp.payment_date, 'YYYY-MM-DD'), 'status', sp.status, 'amount', ABS(a.amount)) ORDER BY sp.id)
				FROM supplier_payment_invoices a JOIN supplier_payments sp ON sp.id = a.payment_id
				WHERE a.invoice_key = i.invoice_key AND sp.status <> 'cancelled' AND sp.source <> 'import'), '[]'::json),
			(SELECT n.id FROM app_debit_notes n WHERE n.marg_invoice_key = i.invoice_key AND n.status = 'in_marg' LIMIT 1)
		FROM v_purchase_invoices i `+invSupplierSQL+`
		WHERE `+billKeySQL+` = $1 AND i.source <> 'app'
		  AND (i.bill_date >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - 365 OR i.total - `+usedSQL+` > 0.5)
		ORDER BY i.bill_date DESC, i.invoice_key DESC
		LIMIT 500`, key)
	if err != nil {
		return p, err
	}
	var keys []string
	today := todayIST()
	for rows.Next() {
		var b SupplierBill
		v := &b.Invoice
		if err := rows.Scan(&v.InvoiceKey, &v.Kind, &v.Source, &v.PartyCode, &v.MargNo, &v.SupplierBillNo, &v.BillDate,
			&v.Total, &v.Used, &v.ManufacturerID, &v.ManufacturerCode, &v.Supplier, &v.CreditDays, &v.CreditDefault, &v.DueOn,
			&b.Payments, &b.LinkedApp); err != nil {
			rows.Close()
			return p, err
		}
		v.Remaining = v.Total - v.Used
		b.Remarks, b.DebitNotes = []Remark{}, []AppNote{}
		if v.Kind == "debit_note" {
			p.MargNotes = append(p.MargNotes, b)
			if v.Remaining > 0.5 {
				p.NotesOpen += v.Remaining
			}
			continue
		}
		if v.Remaining > 0.5 {
			p.ToPay += v.Remaining
			if v.DueOn != nil && *v.DueOn < today {
				p.Overdue += v.Remaining
			}
		}
		p.Bills = append(p.Bills, b)
		keys = append(keys, v.InvoiceKey)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return p, err
	}

	err = parallel(
		func() error {
			rm, err := remarksFor(ctx, db, keys)
			if err != nil {
				return err
			}
			na, err := notesAgainst(ctx, db, keys)
			if err != nil {
				return err
			}
			for i := range p.Bills {
				if r := rm[p.Bills[i].InvoiceKey]; r != nil {
					p.Bills[i].Remarks = r
				}
				if n := na[p.Bills[i].InvoiceKey]; n != nil {
					p.Bills[i].DebitNotes = n
				}
			}
			return nil
		},
		func() error {
			rows, err := db.Query(ctx, `SELECT `+appNoteColumns+` FROM app_debit_notes n LEFT JOIN users u ON u.id = n.created_by
				WHERE n.party_code = ANY($1) ORDER BY n.created_at DESC`, p.PartyCodes)
			if err != nil {
				return err
			}
			p.AppNotes, err = scanAppNotes(rows)
			return err
		},
		func() error {
			return db.QueryRow(ctx, `SELECT COALESCE(SUM(p.amount), 0)::float8 FROM supplier_payments p WHERE p.status = 'queued' AND `+payKeySQL+` = $1`, key).Scan(&p.InQueue)
		},
	)
	if err != nil {
		return p, err
	}
	for _, n := range p.AppNotes {
		if n.Status == "open" && n.Amount-n.Used > 0.5 {
			p.NotesOpen += n.Amount - n.Used
		}
	}
	// Marg has the supplier's balance: what is left on each bill comes from it
	// (as in the To pay list), and debit notes are already in it
	mo, err := GetMargOwe(ctx, db, key)
	if err != nil {
		return p, err
	}
	if mo.Known(key) {
		s := mo.Suppliers[key]
		p.ToPay, p.Overdue, p.NotesOpen = 0, 0, s.Notes
		for i := range p.Bills {
			v := &p.Bills[i].Invoice
			mo.applyOwe(v)
			p.ToPay += v.Remaining
			if v.DueOn != nil && *v.DueOn < today && v.Remaining > 0.5 {
				p.Overdue += v.Remaining
			}
		}
		p.ToPay, p.Overdue = round2(p.ToPay+s.OlderOwed), round2(p.Overdue+s.OlderOwed)
	}
	return p, nil
}

// the default credit period on its own, and with a manufacturer's (m) own first
const creditDaysFallbackSQLAlone = `SELECT COALESCE((SELECT NULLIF(value, '')::int FROM supplier_payment_settings WHERE key = '` + DefaultCreditDaysKey + `'), 75)`
const creditDaysFallbackSQL = `COALESCE(m.credit_days, (SELECT NULLIF(value, '')::int FROM supplier_payment_settings WHERE key = '` + DefaultCreditDaysKey + `'), 75)`

func todayIST() string {
	return time.Now().In(time.FixedZone("IST", 5*3600+1800)).Format("2006-01-02")
}

// ListAppNotes: every debit note made here (status "" for all), newest first —
// the "To enter in Marg" list.
func ListAppNotes(ctx context.Context, db *pgxpool.Pool, status string) ([]AppNote, error) {
	rows, err := db.Query(ctx, `SELECT `+appNoteColumns+` FROM app_debit_notes n LEFT JOIN users u ON u.id = n.created_by
		WHERE ($1 = '' OR n.status = $1) ORDER BY n.created_at DESC LIMIT 1000`, status)
	if err != nil {
		return nil, err
	}
	return scanAppNotes(rows)
}

// AutoLinkDebitNotes links each open app note to Marg's debit note once the
// accountant has entered it: the same supplier, the same amount (within a
// rupee), dated no more than a week before the app note, not linked to
// another one — and only when exactly one Marg note fits, so a guess is
// never made. Cheap when nothing is open. Returns how many it linked.
func AutoLinkDebitNotes(ctx context.Context, db *pgxpool.Pool) (int, error) {
	var open bool
	if err := db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM app_debit_notes WHERE status = 'open')`).Scan(&open); err != nil || !open {
		return 0, err
	}
	rows, err := db.Query(ctx, `
		SELECT n.id, c.keys[1]
		FROM app_debit_notes n
		JOIN LATERAL (
			SELECT array_agg(i.invoice_key) AS keys
			FROM v_purchase_invoices i
			WHERE i.kind = 'debit_note' AND i.source <> 'app'
			  AND ABS(i.total - n.amount) < 1 AND i.bill_date >= n.note_date - 7
			  AND (i.party_code = n.party_code OR i.party_code IN (
			        SELECT b.party_code FROM manufacturer_marg_parties a JOIN manufacturer_marg_parties b ON b.manufacturer_id = a.manufacturer_id
			        WHERE a.party_code = n.party_code))
			  AND NOT EXISTS (SELECT 1 FROM app_debit_notes x WHERE x.marg_invoice_key = i.invoice_key AND x.status = 'in_marg')
		) c ON true
		WHERE n.status = 'open' AND array_length(c.keys, 1) = 1
		ORDER BY n.id`)
	if err != nil {
		return 0, err
	}
	type pair struct {
		id  int64
		key string
	}
	var pairs []pair
	for rows.Next() {
		var p pair
		if err := rows.Scan(&p.id, &p.key); err != nil {
			rows.Close()
			return 0, err
		}
		pairs = append(pairs, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	n := 0
	for _, p := range pairs {
		// two app notes of the same amount can't both take one Marg note: the
		// second is refused and stays open for a person to link
		if err := LinkDebitNote(ctx, db, p.id, p.key); err == nil {
			n++
		}
	}
	return n, nil
}
