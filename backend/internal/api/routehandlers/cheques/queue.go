package cheques

// The cheque queue (admin only): cheques waiting to be printed, kept on the
// server (internal/cheques/queue.go). They are created through
// POST /admin/cheques/register with status "queued" (numbered then, from the
// cheque book counter) or POST /admin/cheques/bills/cheque.

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/cheques"
)

// counterError answers a cheque book counter problem (unset, or every
// number from it already used), or says it wasn't one.
func counterError(w http.ResponseWriter, err error) bool {
	switch {
	case errors.Is(err, cheques.ErrNoNextCheque):
		http.Error(w, "set the next cheque number first (the cheque book at the top of the Cheques page)", http.StatusConflict)
	case errors.Is(err, cheques.ErrChequeUsed):
		http.Error(w, "the next 200 cheque numbers are all in the register already — set the next cheque number to your cheque book's next leaf", http.StatusConflict)
	default:
		return false
	}
	return true
}

// POST /admin/cheques/queue/number — numbers the queued cheques still
// without one, from the cheque book counter. Returns {numbered: [{id, cheque_no}]}.
func NumberQueueHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		out, err := cheques.NumberQueue(r.Context(), db, actorID(r))
		if counterError(w, err) {
			return
		}
		if err != nil {
			log.Printf("cheque queue number: %v", err)
			http.Error(w, "could not number the queue", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"numbered": out})
	}
}

// GET /admin/cheques/queue — queued cheques in print order, with their invoices.
func QueueHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		q, err := cheques.Queue(r.Context(), db)
		if err != nil {
			log.Printf("cheque queue: %v", err)
			http.Error(w, "could not load the cheque queue", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"queue": q})
	}
}

// POST /admin/cheques/queue/printed {bank, cheque_profile_id, items: [{id, cheque_no}]}
// — after the queue was printed: numbers each cheque and marks it made.
// Returns {printed: [ids]}; an id missing from it was no longer queued.
func PrintedHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Bank            string                  `json:"bank"`
			ChequeProfileID *int64                  `json:"cheque_profile_id"`
			Items           []cheques.PrintedCheque `json:"items"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&body); err != nil || len(body.Items) == 0 || len(body.Items) > 500 {
			http.Error(w, "nothing printed", http.StatusBadRequest)
			return
		}
		for _, it := range body.Items {
			if it.ID <= 0 || strings.TrimSpace(it.ChequeNo) == "" {
				http.Error(w, "each printed cheque needs its cheque number", http.StatusBadRequest)
				return
			}
		}
		done, err := cheques.MarkPrinted(r.Context(), db, body.Bank, body.ChequeProfileID, body.Items, actorID(r))
		if err != nil {
			log.Printf("cheque queue printed: %v", err)
			http.Error(w, "could not mark the cheques printed", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"printed": done})
	}
}

// PUT /admin/cheques/queue/order {ids: [..]} — the print order, first to last.
func ReorderQueueHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			IDs []int64 `json:"ids"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body); err != nil || len(body.IDs) > 500 {
			http.Error(w, "invalid order", http.StatusBadRequest)
			return
		}
		if err := cheques.ReorderQueue(r.Context(), db, body.IDs); err != nil {
			log.Printf("cheque queue order: %v", err)
			http.Error(w, "could not save the order", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

// DELETE /admin/cheques/queue/{id} — takes a queued (never printed) cheque out
// of the queue and the register, freeing its invoices.
func RemoveFromQueueHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		before, gerr := cheques.GetPayment(r.Context(), db, pathID(r))
		err := cheques.RemoveFromQueue(r.Context(), db, pathID(r))
		if err == nil && gerr == nil {
			id, amt := before.ID, before.Amount
			key := ""
			if before.ManufacturerID != nil {
				key = "m:" + before.ManufacturerID.String()
			}
			no := "no number"
			if before.ChequeNo != nil && *before.ChequeNo != "" {
				no = "#" + *before.ChequeNo
			}
			cheques.LogActivity(r.Context(), db, cheques.LogEntry{Actor: actorID(r), Action: "payment_removed", SupplierKey: key, PaymentID: &id, Amount: &amt,
				Summary: "Cheque " + no + " taken out of the print queue · " + before.Payee})
		}
		if errors.Is(err, cheques.ErrNotFound) {
			http.Error(w, "cheque not found", http.StatusNotFound)
			return
		}
		if errors.Is(err, cheques.ErrNotQueued) {
			http.Error(w, "this cheque is no longer in the queue (printed or cancelled)", http.StatusConflict)
			return
		}
		if err != nil {
			log.Printf("cheque queue remove: %v", err)
			http.Error(w, "could not remove it", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
