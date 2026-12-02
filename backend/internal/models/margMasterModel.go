package models

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// MargProductBatch is one batch line under a deduped Marg product.
type MargProductBatch struct {
	ID        uuid.UUID `json:"id"`
	Code      string    `json:"code"`
	CurBatch  string    `json:"curbatch"`
	Exp       string    `json:"exp"`
	Stock     float64   `json:"stock"`
	MRP       *float64  `json:"mrp,omitempty"`
	Rate      *float64  `json:"rate,omitempty"`
	PRate     *float64  `json:"prate,omitempty"`
	IsDeleted bool      `json:"is_deleted"`
	// IsCurrent marks the batch the product's MRP follows. One per product.
	IsCurrent bool `json:"is_current"`
}

// GetLiveMargBatchesByBaseCode returns every live (not deleted) batch for a
// deduped Marg product, sorted by expiry ascending (FEFO — batches with no
// usable expiry sort last). Used to build the Marg order-push batch picker,
// where the earliest-expiry batch is offered as the default pick.
func GetLiveMargBatchesByBaseCode(ctx context.Context, db *pgxpool.Pool, baseCode string) ([]MargProductBatch, error) {
	rows, err := db.Query(ctx, `
		SELECT b.id, b.code, b.curbatch, b.exp, b.stock, b.mrp, b.rate, b.prate, b.is_deleted, b.is_current
		FROM margmaster_product_batches b
		JOIN margmaster_products p ON p.id = b.margmaster_product_id
		WHERE p.base_code = $1 AND b.is_deleted = FALSE
		ORDER BY NULLIF(trim(b.exp), '') ASC NULLS LAST, b.curbatch`,
		baseCode,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	batches := []MargProductBatch{}
	for rows.Next() {
		var b MargProductBatch
		if err := rows.Scan(&b.ID, &b.Code, &b.CurBatch, &b.Exp, &b.Stock, &b.MRP, &b.Rate, &b.PRate, &b.IsDeleted, &b.IsCurrent); err != nil {
			return nil, err
		}
		batches = append(batches, b)
	}
	return batches, rows.Err()
}

// GetLiveMargBatchesByBaseCodes is the batched form of
// GetLiveMargBatchesByBaseCode — one query for every base code instead of
// one query per code, for callers (like the Marg batch-options endpoint)
// that need this for many order items at once. Returns a map keyed by
// base_code, each value already sorted FEFO (earliest expiry first) same
// as the single-code version.
func GetLiveMargBatchesByBaseCodes(ctx context.Context, db *pgxpool.Pool, baseCodes []string) (map[string][]MargProductBatch, error) {
	result := make(map[string][]MargProductBatch, len(baseCodes))
	if len(baseCodes) == 0 {
		return result, nil
	}
	rows, err := db.Query(ctx, `
		SELECT p.base_code, b.id, b.code, b.curbatch, b.exp, b.stock, b.mrp, b.rate, b.prate, b.is_deleted
		FROM margmaster_product_batches b
		JOIN margmaster_products p ON p.id = b.margmaster_product_id
		WHERE p.base_code = ANY($1) AND b.is_deleted = FALSE
		ORDER BY p.base_code, NULLIF(trim(b.exp), '') ASC NULLS LAST, b.curbatch`,
		baseCodes,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var baseCode string
		var b MargProductBatch
		if err := rows.Scan(&baseCode, &b.ID, &b.Code, &b.CurBatch, &b.Exp, &b.Stock, &b.MRP, &b.Rate, &b.PRate, &b.IsDeleted); err != nil {
			return nil, err
		}
		result[baseCode] = append(result[baseCode], b)
	}
	return result, rows.Err()
}

// MargProductWithBatches is one deduped Marg product plus every batch
// row that rolls up into it (the "batchwise clubbed, stock per batch"
// view the admin/employee Marg-master page shows).
type MargProductWithBatches struct {
	ID              uuid.UUID          `json:"id"`
	BaseCode        string             `json:"base_code"`
	Name            string             `json:"name"`
	Company         *string            `json:"company,omitempty"`
	Salt            *string            `json:"salt,omitempty"`
	GCode           *string            `json:"gcode,omitempty"`
	MRP             *float64           `json:"mrp,omitempty"`
	Rate            *float64           `json:"rate,omitempty"`
	PRate           *float64           `json:"prate,omitempty"`
	TotalStock      float64            `json:"total_stock"`
	BatchCount      int                `json:"batch_count"`
	CurrentBatch    *string            `json:"current_batch,omitempty"`
	Exp             *string            `json:"exp,omitempty"`
	IsDeleted       bool               `json:"is_deleted"`
	SyncedAt        time.Time          `json:"synced_at"`
	Batches         []MargProductBatch `json:"batches"`
	LinkedProductID *uuid.UUID         `json:"linked_product_id,omitempty"`
}

// MargProductPage is one page of deduped Marg products plus the total
// matching row count (for page-count display) and the full list of
// distinct companies among ALL products (not just this page — used to
// populate the company filter dropdown).
type MargProductPage struct {
	Products  []MargProductWithBatches `json:"products"`
	Total     int                      `json:"total"`
	Companies []string                 `json:"companies"`
}

// GetMargProductsWithBatches returns one page of deduped Marg products
// (ordered by name) with their batch rows nested. search filters on
// name/base_code (case-insensitive substring); company filters to an
// exact company match; either pass "" for no filter. catalogStatus filters
// on whether a catalog product (products.marg_code) already exists for
// each row: "" no filter, "uncatalogued" only rows with no linked product
// yet, "catalogued" only rows that already have one. limit/offset page the
// *deduped product* rows, not batches.
func GetMargProductsWithBatches(ctx context.Context, db *pgxpool.Pool, search, company, catalogStatus string, limit, offset int) (MargProductPage, error) {
	var page MargProductPage

	catalogCondition := ""
	switch catalogStatus {
	case "uncatalogued":
		catalogCondition = "AND NOT EXISTS (SELECT 1 FROM products pr WHERE pr.marg_code = mp.base_code)"
	case "catalogued":
		catalogCondition = "AND EXISTS (SELECT 1 FROM products pr WHERE pr.marg_code = mp.base_code)"
	}

	if err := db.QueryRow(ctx, `
		SELECT COUNT(*) FROM margmaster_products mp
		WHERE ($1 = '' OR name ILIKE '%' || $1 || '%' OR base_code ILIKE '%' || $1 || '%')
		  AND ($2 = '' OR company = $2)
		  `+catalogCondition,
		search, company,
	).Scan(&page.Total); err != nil {
		return page, err
	}

	companyRows, err := db.Query(ctx, `
		SELECT DISTINCT company FROM margmaster_products
		WHERE company IS NOT NULL AND company != '' ORDER BY company`,
	)
	if err != nil {
		return page, err
	}
	page.Companies = []string{}
	for companyRows.Next() {
		var c string
		if err := companyRows.Scan(&c); err != nil {
			companyRows.Close()
			return page, err
		}
		page.Companies = append(page.Companies, c)
	}
	companyRows.Close()
	if err := companyRows.Err(); err != nil {
		return page, err
	}

	joinCatalogCondition := ""
	switch catalogStatus {
	case "uncatalogued":
		joinCatalogCondition = "AND pr.id IS NULL"
	case "catalogued":
		joinCatalogCondition = "AND pr.id IS NOT NULL"
	}

	rows, err := db.Query(ctx, `
		SELECT mp.id, mp.base_code, mp.name, mp.company, mp.salt, mp.gcode, mp.mrp, mp.rate, mp.prate,
		       mp.total_stock, mp.batch_count, mp.current_batch, mp.exp, mp.is_deleted, mp.synced_at, pr.id
		FROM margmaster_products mp
		LEFT JOIN products pr ON pr.marg_code = mp.base_code
		WHERE ($1 = '' OR mp.name ILIKE '%' || $1 || '%' OR mp.base_code ILIKE '%' || $1 || '%')
		  AND ($2 = '' OR mp.company = $2)
		  `+joinCatalogCondition+`
		ORDER BY mp.name
		LIMIT $3 OFFSET $4`,
		search, company, limit, offset,
	)
	if err != nil {
		return page, err
	}
	defer rows.Close()

	products := []MargProductWithBatches{}
	ids := []uuid.UUID{}
	byID := map[uuid.UUID]*MargProductWithBatches{}
	for rows.Next() {
		var p MargProductWithBatches
		if err := rows.Scan(&p.ID, &p.BaseCode, &p.Name, &p.Company, &p.Salt, &p.GCode, &p.MRP, &p.Rate, &p.PRate,
			&p.TotalStock, &p.BatchCount, &p.CurrentBatch, &p.Exp, &p.IsDeleted, &p.SyncedAt, &p.LinkedProductID); err != nil {
			return page, err
		}
		p.Batches = []MargProductBatch{}
		products = append(products, p)
		ids = append(ids, p.ID)
	}
	if err := rows.Err(); err != nil {
		return page, err
	}
	for i := range products {
		byID[products[i].ID] = &products[i]
	}
	if len(ids) == 0 {
		page.Products = products
		return page, nil
	}

	batchRows, err := db.Query(ctx, `
		SELECT margmaster_product_id, id, code, curbatch, exp, stock, mrp, rate, prate, is_deleted, is_current
		FROM margmaster_product_batches
		WHERE margmaster_product_id = ANY($1::uuid[])
		ORDER BY curbatch`,
		uuidStrings(ids),
	)
	if err != nil {
		return page, err
	}
	defer batchRows.Close()

	for batchRows.Next() {
		var productID uuid.UUID
		var b MargProductBatch
		if err := batchRows.Scan(&productID, &b.ID, &b.Code, &b.CurBatch, &b.Exp, &b.Stock, &b.MRP, &b.Rate, &b.PRate, &b.IsDeleted, &b.IsCurrent); err != nil {
			return page, err
		}
		if p, ok := byID[productID]; ok {
			p.Batches = append(p.Batches, b)
		}
	}
	if err := batchRows.Err(); err != nil {
		return page, err
	}
	page.Products = products
	return page, nil
}

// MargParty is one Marg ledger account row.
type MargParty struct {
	ID              uuid.UUID  `json:"id"`
	Rid             string     `json:"rid"`
	Code            *string    `json:"code,omitempty"`
	Name            *string    `json:"name,omitempty"`
	Area            *string    `json:"area,omitempty"`
	Address         *string    `json:"address,omitempty"`
	Balance         *float64   `json:"balance,omitempty"`
	Gcode           *string    `json:"gcode,omitempty"`
	IsDeleted       bool       `json:"is_deleted"`
	Phone1          *string    `json:"phone1,omitempty"`
	Email1          *string    `json:"email1,omitempty"`
	GSTIN           *string    `json:"gstin,omitempty"`
	LedgerCode      *string    `json:"ledgercode,omitempty"`
	SyncedAt        time.Time  `json:"synced_at"`
	LinkedPartnerID *uuid.UUID `json:"linked_partner_id,omitempty"`
	// Status is ours, not Marg's: "active" or "duplicate", set by staff to
	// flag the duplicate entries Marg's party list accumulates. The sync
	// never writes it.
	Status string `json:"status"`
	// DeletedInMarg: Marg no longer sends this party (missing from a full
	// pull, usually because Marg recreated it under a new rid). Its balance
	// is frozen at the last pull. Set by the sync, migration 197.
	DeletedInMarg   bool       `json:"deleted_in_marg"`
	DeletedInMargAt *time.Time `json:"deleted_in_marg_at,omitempty"`
}

// MargPartyPage is one page of Marg parties plus the total matching count.
type MargPartyPage struct {
	Parties []MargParty `json:"parties"`
	Total   int         `json:"total"`
	// StatusCounts: how many parties match the search in each status
	// (active / inactive / duplicate), for the filter buttons.
	StatusCounts map[string]int `json:"status_counts"`
	// StatusTotals: the ledger report per status for the search — worked
	// out on every request, never stored.
	StatusTotals map[string]LedgerTotals `json:"status_totals"`
	// AccountCounts: how many have a partner account ("yes") and how many
	// don't ("no"), for the search and the chosen status.
	AccountCounts map[string]int `json:"account_counts"`
}

// MargPartySorts are the orders the parties list can be shown in, by the
// name the page sends. Fixed strings only — the request picks a key, never
// SQL. Ties fall back to name then id, so paging is stable.
var MargPartySorts = map[string]string{
	"name":         "mp.name, mp.id",
	"balance_desc": "mp.balance DESC NULLS LAST, mp.name, mp.id",
	"balance_asc":  "mp.balance ASC NULLS LAST, mp.name, mp.id",
}

// partyHasAccountSQL: a partner login (not removed) carries the party's RID.
const partyHasAccountSQL = `EXISTS (SELECT 1 FROM users ua WHERE ua.rid = mp.rid AND ua.role = 'partner' AND ua.deleted_at IS NULL)`

// LedgerTotals sums the Marg balances of a set of parties.
type LedgerTotals struct {
	Parties     int     `json:"parties"`
	Net         float64 `json:"net"`          // all balances added up
	Receivable  float64 `json:"receivable"`   // positive balances only
	Credit      float64 `json:"credit"`       // negative balances only
	ZeroBalance int     `json:"zero_balance"` // parties with nothing outstanding
}

// GetMargParties returns one page of synced Marg parties, ordered by name.
// search filters on name/code/area/rid (case-insensitive substring), pass
// "" for none.
// status narrows to one of MargPartyStatuses; "" means all. account is
// "yes" (has a partner account), "no" (doesn't) or "" for both. sort is a
// key of MargPartySorts ("" = by name).
func GetMargParties(ctx context.Context, db *pgxpool.Pool, search, status, account, sort string, limit, offset int) (MargPartyPage, error) {
	orderBy, ok := MargPartySorts[sort]
	if !ok {
		orderBy = MargPartySorts["name"]
	}
	page := MargPartyPage{
		StatusCounts:  map[string]int{"active": 0, "inactive": 0, "duplicate": 0},
		StatusTotals:  map[string]LedgerTotals{"active": {}, "inactive": {}, "duplicate": {}},
		AccountCounts: map[string]int{"yes": 0, "no": 0},
	}

	// One query, split by status and by whether there's an account. Each
	// set of filter buttons counts within the other filter's choice: the
	// status counts follow the account filter, the account counts follow
	// the status filter, and Total follows both.
	rows, err := db.Query(ctx, `
		SELECT mp.status, `+partyHasAccountSQL+` AS has_account, COUNT(*),
		       COALESCE(SUM(mp.balance), 0)::float8,
		       COALESCE(SUM(mp.balance) FILTER (WHERE mp.balance > 0), 0)::float8,
		       COALESCE(SUM(mp.balance) FILTER (WHERE mp.balance < 0), 0)::float8,
		       COUNT(*) FILTER (WHERE COALESCE(mp.balance, 0) = 0)
		FROM margmaster_party mp
		WHERE $1 = '' OR mp.name ILIKE '%' || $1 || '%' OR mp.code ILIKE '%' || $1 || '%' OR mp.area ILIKE '%' || $1 || '%' OR mp.rid ILIKE '%' || $1 || '%'
		GROUP BY 1, 2`,
		search,
	)
	if err != nil {
		return page, err
	}
	for rows.Next() {
		var st string
		var hasAccount bool
		var t LedgerTotals
		if err := rows.Scan(&st, &hasAccount, &t.Parties, &t.Net, &t.Receivable, &t.Credit, &t.ZeroBalance); err != nil {
			rows.Close()
			return page, err
		}
		acct := "no"
		if hasAccount {
			acct = "yes"
		}
		accountMatches := account == "" || account == acct
		statusMatches := status == "" || status == st
		if accountMatches {
			page.StatusCounts[st] += t.Parties
			sum := page.StatusTotals[st]
			sum.Parties += t.Parties
			sum.Net += t.Net
			sum.Receivable += t.Receivable
			sum.Credit += t.Credit
			sum.ZeroBalance += t.ZeroBalance
			page.StatusTotals[st] = sum
		}
		if statusMatches {
			page.AccountCounts[acct] += t.Parties
		}
		if accountMatches && statusMatches {
			page.Total += t.Parties
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return page, err
	}

	rows, err = db.Query(ctx, `
		SELECT mp.id, mp.rid, mp.code, mp.name, mp.area, mp.address, mp.balance, mp.gcode, mp.is_deleted,
		       mp.phone1, mp.email1, mp.gstin, mp.ledgercode, mp.synced_at, u.id, mp.status,
		       mp.deleted_in_marg, mp.deleted_in_marg_at
		FROM margmaster_party mp
		LEFT JOIN users u ON u.rid = mp.rid AND u.role = 'partner'
		WHERE ($1 = '' OR mp.name ILIKE '%' || $1 || '%' OR mp.code ILIKE '%' || $1 || '%' OR mp.area ILIKE '%' || $1 || '%' OR mp.rid ILIKE '%' || $1 || '%')
		  AND ($4 = '' OR mp.status = $4)
		  AND ($5 = '' OR ($5 = 'yes') = `+partyHasAccountSQL+`)
		ORDER BY `+orderBy+`
		LIMIT $2 OFFSET $3`,
		search, limit, offset, status, account,
	)
	if err != nil {
		return page, err
	}
	defer rows.Close()

	parties := []MargParty{}
	for rows.Next() {
		var p MargParty
		if err := rows.Scan(&p.ID, &p.Rid, &p.Code, &p.Name, &p.Area, &p.Address, &p.Balance, &p.Gcode,
			&p.IsDeleted, &p.Phone1, &p.Email1, &p.GSTIN, &p.LedgerCode, &p.SyncedAt, &p.LinkedPartnerID,
			&p.Status, &p.DeletedInMarg, &p.DeletedInMargAt); err != nil {
			return page, err
		}
		parties = append(parties, p)
	}
	if err := rows.Err(); err != nil {
		return page, err
	}
	page.Parties = parties
	return page, nil
}

// GetMargPartyByRid looks up a single synced Marg party by its rid — used
// by a logged-in partner's own balance view, keyed off users.rid.
func GetMargPartyByRid(ctx context.Context, db *pgxpool.Pool, rid string) (*MargParty, error) {
	var p MargParty
	err := db.QueryRow(ctx, `
		SELECT id, rid, code, name, area, address, balance, gcode, is_deleted,
		       phone1, email1, gstin, ledgercode, synced_at, status
		FROM margmaster_party WHERE rid = $1`,
		rid,
	).Scan(&p.ID, &p.Rid, &p.Code, &p.Name, &p.Area, &p.Address, &p.Balance, &p.Gcode,
		&p.IsDeleted, &p.Phone1, &p.Email1, &p.GSTIN, &p.LedgerCode, &p.SyncedAt, &p.Status)
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// MargPartyStatuses is the allowed set, mirroring the column's CHECK
// constraint so a bad value is rejected before it reaches the database.
var MargPartyStatuses = map[string]bool{"active": true, "inactive": true, "duplicate": true}

// SetMargPartyStatus marks a synced party active, inactive or duplicate. The status is
// ours and the sync does not overwrite it, so it survives the next pull.
func SetMargPartyStatus(ctx context.Context, db *pgxpool.Pool, id uuid.UUID, status string) error {
	if !MargPartyStatuses[status] {
		return fmt.Errorf("invalid party status %q", status)
	}
	_, err := db.Exec(ctx, `UPDATE margmaster_party SET status = $1 WHERE id = $2`, status, id)
	return err
}

// AdvanceCurrentBatches makes sure each given Marg product has a usable
// current batch.
//
// A current batch that still has stock and is not deleted is left alone, so
// a batch staff chose keeps its place until it sells out. Otherwise the flag
// moves to the FEFO batch — earliest expiry still holding stock. A product
// with no stocked batch is left with none.
//
// When a product rolls over from one current batch to another, its MRP
// follows: products.mrp is set to the new batch's MRP. That only happens on a
// real rollover. A product getting its first current batch keeps the MRP it
// already has, so the initial backfill cannot overwrite every hand-entered
// price at once.
//
// Pass nil to process every product.
func AdvanceCurrentBatches(ctx context.Context, db *pgxpool.Pool, mmProductIDs []string) (advanced int, err error) {
	tx, err := db.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)

	scope := `SELECT id FROM margmaster_products`
	args := []any{}
	if mmProductIDs != nil {
		scope = `SELECT unnest($1::uuid[])`
		args = append(args, mmProductIDs)
	}

	// Products whose current batch is missing, sold out or deleted, and
	// whether they had one at all (which decides whether MRP follows).
	rows, err := tx.Query(ctx, `
		WITH scope(pid) AS (`+scope+`)
		SELECT s.pid, EXISTS (
			SELECT 1 FROM margmaster_product_batches b
			WHERE b.margmaster_product_id = s.pid AND b.is_current
		)
		FROM scope s
		WHERE NOT EXISTS (
			SELECT 1 FROM margmaster_product_batches b
			WHERE b.margmaster_product_id = s.pid AND b.is_current
			  AND NOT b.is_deleted AND b.stock > 0
		)`, args...)
	if err != nil {
		return 0, err
	}
	need := []string{}
	hadCurrent := map[string]bool{}
	for rows.Next() {
		var pid string
		var had bool
		if err := rows.Scan(&pid, &had); err != nil {
			rows.Close()
			return 0, err
		}
		need = append(need, pid)
		hadCurrent[pid] = had
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	if len(need) == 0 {
		return 0, tx.Commit(ctx)
	}

	// Clear first: the unique index allows only one current batch per
	// product, so the old flag has to go before the new one is set.
	if _, err := tx.Exec(ctx, `
		UPDATE margmaster_product_batches SET is_current = FALSE
		WHERE margmaster_product_id = ANY($1::uuid[]) AND is_current`, need); err != nil {
		return 0, err
	}

	setRows, err := tx.Query(ctx, `
		UPDATE margmaster_product_batches b SET is_current = TRUE
		FROM (
			SELECT DISTINCT ON (margmaster_product_id) id
			FROM margmaster_product_batches
			WHERE margmaster_product_id = ANY($1::uuid[])
			  AND NOT is_deleted AND stock > 0
			ORDER BY margmaster_product_id, NULLIF(trim(exp), '') ASC NULLS LAST, curbatch
		) f
		WHERE b.id = f.id
		RETURNING b.margmaster_product_id::text, b.mrp`, need)
	if err != nil {
		return 0, err
	}
	rollIDs := []string{}
	rollMRP := []float64{}
	for setRows.Next() {
		var pid string
		var mrp *float64
		if err := setRows.Scan(&pid, &mrp); err != nil {
			setRows.Close()
			return 0, err
		}
		advanced++
		if hadCurrent[pid] && mrp != nil {
			rollIDs = append(rollIDs, pid)
			rollMRP = append(rollMRP, *mrp)
		}
	}
	setRows.Close()
	if err := setRows.Err(); err != nil {
		return 0, err
	}

	if len(rollIDs) > 0 {
		if _, err := tx.Exec(ctx, `
			UPDATE products p SET mrp = v.mrp, updated_at = now()
			FROM unnest($1::uuid[], $2::numeric[]) AS v(pid, mrp)
			JOIN margmaster_products m ON m.id = v.pid
			WHERE p.marg_code = m.base_code`, rollIDs, rollMRP); err != nil {
			return 0, err
		}
	}

	return advanced, tx.Commit(ctx)
}

// SetCurrentBatch makes one batch its product's current batch and copies its
// MRP into products.mrp. A batch with no stock is refused: the next sync would
// move the flag straight off it again.
func SetCurrentBatch(ctx context.Context, db *pgxpool.Pool, productID, batchID uuid.UUID) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var mmID string
	var stock float64
	var deleted bool
	var mrp *float64
	err = tx.QueryRow(ctx, `
		SELECT b.margmaster_product_id::text, COALESCE(b.stock, 0), b.is_deleted, b.mrp
		FROM margmaster_product_batches b
		JOIN margmaster_products m ON m.id = b.margmaster_product_id
		JOIN products p ON p.marg_code = m.base_code
		WHERE b.id = $1 AND p.id = $2`, batchID, productID).Scan(&mmID, &stock, &deleted, &mrp)
	if err != nil {
		return ErrBatchNotFound
	}
	if deleted || stock <= 0 {
		return ErrBatchNoStock
	}

	if _, err := tx.Exec(ctx, `
		UPDATE margmaster_product_batches SET is_current = FALSE
		WHERE margmaster_product_id = $1 AND is_current`, mmID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE margmaster_product_batches SET is_current = TRUE WHERE id = $1`, batchID); err != nil {
		return err
	}
	if mrp != nil {
		if _, err := tx.Exec(ctx,
			`UPDATE products SET mrp = $1, updated_at = now() WHERE id = $2`, *mrp, productID); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

var (
	ErrBatchNotFound = fmt.Errorf("batch not found for this product")
	ErrBatchNoStock  = fmt.Errorf("batch has no stock")
)

// DefaultBatch is the batch an order line uses before anyone picks one: the
// earliest-expiring batch that has stock (FEFO among what can actually
// ship). Only when every batch is out of stock does it fall back to the
// earliest-expiring one. batches must be non-empty and sorted FEFO, as
// GetLiveMargBatchesByBaseCodes returns them.
func DefaultBatch(batches []MargProductBatch) MargProductBatch {
	for _, b := range batches {
		if b.Stock > 0 {
			return b
		}
	}
	return batches[0]
}

// MargBatchStocks is MargBatchStock for many codes in one query: the stock
// of each live batch found (codes with no live batch are absent).
func MargBatchStocks(ctx context.Context, db *pgxpool.Pool, codes []string) (map[string]float64, error) {
	out := map[string]float64{}
	if len(codes) == 0 {
		return out, nil
	}
	rows, err := db.Query(ctx,
		`SELECT DISTINCT ON (code) code, stock FROM margmaster_product_batches WHERE code = ANY($1) AND is_deleted = FALSE`, codes)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var code string
		var stock float64
		if err := rows.Scan(&code, &stock); err != nil {
			return nil, err
		}
		out[code] = stock
	}
	return out, rows.Err()
}

// MargBatchStock returns a live batch's stock by its code; found is false
// when there is no such live batch.
func MargBatchStock(ctx context.Context, db *pgxpool.Pool, code string) (stock float64, found bool, err error) {
	err = db.QueryRow(ctx,
		`SELECT stock FROM margmaster_product_batches WHERE code = $1 AND is_deleted = FALSE LIMIT 1`, code,
	).Scan(&stock)
	if err == pgx.ErrNoRows {
		return 0, false, nil
	}
	return stock, err == nil, err
}
