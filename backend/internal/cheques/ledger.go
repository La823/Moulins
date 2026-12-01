package cheques

// A manufacturer's account in Marg's live ledger (internal/margede/ledger.go)
// for the manufacturers list: what we owe now, the year's purchases and
// payments, and its latest entries with the balance after each. Admin only.

import (
	"context"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// LedgerBalance is a manufacturer's balance in Marg now: Owed > 0 we owe
// them, < 0 an advance.
type LedgerBalance struct {
	ManufacturerID uuid.UUID `json:"manufacturer_id"`
	Owed           float64   `json:"owed"`
}

// LedgerBalances is every linked manufacturer's live balance.
func LedgerBalances(ctx context.Context, db *pgxpool.Pool) ([]LedgerBalance, LedgerState, error) {
	rows, err := db.Query(ctx, `
		SELECT x.manufacturer_id, -SUM(b.balance)::float8
		FROM manufacturer_marg_parties x JOIN marg_ede_party_balances b ON b.party_code = x.party_code
		GROUP BY x.manufacturer_id`)
	if err != nil {
		return nil, LedgerState{}, err
	}
	defer rows.Close()
	out := []LedgerBalance{}
	for rows.Next() {
		var b LedgerBalance
		if err := rows.Scan(&b.ManufacturerID, &b.Owed); err != nil {
			return nil, LedgerState{}, err
		}
		out = append(out, b)
	}
	return out, GetLedgerState(ctx, db), rows.Err()
}

// LedgerEntry is one line of a party's account: + debit (we paid / they owe),
// − credit (a bill: we owe); Balance is what we owe after it.
type LedgerEntry struct {
	Date      string  `json:"date"`
	Kind      string  `json:"kind"` // purchase | payment | debit_note | credit_note | journal | …
	Amount    float64 `json:"amount"`
	Balance   float64 `json:"balance"` // we owe after this line
	ChequeNo  *string `json:"cheque_no,omitempty"`
	Narration string  `json:"narration"`
}

// ManufacturerAccount is a manufacturer's year in Marg's live ledger.
type ManufacturerAccount struct {
	PartyCodes []string      `json:"party_codes"`
	Opening    float64       `json:"opening"` // we owed at the start of the year
	Owed       *float64      `json:"owed"`    // we owe now (nil: no live balance)
	Purchases  float64       `json:"purchases"`
	Payments   float64       `json:"payments"`
	Notes      float64       `json:"notes"` // debit notes less credit notes
	Lines      int           `json:"lines"`
	Entries    []LedgerEntry `json:"entries"` // newest first, the latest ones
	Ledger     LedgerState   `json:"ledger"`
}

const accountEntries = 40

var bookKinds = map[string]string{"A": "purchase", "P": "payment", "R": "receipt", "S": "sale", "D": "debit_note", "E": "credit_note", "J": "journal", "C": "contra"}

// ManufacturerLedger is one manufacturer's account, all its Marg parties together.
func ManufacturerLedger(ctx context.Context, db *pgxpool.Pool, id uuid.UUID) (*ManufacturerAccount, error) {
	var codes []string
	if err := db.QueryRow(ctx, `
		SELECT COALESCE(array_agg(party_code ORDER BY party_code), '{}') FROM manufacturer_marg_parties WHERE manufacturer_id = $1`, id).Scan(&codes); err != nil {
		return nil, err
	}
	return partyLedger(ctx, db, codes)
}

// KeyLedger is a supplier's account by its key: "m:<manufacturer id>" or "p:<party code>".
func KeyLedger(ctx context.Context, db *pgxpool.Pool, key string) (*ManufacturerAccount, error) {
	if strings.HasPrefix(key, "m:") {
		id, err := uuid.Parse(strings.TrimPrefix(key, "m:"))
		if err != nil {
			return nil, ErrNotFound
		}
		return ManufacturerLedger(ctx, db, id)
	}
	if c := strings.TrimSpace(strings.TrimPrefix(key, "p:")); strings.HasPrefix(key, "p:") && c != "" {
		return partyLedger(ctx, db, []string{c})
	}
	return nil, ErrNotFound
}

// partyLedger is the account of these Marg parties together.
func partyLedger(ctx context.Context, db *pgxpool.Pool, codes []string) (*ManufacturerAccount, error) {
	a := &ManufacturerAccount{PartyCodes: codes, Entries: []LedgerEntry{}}
	if a.PartyCodes == nil {
		a.PartyCodes = []string{}
	}
	a.Ledger = GetLedgerState(ctx, db)
	if len(a.PartyCodes) == 0 {
		return a, nil
	}
	var opening, owed *float64
	if err := db.QueryRow(ctx, `
		SELECT -SUM(opening)::float8, -SUM(balance)::float8 FROM marg_ede_party_balances WHERE party_code = ANY($1)`, a.PartyCodes).Scan(&opening, &owed); err != nil {
		return nil, err
	}
	if opening != nil {
		a.Opening = *opening
	}
	a.Owed = owed

	rows, err := db.Query(ctx, `
		SELECT to_char(line_date, 'YYYY-MM-DD'), book, amount::float8, COALESCE(remark, '')
		FROM marg_ede_account_lines WHERE code = ANY($1)
		ORDER BY line_date, voucher, id`, a.PartyCodes)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	owe := a.Opening
	var all []LedgerEntry
	for rows.Next() {
		var e LedgerEntry
		var book string
		if err := rows.Scan(&e.Date, &book, &e.Amount, &e.Narration); err != nil {
			return nil, err
		}
		e.Kind = bookKinds[strings.TrimSpace(book)]
		if e.Kind == "" {
			e.Kind = strings.ToLower(strings.TrimSpace(book))
		}
		owe -= e.Amount // a debit (payment) lowers what we owe; a credit (bill) raises it
		e.Balance = owe
		if m := margChequeNoRe.FindStringSubmatch(e.Narration); m != nil {
			no := m[1]
			e.ChequeNo = &no
		}
		switch e.Kind {
		case "purchase":
			a.Purchases += -e.Amount
		case "payment":
			a.Payments += e.Amount
		case "debit_note", "credit_note":
			a.Notes += e.Amount
		}
		all = append(all, e)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	a.Lines = len(all)
	// newest first, the latest ones
	for i := len(all) - 1; i >= 0 && len(a.Entries) < accountEntries; i-- {
		a.Entries = append(a.Entries, all[i])
	}
	return a, nil
}
