package cheques

// Remarks on bills, debit notes made in the app, and one supplier's side
// panel (internal/cheques/debitnotes.go).

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/cheques"
)

func decode(w http.ResponseWriter, r *http.Request, into any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(into); err != nil {
		http.Error(w, "invalid JSON body", http.StatusBadRequest)
		return false
	}
	return true
}

// POST /admin/cheques/bills/remarks — {invoice_key, note}: a remark on a bill.
func AddBillRemarkHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			InvoiceKey string `json:"invoice_key"`
			Note       string `json:"note"`
		}
		if !decode(w, r, &body) {
			return
		}
		key, note := strings.TrimSpace(body.InvoiceKey), strings.TrimSpace(body.Note)
		if key == "" || note == "" || len(note) > 2000 {
			http.Error(w, "write a remark (up to 2000 characters)", http.StatusBadRequest)
			return
		}
		rm, err := cheques.AddBillRemark(r.Context(), db, key, note, actorID(r))
		if err != nil {
			log.Printf("bill remark: %v", err)
			http.Error(w, "could not save the remark", http.StatusInternalServerError)
			return
		}
		cheques.LogActivity(r.Context(), db, cheques.LogEntry{Actor: actorID(r), Action: "bill_remark",
			SupplierKey: cheques.BillSupplierKey(r.Context(), db, key), Summary: "Remark on bill " + cheques.BillLabel(r.Context(), db, key) + ": " + note})
		writeJSON(w, rm)
	}
}

// DELETE /admin/cheques/bills/remarks/{id}
func DeleteBillRemarkHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := cheques.DeleteBillRemark(r.Context(), db, pathID(r)); err != nil {
			log.Printf("delete bill remark: %v", err)
			http.Error(w, "could not delete the remark", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

// POST /admin/cheques/debit-notes — {invoice_key | party_code, amount, reason, date}
func CreateDebitNoteHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in cheques.NoteInput
		if !decode(w, r, &in) {
			return
		}
		if in.Amount < 0.01 || in.Amount > 1e9 {
			http.Error(w, "enter the debit note's amount", http.StatusBadRequest)
			return
		}
		if strings.TrimSpace(in.Reason) == "" {
			http.Error(w, "say what the debit note is for", http.StatusBadRequest)
			return
		}
		d := strings.TrimSpace(in.Date)
		if !validDate(&d) {
			http.Error(w, "invalid date", http.StatusBadRequest)
			return
		}
		in.Date = d
		res, err := cheques.CreateDebitNote(r.Context(), db, in, actorID(r))
		switch {
		case errors.Is(err, cheques.ErrUnknownInvoice):
			http.Error(w, "that bill is no longer in Marg — reload", http.StatusNotFound)
		case errors.Is(err, cheques.ErrNotABill):
			http.Error(w, "a debit note goes against a purchase bill", http.StatusBadRequest)
		case errors.Is(err, cheques.ErrNoteTooBig):
			http.Error(w, "the debit notes on this bill would be more than the bill", http.StatusBadRequest)
		case err != nil:
			log.Printf("debit note: %v", err)
			http.Error(w, "could not save the debit note", http.StatusInternalServerError)
		default:
			sum := "Debit note made · " + res.Note.Reason
			if res.Note.AgainstLabel != nil {
				sum += " · against bill " + *res.Note.AgainstLabel
			}
			if res.ChequeNo != nil && res.ChequeAmount != nil {
				sum += fmt.Sprintf(" · taken off queued cheque #%s (now ₹%.2f)", *res.ChequeNo, *res.ChequeAmount)
			}
			amt := res.Note.Amount
			cheques.LogActivity(r.Context(), db, cheques.LogEntry{Actor: actorID(r), Action: "note_made", SupplierKey: res.Note.SupplierKey,
				PaymentID: res.ChequeID, Amount: &amt, NoteRef: res.Note.Key, Summary: sum})
			writeJSON(w, res)
		}
	}
}

// POST /admin/cheques/debit-notes/{id}/cancel
func CancelDebitNoteHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		before, _ := cheques.GetAppNote(r.Context(), db, pathID(r))
		err := cheques.CancelDebitNote(r.Context(), db, pathID(r), actorID(r))
		if err == nil {
			amt := before.Amount
			cheques.LogActivity(r.Context(), db, cheques.LogEntry{Actor: actorID(r), Action: "note_cancelled", SupplierKey: before.SupplierKey,
				Amount: &amt, NoteRef: before.Key, Summary: "Debit note cancelled · " + before.Reason})
		}
		switch {
		case errors.Is(err, cheques.ErrUnknownNote):
			http.Error(w, "no such debit note", http.StatusNotFound)
		case errors.Is(err, cheques.ErrNoteNotOpen):
			http.Error(w, "this debit note is already in Marg or cancelled", http.StatusConflict)
		case errors.Is(err, cheques.ErrNoteOnCheque):
			http.Error(w, "this debit note is on a cheque that has been printed — cancel or change that cheque first", http.StatusConflict)
		case err != nil:
			log.Printf("cancel debit note: %v", err)
			http.Error(w, "could not cancel the debit note", http.StatusInternalServerError)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	}
}

// POST /admin/cheques/debit-notes/{id}/link — {marg_invoice_key}: entered in Marg as that note.
func LinkDebitNoteHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			MargInvoiceKey string `json:"marg_invoice_key"`
		}
		if !decode(w, r, &body) {
			return
		}
		err := cheques.LinkDebitNote(r.Context(), db, pathID(r), strings.TrimSpace(body.MargInvoiceKey))
		if err == nil {
			n, _ := cheques.GetAppNote(r.Context(), db, pathID(r))
			amt := n.Amount
			sum := "Debit note linked to Marg's"
			if n.MargNo != nil {
				sum += " " + *n.MargNo
			}
			cheques.LogActivity(r.Context(), db, cheques.LogEntry{Actor: actorID(r), Action: "note_linked", SupplierKey: n.SupplierKey,
				Amount: &amt, NoteRef: n.Key, Summary: sum + " · " + n.Reason})
		}
		switch {
		case errors.Is(err, cheques.ErrUnknownNote):
			http.Error(w, "no such debit note", http.StatusNotFound)
		case errors.Is(err, cheques.ErrNoteNotOpen):
			http.Error(w, "this debit note is already in Marg or cancelled", http.StatusConflict)
		case errors.Is(err, cheques.ErrMargNoteWrong):
			http.Error(w, "that isn't one of this supplier's debit notes in Marg", http.StatusBadRequest)
		case errors.Is(err, cheques.ErrMargNoteLinked):
			http.Error(w, "that Marg debit note is already linked to another one", http.StatusConflict)
		case err != nil:
			log.Printf("link debit note: %v", err)
			http.Error(w, "could not link the debit note", http.StatusInternalServerError)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	}
}

// GET /admin/cheques/supplier?key=m:<id>|p:<party code> — the side panel.
func SupplierPanelHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key := strings.TrimSpace(r.URL.Query().Get("key"))
		if !strings.HasPrefix(key, "m:") && !strings.HasPrefix(key, "p:") {
			http.Error(w, "which supplier?", http.StatusBadRequest)
			return
		}
		autoLink(r, db)
		p, err := cheques.GetSupplierPanel(r.Context(), db, key)
		if errors.Is(err, cheques.ErrUnknownInvoice) {
			http.Error(w, "no such supplier", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("supplier panel: %v", err)
			http.Error(w, "could not load the supplier", http.StatusInternalServerError)
			return
		}
		writeJSON(w, p)
	}
}

// autoLink links app debit notes to Marg's once entered there (logged, never fatal).
func autoLink(r *http.Request, db *pgxpool.Pool) {
	if n, err := cheques.AutoLinkDebitNotes(r.Context(), db); err != nil {
		log.Printf("auto-link debit notes: %v", err)
	} else if n > 0 {
		log.Printf("auto-linked %d debit note(s) to Marg", n)
	}
}

// GET /admin/cheques/debit-notes?status=open|in_marg|cancelled — the debit
// notes made here (open = still to be entered in Marg).
func ListDebitNotesHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		autoLink(r, db)
		st := r.URL.Query().Get("status")
		if st != "" && st != "open" && st != "in_marg" && st != "cancelled" {
			st = ""
		}
		list, err := cheques.ListAppNotes(r.Context(), db, st)
		if err != nil {
			log.Printf("list debit notes: %v", err)
			http.Error(w, "could not load the debit notes", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"notes": list})
	}
}

// GET /admin/cheques/book?bank= — one bank's cheques in number order.
func ChequeBookHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		b, err := cheques.ChequeBook(r.Context(), db, strings.TrimSpace(r.URL.Query().Get("bank")))
		if err != nil {
			log.Printf("cheque book: %v", err)
			http.Error(w, "could not load the cheque book", http.StatusInternalServerError)
			return
		}
		writeJSON(w, b)
	}
}

// POST /admin/cheques/book/cancelled — {bank, cheque_no, date, reason}: a spoiled leaf.
func AddCancelledLeafHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Bank     string `json:"bank"`
			ChequeNo string `json:"cheque_no"`
			Date     string `json:"date"`
			Reason   string `json:"reason"`
		}
		if !decode(w, r, &body) {
			return
		}
		if !validDate(&body.Date) {
			http.Error(w, "invalid date", http.StatusBadRequest)
			return
		}
		id, err := cheques.AddCancelledLeaf(r.Context(), db, body.Bank, body.ChequeNo, body.Date, body.Reason, actorID(r))
		switch {
		case errors.Is(err, cheques.ErrChequeUsed):
			http.Error(w, "that cheque number is already in the register for this bank", http.StatusConflict)
		case err != nil && strings.Contains(err.Error(), "needed"):
			http.Error(w, err.Error(), http.StatusBadRequest)
		case err != nil:
			log.Printf("cancelled leaf: %v", err)
			http.Error(w, "could not save it", http.StatusInternalServerError)
		default:
			writeJSON(w, map[string]any{"id": id})
		}
	}
}

// GET /admin/cheques/owed?key= — how much we owe a supplier and what to pay
// now, worked out from Marg (internal/cheques/owed.go).
func OwedHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key := strings.TrimSpace(r.URL.Query().Get("key"))
		if !strings.HasPrefix(key, "m:") && !strings.HasPrefix(key, "p:") {
			http.Error(w, "which supplier?", http.StatusBadRequest)
			return
		}
		o, err := cheques.GetOwed(r.Context(), db, key)
		if errors.Is(err, cheques.ErrNotFound) {
			http.Error(w, "no bills or payments for this supplier this year", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("owed: %v", err)
			http.Error(w, "could not work it out", http.StatusInternalServerError)
			return
		}
		writeJSON(w, o)
	}
}
