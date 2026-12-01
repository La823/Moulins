package cheques

// Month by month and supplier by supplier views of the cheque register,
// with each supplier's payments checked against Marg's ledger
// (internal/cheques/accounts.go). Admin only, read only.

import (
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/cheques"
)

func fyOf(r *http.Request) string {
	if fy := strings.TrimSpace(r.URL.Query().Get("fy")); fy != "" {
		return fy
	}
	return cheques.CurrentFY()
}

// GET /admin/cheques/months?fy=2026-27 — the year month by month: bills,
// what was paid against them, and what went out (with Marg's figure).
func MonthsHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		fy := fyOf(r)
		ms, err := cheques.Months(r.Context(), db, fy)
		if errors.Is(err, cheques.ErrBadFY) {
			http.Error(w, "fy like 2026-27", http.StatusBadRequest)
			return
		}
		if err != nil {
			log.Printf("cheque months: %v", err)
			http.Error(w, "could not load the months", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"fy": fy, "current_fy": cheques.CurrentFY(), "months": ms, "daybook_end": cheques.DaybookEnd(r.Context(), db)})
	}
}

// GET /admin/cheques/accounts?fy=2026-27 — every supplier with a bill or a
// payment that year, and whether our payments agree with Marg's ledger.
func AccountsHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		fy := fyOf(r)
		list, end, err := cheques.Accounts(r.Context(), db, fy)
		if errors.Is(err, cheques.ErrBadFY) {
			http.Error(w, "fy like 2026-27", http.StatusBadRequest)
			return
		}
		if err != nil {
			log.Printf("cheque accounts: %v", err)
			http.Error(w, "could not load the suppliers", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"fy": fy, "current_fy": cheques.CurrentFY(), "accounts": list, "daybook_end": end})
	}
}

// GET /admin/cheques/account?key=m:<id>|p:<code>&fy=2026-27 — one supplier:
// bills with their payments, and each payment against Marg's ledger.
func AccountHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key := strings.TrimSpace(r.URL.Query().Get("key"))
		if !strings.HasPrefix(key, "m:") && !strings.HasPrefix(key, "p:") {
			http.Error(w, "which supplier?", http.StatusBadRequest)
			return
		}
		d, err := cheques.Account(r.Context(), db, key, fyOf(r))
		switch {
		case errors.Is(err, cheques.ErrBadFY):
			http.Error(w, "fy like 2026-27", http.StatusBadRequest)
		case errors.Is(err, cheques.ErrNotFound):
			http.Error(w, "no bills or payments for this supplier that year", http.StatusNotFound)
		case err != nil:
			log.Printf("cheque account %s: %v", key, err)
			http.Error(w, "could not load the supplier", http.StatusInternalServerError)
		default:
			writeJSON(w, d)
		}
	}
}
