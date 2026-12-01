package margede

// Marg's ledger, kept live from the same Corporate EDE pull as the bills
// (APIType 1 — migration 202): every ledger line of the current financial
// year (marg_ede_account_lines) and each party's balance now
// (marg_ede_party_balances). A full pull replaces all the lines, so vouchers
// deleted in Marg go too; a quick pull replaces just the vouchers it carries
// (an edited voucher comes whole, possibly with new line IDs). Balances come
// whole in every pull and are upserted.

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// LedgerResult counts what a pull carried.
type LedgerResult struct {
	Lines    int
	Balances int
}

// ApplyLedger stores the pull's ledger lines and party balances. A pull
// without ledger lines (e.g. APIType 2) leaves the stored ledger as it is.
func ApplyLedger(ctx context.Context, db *pgxpool.Pool, d Details, full bool) (LedgerResult, error) {
	var res LedgerResult
	if len(d.Accounts) == 0 && len(d.PartyBalances) == 0 {
		return res, nil
	}

	// lines, deduped by Marg's ID (last wins), and the vouchers they belong to
	byID := map[int64]AccountRow{}
	for _, a := range d.Accounts {
		if a.ID == 0 || len(a.Date) < 10 || strings.TrimSpace(a.Code) == "" {
			continue
		}
		byID[a.ID] = a
	}
	n := len(byID)
	ids, vouchers := make([]int64, 0, n), make([]int64, 0, n)
	dates, books, codes, code1s, gcodes, remarks := make([]string, 0, n), make([]string, 0, n), make([]string, 0, n), make([]string, 0, n), make([]string, 0, n), make([]string, 0, n)
	amounts := make([]float64, 0, n)
	seenV := map[int64]bool{}
	var vlist []int64
	for _, a := range byID {
		v := int64(a.Voucher)
		ids = append(ids, a.ID)
		vouchers = append(vouchers, v)
		dates = append(dates, a.Date[:10])
		books = append(books, strings.TrimSpace(a.Book))
		codes = append(codes, strings.TrimSpace(a.Code))
		code1s = append(code1s, strings.TrimSpace(a.Code1))
		gcodes = append(gcodes, strings.TrimSpace(a.GCode))
		remarks = append(remarks, strings.Join(strings.Fields(a.Remark), " "))
		amounts = append(amounts, a.Amount)
		if !seenV[v] {
			seenV[v] = true
			vlist = append(vlist, v)
		}
	}

	tx, err := db.Begin(ctx)
	if err != nil {
		return res, err
	}
	defer tx.Rollback(ctx)

	if n > 0 {
		if full {
			if _, err := tx.Exec(ctx, `DELETE FROM marg_ede_account_lines`); err != nil {
				return res, fmt.Errorf("clear ledger lines: %w", err)
			}
		} else if _, err := tx.Exec(ctx, `DELETE FROM marg_ede_account_lines WHERE voucher = ANY($1)`, vlist); err != nil {
			return res, fmt.Errorf("clear changed vouchers: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO marg_ede_account_lines (id, voucher, line_date, book, code, code1, gcode, amount, remark, synced_at)
			SELECT t.id, t.voucher, t.d, t.book, t.code, NULLIF(t.code1, ''), NULLIF(t.gcode, ''), t.amount, NULLIF(t.remark, ''), NOW()
			FROM unnest($1::bigint[], $2::bigint[], $3::date[], $4::text[], $5::text[], $6::text[], $7::text[], $8::numeric[], $9::text[])
			     AS t(id, voucher, d, book, code, code1, gcode, amount, remark)
			ON CONFLICT (id) DO UPDATE SET voucher = EXCLUDED.voucher, line_date = EXCLUDED.line_date, book = EXCLUDED.book,
				code = EXCLUDED.code, code1 = EXCLUDED.code1, gcode = EXCLUDED.gcode, amount = EXCLUDED.amount,
				remark = EXCLUDED.remark, synced_at = NOW()`,
			ids, vouchers, dates, books, codes, code1s, gcodes, amounts, remarks); err != nil {
			return res, fmt.Errorf("store ledger lines: %w", err)
		}
		res.Lines = n
	}

	if len(d.PartyBalances) > 0 {
		pb := map[string]PartyBalanceRow{}
		for _, b := range d.PartyBalances {
			if c := strings.TrimSpace(b.CID); c != "" {
				pb[c] = b
			}
		}
		pcodes, opens, bals := make([]string, 0, len(pb)), make([]float64, 0, len(pb)), make([]float64, 0, len(pb))
		for c, b := range pb {
			pcodes = append(pcodes, c)
			opens = append(opens, b.Opening)
			bals = append(bals, b.Balance)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO marg_ede_party_balances (party_code, opening, balance, synced_at)
			SELECT t.c, t.o, t.b, NOW() FROM unnest($1::text[], $2::numeric[], $3::numeric[]) AS t(c, o, b)
			ON CONFLICT (party_code) DO UPDATE SET opening = EXCLUDED.opening, balance = EXCLUDED.balance, synced_at = NOW()`,
			pcodes, opens, bals); err != nil {
			return res, fmt.Errorf("store party balances: %w", err)
		}
		res.Balances = len(pb)
	}
	return res, tx.Commit(ctx)
}
