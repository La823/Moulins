package cheques

// The simple bill list (Cheque Register › Purchase bills): every Marg
// purchase bill with the cheques (or other payments) that pay it — one
// cheque per bill is the usual way of paying.

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// BillPayment is a live payment against a bill: its cheque number and where it is.
type BillPayment struct {
	ID       int64   `json:"id"`
	Method   string  `json:"method"`
	ChequeNo *string `json:"cheque_no"`
	Bank     *string `json:"bank"`
	Date     *string `json:"date"`
	Status   string  `json:"status"`
	Amount   float64 `json:"amount"` // how much of this bill it pays
}

type Bill struct {
	Invoice
	Payments   []BillPayment `json:"payments"`
	Remarks    []Remark      `json:"remarks"`     // notes staff left on it
	DebitNotes []AppNote     `json:"debit_notes"` // debit notes made here against it
}

// Bills lists purchase bills dated on or after `from` (all with older):
// show "unpaid" (soonest due first), "paid" or "" for all (newest first).
//
// What is left on a bill comes from Marg (GetMargOwe): Marg's balance for the
// supplier spread over its newest bills, less our cheques Marg doesn't have
// yet and debit notes made here. Bills of a supplier Marg has no balance for
// keep our own cheque links. A bill still owed but dated before `from` is
// listed too. The cheques shown are the ones made in this app (the Excel
// import's are history Marg already has).
func Bills(ctx context.Context, db *pgxpool.Pool, from string, older bool, show, search string) ([]Bill, error) {
	mo, err := AllOwe(ctx, db)
	if err != nil {
		return nil, err
	}
	owedKeys := []string{}
	for k, b := range mo.Bills {
		if b.ToPay > 0.5 || b.Owed > 0.5 {
			owedKeys = append(owedKeys, k)
		}
	}
	rows, err := db.Query(ctx, `
		SELECT `+invoiceColumns+`, COALESCE(pc.list, '[]'::json)
		FROM v_purchase_invoices i `+invSupplierSQL+`
		LEFT JOIN LATERAL (
			SELECT json_agg(json_build_object('id', p.id, 'method', p.method, 'cheque_no', p.cheque_no, 'bank', p.bank,
			                'date', to_char(p.payment_date, 'YYYY-MM-DD'), 'status', p.status, 'amount', a.amount) ORDER BY p.id) AS list
			FROM supplier_payment_invoices a JOIN supplier_payments p ON p.id = a.payment_id
			WHERE a.invoice_key = i.invoice_key AND p.status <> 'cancelled' AND p.source <> 'import'
		) pc ON true
		WHERE i.kind = 'invoice' AND i.total > 0.5 AND ($2 OR i.bill_date >= $1::date OR i.invoice_key = ANY($4))
		  AND ($3 = '' OR i.supplier_bill_no ILIKE '%' || $3 || '%' OR i.marg_no ILIKE $3 || '%'
		       OR `+supplierNameSQL+` ILIKE '%' || $3 || '%' OR m.code ILIKE $3
		       OR EXISTS (SELECT 1 FROM supplier_payment_invoices a2 JOIN supplier_payments p2 ON p2.id = a2.payment_id
		                  WHERE a2.invoice_key = i.invoice_key AND p2.cheque_no ILIKE $3 || '%'))
		ORDER BY `+billOrder(show)+`
		LIMIT 3000`, from, older, strings.TrimSpace(search), owedKeys)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Bill{}
	for rows.Next() {
		var b Bill
		var raw []byte
		v := &b.Invoice
		if err := rows.Scan(&v.InvoiceKey, &v.Kind, &v.Source, &v.PartyCode, &v.MargNo, &v.SupplierBillNo, &v.BillDate,
			&v.Total, &v.Used, &v.ManufacturerID, &v.ManufacturerCode, &v.Supplier, &v.CreditDays, &v.CreditDefault, &v.DueOn, &raw); err != nil {
			return nil, err
		}
		v.Remaining = v.Total - v.Used
		mo.applyOwe(v)
		b.Payments, b.Remarks, b.DebitNotes = []BillPayment{}, []Remark{}, []AppNote{}
		if err := json.Unmarshal(raw, &b.Payments); err != nil {
			return nil, err
		}
		// a bill whose cheque is only queued (not printed yet) is still to pay
		queued := false
		for _, p := range b.Payments {
			if p.Status == "queued" {
				queued = true
			}
		}
		open := v.Remaining > 0.5 || queued
		if (show == "unpaid" && !open) || (show == "paid" && open) {
			continue
		}
		out = append(out, b)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	keys := make([]string, len(out))
	for i := range out {
		keys[i] = out[i].InvoiceKey
	}
	var rm map[string][]Remark
	var na map[string][]AppNote
	if err := parallel(
		func() (err error) { rm, err = remarksFor(ctx, db, keys); return },
		func() (err error) { na, err = notesAgainst(ctx, db, keys); return },
	); err != nil {
		return nil, err
	}
	for i := range out {
		if r := rm[out[i].InvoiceKey]; r != nil {
			out[i].Remarks = r
		}
		if n := na[out[i].InvoiceKey]; n != nil {
			out[i].DebitNotes = n
		}
	}
	return out, nil
}

// usedNotQueuedSQL is usedSQL leaving out cheques still in the print queue.
const usedNotQueuedSQL = `COALESCE((SELECT ABS(SUM(a.amount)) FROM supplier_payment_invoices a
	JOIN supplier_payments sp ON sp.id = a.payment_id
	WHERE a.invoice_key = i.invoice_key AND sp.status NOT IN ('cancelled', 'queued')), 0)`

func billOrder(show string) string {
	if show == "unpaid" {
		// soonest due first
		return "CASE WHEN i.kind = 'invoice' THEN i.bill_date + " + creditDaysSQL + " END, i.bill_date, i.invoice_key"
	}
	return "i.bill_date DESC, i.invoice_key DESC"
}
