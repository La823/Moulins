package cheques

// The cheque register (admin panel › Cheque Register), admin only: payments
// to suppliers, the POs they pay, and the POs still to be paid.

import (
	"encoding/json"
	"errors"
	"log"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/mux"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/cheques"
)

const duesFromKey = "dues_from"

var dateRe = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

func validDate(s *string) bool {
	if s == nil || strings.TrimSpace(*s) == "" {
		return true
	}
	_, err := time.Parse("2006-01-02", strings.TrimSpace(*s))
	return err == nil
}

func actorID(r *http.Request) *uuid.UUID {
	s, _ := r.Context().Value("user_id").(string)
	id, err := uuid.Parse(s)
	if err != nil {
		return nil
	}
	return &id
}

func pathID(r *http.Request) int64 {
	id, _ := strconv.ParseInt(mux.Vars(r)["id"], 10, 64)
	return id
}

// GET /admin/cheques/register?status=&method=cheque|transfer&linked=yes|no&post_dated=1&search=&page=
func ListPaymentsHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		page, _ := strconv.Atoi(q.Get("page"))
		if page < 1 {
			page = 1
		}
		f := cheques.Filter{Status: q.Get("status"), Method: q.Get("method"), Linked: q.Get("linked"), PostDated: q.Get("post_dated") == "1",
			Search: q.Get("search"), From: q.Get("from"), To: q.Get("to"), Key: q.Get("key"), Limit: 50, Offset: (page - 1) * 50}
		if f.Key != "" { // one supplier's cheques (the supplier panel): all on one page
			f.Limit, f.Offset = 500, 0
		}
		if f.Status != "" && !cheques.Valid(cheques.Statuses, f.Status) {
			http.Error(w, "unknown status", http.StatusBadRequest)
			return
		}
		ps, total, counts, err := cheques.ListPayments(r.Context(), db, f)
		if err != nil {
			log.Printf("cheque register list: %v", err)
			http.Error(w, "could not load payments", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"payments": ps, "total": total, "counts": counts, "page": page, "page_size": f.Limit})
	}
}

// GET /admin/cheques/register/{id} — with the invoices it pays and its history.
func GetPaymentHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p, err := cheques.GetPayment(r.Context(), db, pathID(r))
		if errors.Is(err, cheques.ErrNotFound) {
			http.Error(w, "payment not found", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("cheque register get: %v", err)
			http.Error(w, "could not load payment", http.StatusInternalServerError)
			return
		}
		writeJSON(w, p)
	}
}

// checkPayment validates a payment from the page; the message says what is
// wrong. queued: an edit of a cheque still waiting in the queue.
func checkPayment(in *cheques.PaymentInput, isNew, queued bool) string {
	if in.Method == "" {
		in.Method = "cheque"
	}
	if !cheques.Valid(cheques.Methods, in.Method) {
		return "unknown payment method"
	}
	if strings.TrimSpace(in.Payee) == "" {
		return "who is it paid to?"
	}
	if in.ManufacturerID == nil && !in.OtherPayee {
		return "pick the manufacturer, or tick Other payee"
	}
	if in.Amount <= 0 || math.IsNaN(in.Amount) || in.Amount > 1e11 {
		return "enter the amount"
	}
	// a new queued cheque without a number gets the cheque book's next one
	if isNew && in.Status == "queued" {
		queued = true
		if in.Method != "cheque" {
			return "only cheques can be queued"
		}
	}
	if in.Method == "cheque" && !queued && (in.ChequeNo == nil || strings.TrimSpace(*in.ChequeNo) == "") {
		return "enter the cheque number"
	}
	if !validDate(in.PaymentDate) {
		return "the date is not valid"
	}
	if isNew {
		if in.Status == "" {
			in.Status = "made"
			if in.Method != "cheque" {
				in.Status = "cleared" // a transfer is done when it is made
			}
		}
		if !cheques.Valid(cheques.Statuses, in.Status) {
			return "unknown status"
		}
		if in.Source != "print" {
			in.Source = "app"
		}
	}
	// a note's link takes money off the cheque (saved negative)
	seen := map[string]bool{}
	for _, a := range in.Invoices {
		if strings.TrimSpace(a.InvoiceKey) == "" || seen[a.InvoiceKey] || math.IsNaN(a.Amount) || math.Abs(a.Amount) > 1e11 {
			return "each invoice can be linked once"
		}
		seen[a.InvoiceKey] = true
	}
	return ""
}

func savePayment(db *pgxpool.Pool, isNew bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in cheques.PaymentInput
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&in); err != nil {
			http.Error(w, "invalid payment", http.StatusBadRequest)
			return
		}
		var id int64
		queued := false
		if !isNew {
			id = pathID(r)
			q, err := cheques.IsQueued(r.Context(), db, id)
			if errors.Is(err, cheques.ErrNotFound) {
				http.Error(w, "payment not found", http.StatusNotFound)
				return
			}
			if err != nil {
				log.Printf("cheque register save %d: %v", id, err)
				http.Error(w, "could not save payment", http.StatusInternalServerError)
				return
			}
			queued = q
		}
		if msg := checkPayment(&in, isNew, queued); msg != "" {
			http.Error(w, msg, http.StatusBadRequest)
			return
		}
		id, err := cheques.SavePayment(r.Context(), db, id, in, actorID(r))
		if counterError(w, err) {
			return
		}
		if errors.Is(err, cheques.ErrNotFound) {
			http.Error(w, "payment not found", http.StatusNotFound)
			return
		}
		if errors.Is(err, cheques.ErrUnknownInvoice) {
			http.Error(w, "an invoice it pays is no longer in Marg — reload and pick it again", http.StatusBadRequest)
			return
		}
		if err != nil {
			log.Printf("cheque register save: %v", err)
			http.Error(w, "could not save payment", http.StatusInternalServerError)
			return
		}
		p, err := cheques.GetPayment(r.Context(), db, id)
		if err != nil {
			log.Printf("cheque register reload %d: %v", id, err)
			http.Error(w, "saved, but could not reload it", http.StatusInternalServerError)
			return
		}
		if isNew {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusCreated)
			json.NewEncoder(w).Encode(p)
			return
		}
		writeJSON(w, p)
	}
}

// POST /admin/cheques/register — records a payment (also called when a cheque is printed).
func CreatePaymentHandler(db *pgxpool.Pool) http.HandlerFunc { return savePayment(db, true) }

// PUT /admin/cheques/register/{id} — edits a payment and the invoices it pays.
func UpdatePaymentHandler(db *pgxpool.Pool) http.HandlerFunc { return savePayment(db, false) }

// POST /admin/cheques/register/{id}/status {status, note}
func SetStatusHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Status string `json:"status"`
			Note   string `json:"note"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body); err != nil || !cheques.Valid(cheques.Statuses, body.Status) {
			http.Error(w, "unknown status", http.StatusBadRequest)
			return
		}
		// only the queue makes a cheque queued; a queued cheque leaves the
		// queue by being printed (which gives it its number) or cancelled
		if body.Status == "queued" {
			http.Error(w, "cheques are queued from the payment schedule or the cheque writer", http.StatusBadRequest)
			return
		}
		if body.Status != "cancelled" {
			has, err := cheques.HasChequeNo(r.Context(), db, pathID(r))
			if errors.Is(err, cheques.ErrNotFound) {
				http.Error(w, "payment not found", http.StatusNotFound)
				return
			}
			if err != nil {
				log.Printf("cheque register status: %v", err)
				http.Error(w, "could not change status", http.StatusInternalServerError)
				return
			}
			if q, _ := cheques.IsQueued(r.Context(), db, pathID(r)); q && !has {
				http.Error(w, "this cheque is still in the queue: print it from the Cheques page, or edit it to enter its cheque number first", http.StatusBadRequest)
				return
			}
		}
		err := cheques.SetStatus(r.Context(), db, pathID(r), body.Status, body.Note, actorID(r))
		if errors.Is(err, cheques.ErrNotFound) {
			http.Error(w, "payment not found", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("cheque register status: %v", err)
			http.Error(w, "could not change status", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

// POST /admin/cheques/register/{id}/remarks {note}
func AddRemarkHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Note string `json:"note"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body); err != nil || strings.TrimSpace(body.Note) == "" {
			http.Error(w, "write a remark", http.StatusBadRequest)
			return
		}
		err := cheques.AddRemark(r.Context(), db, pathID(r), body.Note, actorID(r))
		if errors.Is(err, cheques.ErrNotFound) {
			http.Error(w, "payment not found", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("cheque register remark: %v", err)
			http.Error(w, "could not save remark", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

// GET /admin/cheques/dues?older=1&search= — per supplier, Marg purchase
// invoices not fully paid and debit notes not yet used, from the shared start
// date (all of them with older=1).
func DuesHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		from := cheques.Setting(r.Context(), db, duesFromKey, "2026-10-01")
		ds, err := cheques.Dues(r.Context(), db, from, r.URL.Query().Get("older") == "1", r.URL.Query().Get("search"))
		if err != nil {
			log.Printf("cheque dues: %v", err)
			http.Error(w, "could not load dues", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"dues": ds, "from": from})
	}
}

// PUT /admin/cheques/dues/from {from: "2026-10-01"}
func SetDuesFromHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			From string `json:"from"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&body); err != nil || !dateRe.MatchString(body.From) || !validDate(&body.From) {
			http.Error(w, "send a date like 2026-10-01", http.StatusBadRequest)
			return
		}
		if err := cheques.SetSetting(r.Context(), db, duesFromKey, body.From); err != nil {
			log.Printf("cheque dues from: %v", err)
			http.Error(w, "could not save the date", http.StatusInternalServerError)
			return
		}
		cheques.LogActivity(r.Context(), db, cheques.LogEntry{Actor: actorID(r), Action: "settings", Summary: "To pay starts from " + body.From})
		w.WriteHeader(http.StatusNoContent)
	}
}

// GET /admin/cheques/invoices?search=&manufacturer=<uuid>&open=1 — Marg
// purchase invoices and debit notes to link to a payment, newest first.
func FindInvoicesHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		var mfr *uuid.UUID
		if id, err := uuid.Parse(q.Get("manufacturer")); err == nil {
			mfr = &id
		}
		search := strings.TrimSpace(q.Get("search"))
		if mfr == nil && len(search) < 2 {
			writeJSON(w, map[string]any{"invoices": []cheques.Invoice{}})
			return
		}
		vs, err := cheques.FindInvoices(r.Context(), db, search, mfr, q.Get("open") == "1")
		if err != nil {
			log.Printf("cheque invoice search: %v", err)
			http.Error(w, "could not search invoices", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"invoices": vs})
	}
}

// GET /admin/cheques/bills?show=unpaid|paid|&older=1&search= — purchase bills
// with the cheques that pay them, from the shared start date.
func BillsHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		autoLink(r, db)
		from := cheques.Setting(r.Context(), db, duesFromKey, "2026-10-01")
		bs, err := cheques.Bills(r.Context(), db, from, q.Get("older") == "1", q.Get("show"), q.Get("search"))
		if err != nil {
			log.Printf("cheque bills: %v", err)
			http.Error(w, "could not load bills", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"bills": bs, "from": from})
	}
}

// GET /admin/cheques/summary?older=1 — the summary cards: what is owed and
// when it falls due (overdue, 7 and 30 days), the print queue, post-dated
// cheques. One quick query, from the same start date as To pay.
func SummaryHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		from := cheques.Setting(r.Context(), db, duesFromKey, "2026-10-01")
		s, err := cheques.GetSummary(r.Context(), db, from, r.URL.Query().Get("older") == "1")
		if err != nil {
			log.Printf("cheque summary: %v", err)
			http.Error(w, "could not load the summary", http.StatusInternalServerError)
			return
		}
		writeJSON(w, s)
	}
}

// GET /admin/cheques/bills/settings — the one-click cheque counter: {bank, next_no}.
func BillChequeSettingsHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, cheques.GetBillChequeSettings(r.Context(), db))
	}
}

var chequeNoRe = regexp.MustCompile(`^[0-9]{1,12}$`)

// PUT /admin/cheques/bills/settings {bank, next_no} — when the cheque book
// changes or a leaf is spoilt.
func SetBillChequeSettingsHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body cheques.BillChequeSettings
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body); err != nil {
			http.Error(w, "invalid settings", http.StatusBadRequest)
			return
		}
		body.NextNo, body.Bank = strings.TrimSpace(body.NextNo), strings.TrimSpace(body.Bank)
		if !chequeNoRe.MatchString(body.NextNo) {
			http.Error(w, "the next cheque number must be digits only", http.StatusBadRequest)
			return
		}
		if len(body.Bank) > 100 {
			http.Error(w, "bank name too long", http.StatusBadRequest)
			return
		}
		for k, v := range map[string]string{cheques.BillChequeNextKey: body.NextNo, cheques.BillChequeBankKey: body.Bank} {
			if err := cheques.SetSetting(r.Context(), db, k, v); err != nil {
				log.Printf("bill cheque settings: %v", err)
				http.Error(w, "could not save", http.StatusInternalServerError)
				return
			}
		}
		cheques.LogActivity(r.Context(), db, cheques.LogEntry{Actor: actorID(r), Action: "settings",
			Summary: "Cheque counter set: " + body.Bank + " · next number " + body.NextNo})
		writeJSON(w, cheques.GetBillChequeSettings(r.Context(), db))
	}
}

// POST /admin/cheques/bills/cheque {invoice_key} — makes the next cheque for
// that bill: its supplier, what is left on it, today, the counter's number.
func MakeBillChequeHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			InvoiceKey string  `json:"invoice_key"`
			Amount     float64 `json:"amount"` // optional: the cheque's amount (what Marg says is owed on the bill)
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body); err != nil || strings.TrimSpace(body.InvoiceKey) == "" {
			http.Error(w, "which bill?", http.StatusBadRequest)
			return
		}
		if body.Amount < 0 || body.Amount > 1e11 {
			http.Error(w, "invalid amount", http.StatusBadRequest)
			return
		}
		res, err := cheques.MakeBillCheque(r.Context(), db, strings.TrimSpace(body.InvoiceKey), body.Amount, actorID(r))
		switch {
		case errors.Is(err, cheques.ErrNoNextCheque):
			http.Error(w, "set the next cheque number first", http.StatusConflict)
		case errors.Is(err, cheques.ErrBillPaid):
			http.Error(w, "this bill is already paid", http.StatusConflict)
		case errors.Is(err, cheques.ErrNothingOwed):
			http.Error(w, "by Marg, nothing is left to pay on this bill — it's paid (or what's left is on a cheque or debit note Marg doesn't have yet)", http.StatusConflict)
		case errors.Is(err, cheques.ErrNotesCoverBill):
			http.Error(w, "the debit notes on this bill cover all of it — no cheque to make", http.StatusConflict)
		case errors.Is(err, cheques.ErrUnknownInvoice):
			http.Error(w, "this bill is no longer in Marg — reload", http.StatusNotFound)
		case errors.Is(err, cheques.ErrChequeUsed):
			http.Error(w, "cheques "+res.ChequeNo+" and the 200 before it are all in the register already — set the next cheque number to your cheque book's next leaf", http.StatusConflict)
		case err != nil:
			log.Printf("bill cheque: %v", err)
			http.Error(w, "could not make the cheque", http.StatusInternalServerError)
		default:
			writeJSON(w, res)
		}
	}
}

// GET /admin/cheques/suppliers — manufacturers with their credit periods.
func SuppliersHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ss, err := cheques.Suppliers(r.Context(), db)
		if err != nil {
			log.Printf("cheque suppliers: %v", err)
			http.Error(w, "could not load suppliers", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"suppliers": ss})
	}
}

// PUT /admin/cheques/suppliers/{id}/credit-days {credit_days: 60 | null}
func SetCreditDaysHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := uuid.Parse(mux.Vars(r)["id"])
		var body struct {
			CreditDays *int `json:"credit_days"`
		}
		if err != nil || json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&body) != nil ||
			(body.CreditDays != nil && (*body.CreditDays < 0 || *body.CreditDays > 365)) {
			http.Error(w, "send credit_days between 0 and 365, or null", http.StatusBadRequest)
			return
		}
		var was *int
		_ = db.QueryRow(r.Context(), `SELECT credit_days FROM manufacturers WHERE id = $1`, id).Scan(&was)
		err = cheques.SetCreditDays(r.Context(), db, id, body.CreditDays)
		if err == nil {
			days := func(d *int) string {
				if d == nil {
					return "the default"
				}
				return strconv.Itoa(*d) + " days"
			}
			cheques.LogActivity(r.Context(), db, cheques.LogEntry{Actor: actorID(r), Action: "credit_days", SupplierKey: "m:" + id.String(),
				Summary: "Credit period → " + days(body.CreditDays) + " (was " + days(was) + ")"})
		}
		if errors.Is(err, cheques.ErrNotFound) {
			http.Error(w, "supplier not found", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("cheque credit days: %v", err)
			http.Error(w, "could not save", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

// GET /admin/cheques/marg-parties?search= — Marg ledger suppliers to link.
func MargPartiesHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		search := strings.TrimSpace(r.URL.Query().Get("search"))
		if len(search) < 2 {
			writeJSON(w, map[string]any{"parties": []cheques.MargParty{}})
			return
		}
		ps, err := cheques.MargParties(r.Context(), db, search)
		if err != nil {
			log.Printf("cheque marg parties: %v", err)
			http.Error(w, "could not search Marg", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"parties": ps})
	}
}

// PUT /admin/cheques/suppliers/{id}/marg {party_codes: ["HVS"], rename: true, name: ""}
// — links a manufacturer to its Marg parties; with rename it takes Marg's
// name (or name, for one Marg cut short) and its POs follow.
func LinkMargHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := uuid.Parse(mux.Vars(r)["id"])
		var body struct {
			PartyCodes []string `json:"party_codes"`
			Rename     bool     `json:"rename"`
			Name       string   `json:"name"`
		}
		if err != nil || json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&body) != nil || len(body.PartyCodes) > 10 {
			http.Error(w, "send party_codes (up to 10)", http.StatusBadRequest)
			return
		}
		codes := []string{}
		for _, c := range body.PartyCodes {
			if c = strings.TrimSpace(c); c != "" {
				codes = append(codes, c)
			}
		}
		err = cheques.LinkMargParties(r.Context(), db, id, codes, body.Rename, body.Name, actorID(r))
		if err == nil {
			sum := "Marg link set: " + strings.Join(codes, ", ")
			if len(codes) == 0 {
				sum = "Marg link removed"
			}
			if body.Rename {
				sum += " · renamed to Marg's name"
			}
			cheques.LogActivity(r.Context(), db, cheques.LogEntry{Actor: actorID(r), Action: "marg_link", SupplierKey: "m:" + id.String(), Summary: sum})
		}
		switch {
		case errors.Is(err, cheques.ErrNotFound):
			http.Error(w, "manufacturer not found", http.StatusNotFound)
		case errors.Is(err, cheques.ErrNameTaken):
			http.Error(w, err.Error(), http.StatusConflict)
		case err != nil:
			log.Printf("cheque link marg: %v", err)
			http.Error(w, "could not link", http.StatusInternalServerError)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	}
}

// GET /admin/cheques/bills/month-totals — every Marg purchase bill, paid or
// not, counted and totalled by supplier and bill month (this and last
// financial year), for To pay's group rows.
func MonthBillTotalsHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ts, err := cheques.MonthBillTotals(r.Context(), db, "2025-04-01")
		if err != nil {
			log.Printf("cheque month totals: %v", err)
			http.Error(w, "could not load the month totals", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"totals": ts})
	}
}
