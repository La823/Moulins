package cheques

// Month by month and supplier by supplier views of the cheque register,
// with each supplier's payments checked against Marg's ledger
// (internal/cheques/accounts.go). Admin only, read only.

import (
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/google/uuid"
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
		ls := cheques.GetLedgerState(r.Context(), db)
		writeJSON(w, map[string]any{"fy": fy, "current_fy": cheques.CurrentFY(), "months": ms, "daybook_end": ls.End, "ledger": ls})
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
		writeJSON(w, map[string]any{"fy": fy, "current_fy": cheques.CurrentFY(), "accounts": list, "daybook_end": end, "ledger": cheques.GetLedgerState(r.Context(), db)})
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

// GET /admin/cheques/ledger/balances — every linked manufacturer's balance in
// Marg's live ledger: [{manufacturer_id, owed}] (owed < 0: an advance).
func LedgerBalancesHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list, ls, err := cheques.LedgerBalances(r.Context(), db)
		if err != nil {
			log.Printf("ledger balances: %v", err)
			http.Error(w, "could not load the balances", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"balances": list, "ledger": ls})
	}
}

// GET /admin/cheques/ledger?manufacturer=<id> — that manufacturer's account
// in Marg's live ledger: what we owe, the year's purchases and payments, and
// the latest entries.
func ManufacturerLedgerHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// ?manufacturer=<id>, or ?key=m:<id> | p:<party code> for any supplier
		var a *cheques.ManufacturerAccount
		var err error
		if k := strings.TrimSpace(r.URL.Query().Get("key")); k != "" {
			a, err = cheques.KeyLedger(r.Context(), db, k)
		} else {
			id, perr := uuid.Parse(r.URL.Query().Get("manufacturer"))
			if perr != nil {
				http.Error(w, "which manufacturer?", http.StatusBadRequest)
				return
			}
			a, err = cheques.ManufacturerLedger(r.Context(), db, id)
		}
		if errors.Is(err, cheques.ErrNotFound) {
			http.Error(w, "which supplier?", http.StatusBadRequest)
			return
		}
		if err != nil {
			log.Printf("ledger %s: %v", r.URL.RawQuery, err)
			http.Error(w, "could not load the ledger", http.StatusInternalServerError)
			return
		}
		writeJSON(w, a)
	}
}
