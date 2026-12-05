package cheques

// What is owed on each purchase bill, from Marg alone.
//
// Marg's live balance for a supplier is what we owe them. Payments clear the
// oldest bills first (Marg's rule when a payment isn't set against a bill),
// so that balance sits on the newest bills: hand it out newest first. From a
// bill's share comes off only what Marg can't know yet:
//   - cheques made in this app (the print queue, or printed and handed over)
//     that Marg's ledger doesn't show yet — matched to Marg's payments by
//     number and amount, or the same amount within 3 days;
//   - debit notes made here that aren't in Marg yet (status open).
// What is left is to pay. The imported Excel cheques play no part: Marg has
// those payments already.

import (
	"context"
	"encoding/json"
	"sort"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// BillOwe is what is owed on one bill, by Marg.
type BillOwe struct {
	Owed           float64 `json:"owed"`            // its share of Marg's balance
	PendingCheques float64 `json:"pending_cheques"` // our cheques for it Marg doesn't have yet
	PendingNotes   float64 `json:"pending_notes"`   // debit notes made here for it, not in Marg yet
	ToPay          float64 `json:"to_pay"`
}

// SupplierOwe is one supplier's whole: Marg's balance, what is pending, to pay.
type SupplierOwe struct {
	Key        string  `json:"key"`
	Owed       float64 `json:"owed"`       // Marg's balance (− an advance)
	Pending    float64 `json:"pending"`    // our cheques Marg doesn't have yet
	Notes      float64 `json:"notes"`      // debit notes made here, not in Marg yet
	OlderOwed  float64 `json:"older_owed"` // owed beyond the bills we have (before them)
	ToPay      float64 `json:"to_pay"`
	PendingIDs []int64 `json:"pending_ids"` // those cheques
}

// MargOwe is every supplier's (or one's) owed bills.
type MargOwe struct {
	Bills     map[string]*BillOwe     // invoice_key → what is owed on it (only bills with something owed)
	Suppliers map[string]*SupplierOwe // supplier key → its whole
	Live      bool                    // Marg's balances are live
	InMarg    map[int64]bool          // our app cheques Marg already shows
	hasBal    map[string]bool         // suppliers Marg has a balance for
}

// marg payment lines and our app cheques, for matching
type mPay struct {
	date   string
	amount float64
	no     string
	used   bool
}
type appChq struct {
	id     int64
	key    string
	no     string
	date   *string
	amount float64
	links  map[string]float64 // invoice_key → amount (bills +, notes −)
}

// GetMargOwe works it out for every supplier, or just `only` (a supplier key).
func GetMargOwe(ctx context.Context, db *pgxpool.Pool, only string) (*MargOwe, error) {
	o := &MargOwe{Bills: map[string]*BillOwe{}, Suppliers: map[string]*SupplierOwe{}, InMarg: map[int64]bool{}, hasBal: map[string]bool{}}
	o.Live = GetLedgerState(ctx, db).Live

	type bill struct {
		key, inv, date string
		total          float64
	}
	var (
		bals  = map[string]float64{}
		bills []bill
		pays  = map[string][]*mPay{}
		apps  []*appChq
		notes = map[string]float64{} // invoice_key (or "key:"+supplier for general ones) → open amount
	)
	err := parallel(
		func() error { // Marg's live balances
			rows, err := db.Query(ctx, `
				SELECT k, SUM(b) FROM (
					SELECT COALESCE('m:' || x.manufacturer_id::text, 'p:' || l.party_code) AS k, -l.balance::float8 AS b
					FROM marg_ede_party_balances l LEFT JOIN manufacturer_marg_parties x ON x.party_code = l.party_code
					WHERE l.party_code IN (SELECT DISTINCT party_code FROM marg_ede_bills WHERE bill_type = 'P')) y
				WHERE $1 = '' OR k = $1 GROUP BY k`, only)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var k string
				var b float64
				if err := rows.Scan(&k, &b); err != nil {
					return err
				}
				bals[k] = b
			}
			return rows.Err()
		},
		func() error { // purchase bills, newest first
			rows, err := db.Query(ctx, `
				SELECT k, invoice_key, d, total FROM (
					SELECT COALESCE('m:' || x.manufacturer_id::text, 'p:' || b.party_code) AS k, 'ede:' || b.voucher::text AS invoice_key,
						to_char(b.bill_date, 'YYYY-MM-DD') AS d, b.total::float8 AS total
					FROM marg_ede_bills b LEFT JOIN manufacturer_marg_parties x ON x.party_code = b.party_code
					WHERE b.bill_type = 'P' AND NOT b.is_deleted AND NOT b.is_cancelled
					UNION ALL
					SELECT COALESCE('m:' || x.manufacturer_id::text, 'p:' || v.party_code), 'daybook:' || v.id::text,
						to_char(COALESCE(v.ref_date, v.voucher_date), 'YYYY-MM-DD'), v.total::float8
					FROM marg_daybook_vouchers v LEFT JOIN manufacturer_marg_parties x ON x.party_code = v.party_code
					WHERE v.kind = 'purchase' AND v.fy < '2026-27') y
				WHERE $1 = '' OR k = $1
				ORDER BY k, d DESC, invoice_key DESC`, only)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var b bill
				if err := rows.Scan(&b.key, &b.inv, &b.date, &b.total); err != nil {
					return err
				}
				bills = append(bills, b)
			}
			return rows.Err()
		},
		func() error { // Marg's payments to them this year, with the cheque number in the narration
			rows, err := db.Query(ctx, `
				SELECT k, d, amount, remark FROM (
					SELECT COALESCE('m:' || x.manufacturer_id::text, 'p:' || l.code) AS k, to_char(l.line_date, 'YYYY-MM-DD') AS d,
						l.amount::float8 AS amount, COALESCE(l.remark, '') AS remark
					FROM marg_ede_account_lines l LEFT JOIN manufacturer_marg_parties x ON x.party_code = l.code
					WHERE l.book = 'P' AND l.amount > 0 AND NOT l.is_deleted) y
				WHERE $1 = '' OR k = $1`, only)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var k, d, remark string
				var amt float64
				if err := rows.Scan(&k, &d, &amt, &remark); err != nil {
					return err
				}
				p := &mPay{date: d, amount: amt}
				if m := margChequeNoRe.FindStringSubmatch(remark); m != nil {
					p.no = normNo(m[1])
				}
				pays[k] = append(pays[k], p)
			}
			return rows.Err()
		},
		func() error { // cheques made in this app (not the Excel import), still live
			rows, err := db.Query(ctx, `
				SELECT k, id, no, d, amount, links FROM (
					SELECT `+payKeySQL+` AS k, p.id, COALESCE(p.cheque_no, '') AS no, to_char(p.payment_date, 'YYYY-MM-DD') AS d, p.amount::float8 AS amount,
						COALESCE((SELECT json_object_agg(a.invoice_key, a.amount::float8) FROM supplier_payment_invoices a WHERE a.payment_id = p.id), '{}'::json) AS links
					FROM supplier_payments p
					WHERE p.source <> 'import' AND p.status <> 'cancelled' AND p.amount > 0) x
				WHERE k IS NOT NULL AND ($1 = '' OR k = $1)`, only)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				c := &appChq{links: map[string]float64{}}
				var raw []byte
				if err := rows.Scan(&c.key, &c.id, &c.no, &c.date, &c.amount, &raw); err != nil {
					return err
				}
				_ = json.Unmarshal(raw, &c.links)
				c.no = normNo(c.no)
				apps = append(apps, c)
			}
			return rows.Err()
		},
		func() error { // debit notes made here, not in Marg yet
			rows, err := db.Query(ctx, `
				SELECT k, against, amount FROM (
					SELECT COALESCE('m:' || x.manufacturer_id::text, 'p:' || n.party_code) AS k, n.against_invoice_key AS against, n.amount::float8 AS amount
					FROM app_debit_notes n LEFT JOIN manufacturer_marg_parties x ON x.party_code = n.party_code WHERE n.status = 'open') y
				WHERE $1 = '' OR k = $1`, only)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var k string
				var against *string
				var amt float64
				if err := rows.Scan(&k, &against, &amt); err != nil {
					return err
				}
				if against != nil {
					notes[*against] += amt
				} else {
					notes["key:"+k] += amt
				}
				s := o.sup(k)
				s.Notes += amt
			}
			return rows.Err()
		},
	)
	if err != nil {
		return nil, err
	}

	// our app cheques Marg already shows: the same number and amount; the
	// same amount within 3 days (the number typed differently); the same number
	near := func(a string, b *string) bool {
		if b == nil {
			return false
		}
		x, e1 := time.Parse("2006-01-02", a)
		y, e2 := time.Parse("2006-01-02", *b)
		return e1 == nil && e2 == nil && x.Sub(y).Abs() <= 3*24*time.Hour
	}
	rules := []func(c *appChq, p *mPay) bool{
		func(c *appChq, p *mPay) bool { return c.no != "" && p.no == c.no && absf(p.amount-c.amount) < 1 },
		func(c *appChq, p *mPay) bool { return absf(p.amount-c.amount) < 1 && near(p.date, c.date) },
		func(c *appChq, p *mPay) bool { return c.no != "" && p.no == c.no },
	}
	for _, rule := range rules {
		for _, c := range apps {
			if o.InMarg[c.id] {
				continue
			}
			for _, p := range pays[c.key] {
				if !p.used && rule(c, p) {
					p.used, o.InMarg[c.id] = true, true
					break
				}
			}
		}
	}
	// pending cheques: their amount on each bill they pay (oldest link first)
	pendingOn := map[string]float64{}
	pendingLeft := map[string]float64{} // supplier key → pending not tied to a bill
	for _, c := range apps {
		if o.InMarg[c.id] {
			continue
		}
		s := o.sup(c.key)
		s.Pending += c.amount
		s.PendingIDs = append(s.PendingIDs, c.id)
		left := c.amount
		keys := make([]string, 0, len(c.links))
		for k, v := range c.links {
			if v > 0 {
				keys = append(keys, k)
			}
		}
		sort.Strings(keys)
		for _, k := range keys {
			take := c.links[k]
			if take > left {
				take = left
			}
			pendingOn[k] += take
			left -= take
		}
		if left > 0.005 {
			pendingLeft[c.key] += left
		}
	}

	// hand each supplier's balance out over its bills, newest first
	byKey := map[string][]bill{}
	for _, b := range bills {
		byKey[b.key] = append(byKey[b.key], b)
	}
	for k, owed := range bals {
		o.hasBal[k] = true
		s := o.sup(k)
		s.Owed = round2(owed)
		left := max0(owed)
		var open []string
		for _, b := range byKey[k] {
			if left <= 0.5 {
				break
			}
			share := b.total
			if share > left {
				share = left
			}
			left -= share
			bo := &BillOwe{Owed: round2(share), PendingCheques: round2(pendingOn[b.inv]), PendingNotes: round2(notes[b.inv])}
			bo.ToPay = round2(max0(bo.Owed - bo.PendingCheques - bo.PendingNotes))
			o.Bills[b.inv] = bo
			open = append(open, b.inv)
		}
		s.OlderOwed = round2(max0(left))
		// pending not tied to one of these bills (and debit notes made here for
		// the supplier in general, or for bills already cleared) comes off the
		// oldest owed first
		extra := pendingLeft[k] + notes["key:"+k]
		for _, b := range byKey[k] {
			if bo, isOpen := o.Bills[b.inv]; isOpen {
				// a cheque for more than Marg still has owing on its bill (Marg
				// put part of an older payment on it): the rest counts too
				// (Alpex cheque 470, Dec 2026, was ₹36,676 short)
				extra += max0(bo.PendingCheques + bo.PendingNotes - bo.Owed)
				continue
			}
			extra += pendingOn[b.inv] + notes[b.inv]
		}
		if s.OlderOwed > 0 && extra > 0 {
			take := s.OlderOwed
			if take > extra {
				take = extra
			}
			s.OlderOwed = round2(s.OlderOwed - take)
			extra -= take
		}
		for i := len(open) - 1; i >= 0 && extra > 0.005; i-- {
			bo := o.Bills[open[i]]
			take := bo.ToPay
			if take > extra {
				take = extra
			}
			bo.ToPay = round2(bo.ToPay - take)
			extra -= take
		}
		for _, inv := range open {
			s.ToPay += o.Bills[inv].ToPay
		}
		s.ToPay = round2(s.ToPay + s.OlderOwed)
	}
	return o, nil
}

func (o *MargOwe) sup(k string) *SupplierOwe {
	s := o.Suppliers[k]
	if s == nil {
		s = &SupplierOwe{Key: k, PendingIDs: []int64{}}
		o.Suppliers[k] = s
	}
	return s
}

// Known reports whether Marg has a balance for the supplier, so its bills
// are worked out from Marg (else our own records are all there is).
func (o *MargOwe) Known(key string) bool { return o.hasBal[key] }

// A short cache of the whole (every supplier): it takes a couple of seconds
// and every To pay screen needs it. Anything that changes a cheque or a debit
// note forgets it, so the next read is fresh.
var (
	oweMu    sync.Mutex
	oweCache *MargOwe
	oweAt    time.Time
)

const oweTTL = 30 * time.Second

// AllOwe is GetMargOwe for every supplier, cached briefly.
func AllOwe(ctx context.Context, db *pgxpool.Pool) (*MargOwe, error) {
	oweMu.Lock()
	if oweCache != nil && time.Since(oweAt) < oweTTL {
		o := oweCache
		oweMu.Unlock()
		return o, nil
	}
	oweMu.Unlock()
	o, err := GetMargOwe(ctx, db, "")
	if err != nil {
		return nil, err
	}
	oweMu.Lock()
	oweCache, oweAt = o, time.Now()
	oweMu.Unlock()
	return o, nil
}

// ForgetOwe drops the cached whole (after a cheque or debit note changes).
func ForgetOwe() {
	oweMu.Lock()
	oweCache = nil
	oweMu.Unlock()
}

// BillKey is a bill's supplier key, as GetMargOwe uses it.
func BillKey(v *Invoice) string {
	if v.ManufacturerID != nil {
		return "m:" + v.ManufacturerID.String()
	}
	if v.PartyCode != nil {
		return "p:" + *v.PartyCode
	}
	return ""
}

// applyOwe sets a bill's remaining (what is left to pay) from Marg when Marg
// has the supplier's balance; Used becomes what is settled (total − remaining).
func (o *MargOwe) applyOwe(v *Invoice) {
	if v.Kind != "invoice" || !o.Known(BillKey(v)) {
		return
	}
	v.MargBased = true
	if b := o.Bills[v.InvoiceKey]; b != nil {
		v.Owed, v.PendingCheques, v.PendingNotes = b.Owed, b.PendingCheques, b.PendingNotes
		v.Remaining = b.ToPay
	} else {
		v.Owed, v.PendingCheques, v.PendingNotes, v.Remaining = 0, 0, 0, 0
	}
	v.Used = round2(v.Total - v.Remaining)
}
