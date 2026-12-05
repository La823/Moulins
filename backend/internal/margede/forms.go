package margede

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Product-form analysis: this financial year's sales of one group of Marg
// product forms (liquids first: syrups, suspensions, dry syrups, solution),
// month by month and product by product, with each product's pack size read
// from its name ("… SYP 200 ML" → 200). The page adds them up by size and
// by form.
//
// Counted the way the other Analysis reports count products: sale invoice
// goods lines (no cancelled bills, no unbilled challans), credit-note lines
// apart. Gross profit is always before GST: the line's amount less
// (qty + free) at its batch's Marg purchase rate.

// FormGroups are the Marg form names (marg_ede_products.form_name) in each group.
// Dry syrups are left out of liquids (asked for, 3 Dec 2026), also those Marg
// files under Syrups: notDrySyrup drops any product named "… DRY SYP/SYRUP/POWDER".
var FormGroups = map[string][]string{
	"liquids": {"SYRUPS", "SUSPENSION", "SOLUTION"},
}

const notDrySyrup = `NOT (upper(p.name) ~ 'DRY\s*(SYP|SYRUP|SYR|POWDER)')`

type FormProductMonth struct {
	Month     string  `json:"month"` // YYYY-MM
	PID       int64   `json:"pid"`
	Name      string  `json:"name"`
	Form      string  `json:"form"`       // Marg's form name
	SizeML    *string `json:"size_ml"`    // from the name; nil when it has none
	Units     float64 `json:"units"`      // qty + free on sale invoices
	Sales     float64 `json:"sales"`      // goods on sale invoices (GST as asked)
	Profit    float64 `json:"profit"`     // before GST
	Uncosted  int     `json:"uncosted"`   // sale lines whose batch has no purchase rate
	RetUnits  float64 `json:"ret_units"`  // goods back on credit notes
	Returns   float64 `json:"returns"`    // their amount (GST as asked)
	RetProfit float64 `json:"ret_profit"` // the profit they take back
}

// FormStockMonth is a product's stock through a month, rebuilt from Marg:
// today's batch stock, less every movement since (purchases and credit notes
// brought goods in; sale invoices, challans and debit notes took them out).
// Purchase-return challans don't move Marg's stock, so they're left out.
// Checked against Marg's own opening stock for the year: liquids agree to
// within about 1%. Days below zero count as zero.
type FormStockMonth struct {
	Month  string  `json:"month"`
	PID    int64   `json:"pid"`
	Name   string  `json:"name"`
	Form   string  `json:"form"`
	SizeML *string `json:"size_ml"`
	Avg    float64 `json:"avg"`  // average of the month's end-of-day stock (days so far, this month)
	Peak   float64 `json:"peak"` // the most on any day
	End    float64 `json:"end"`  // at the end of the month's last day (so far)
}

func FormStock(ctx context.Context, db *pgxpool.Pool, forms []string) ([]FormStockMonth, error) {
	rows, err := db.Query(ctx, `
		WITH prod AS (
			SELECT p.product_pid FROM marg_ede_products p WHERE p.form_name = ANY($1) AND `+notDrySyrup+`
		),
		cur AS (
			SELECT p.product_pid, COALESCE(SUM(s.stock), 0) AS stock
			FROM prod p LEFT JOIN marg_ede_stock s ON s.product_pid = p.product_pid AND NOT s.is_deleted
			GROUP BY 1
		),
		mv AS (
			SELECT i.product_pid, b.bill_date AS d,
			       SUM(CASE WHEN b.bill_type IN ('P', 'R') THEN i.qty + i.free ELSE -(i.qty + i.free) END) AS net
			FROM marg_ede_bill_items i
			JOIN marg_ede_bills b ON b.voucher = i.voucher
			WHERE NOT b.is_deleted AND NOT b.is_cancelled AND NOT i.is_deleted AND i.line_kind = 'item'
			  AND b.bill_type IN ('P', 'R', 'S', 'B', 'T')
			  AND i.product_pid IN (SELECT product_pid FROM prod)
			GROUP BY 1, 2
		),
		days AS (
			SELECT d::date AS d FROM generate_series(
				(SELECT MIN(bill_date) FROM marg_ede_bills WHERE NOT is_deleted), CURRENT_DATE, interval '1 day') d
		),
		grid AS (
			SELECT c.product_pid, days.d, c.stock, COALESCE(mv.net, 0) AS net
			FROM cur c CROSS JOIN days
			LEFT JOIN mv ON mv.product_pid = c.product_pid AND mv.d = days.d
		),
		daily AS (
			-- end of day d = today's stock less what moved after d
			SELECT product_pid, d,
			       GREATEST(0, stock - COALESCE(SUM(net) OVER (PARTITION BY product_pid ORDER BY d DESC
			                                                   ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)) AS qty
			FROM grid
		)
		SELECT to_char(x.d, 'YYYY-MM'), x.product_pid, p.name, p.form_name,
		       substring(upper(p.name) from '(\d+(?:\.\d+)?)\s*ML'),
		       AVG(x.qty)::float8, MAX(x.qty)::float8, (array_agg(x.qty ORDER BY x.d DESC))[1]::float8
		FROM daily x JOIN marg_ede_products p ON p.product_pid = x.product_pid
		GROUP BY 1, 2, 3, 4, 5
		HAVING MAX(x.qty) > 0
		ORDER BY 1, 2`, forms)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FormStockMonth{}
	for rows.Next() {
		var r FormStockMonth
		if err := rows.Scan(&r.Month, &r.PID, &r.Name, &r.Form, &r.SizeML, &r.Avg, &r.Peak, &r.End); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func FormSales(ctx context.Context, db *pgxpool.Pool, forms []string, exGST bool) ([]FormProductMonth, error) {
	rows, err := db.Query(ctx, `
		WITH lines AS (
			SELECT to_char(b.bill_date, 'YYYY-MM') AS month, p.product_pid, p.name, p.form_name,
			       substring(upper(p.name) from '(\d+(?:\.\d+)?)\s*ML') AS ml,
			       b.bill_type = 'R' AS ret,
			       i.qty + i.free AS units,
			       `+lineAmount(exGST)+` AS amt,
			       i.amount - (i.qty + i.free) * COALESCE(st.prate, 0) AS profit,
			       COALESCE(st.prate, 0) = 0 AS uncosted
			FROM marg_ede_bill_items i
			JOIN marg_ede_bills b ON b.voucher = i.voucher
			JOIN marg_ede_products p ON p.product_pid = i.product_pid
			LEFT JOIN LATERAL (
				SELECT s.purchase_rate AS prate FROM marg_ede_stock s
				WHERE s.product_pid = i.product_pid AND COALESCE(s.batch, '') = COALESCE(i.batch, '') AND NOT s.is_deleted
				ORDER BY s.marg_id DESC LIMIT 1
			) st ON TRUE
			WHERE NOT b.is_deleted AND NOT b.is_cancelled AND NOT i.is_deleted AND i.line_kind = 'item'
			  AND ((`+saleCond+`) OR b.bill_type = 'R')
			  AND p.form_name = ANY($1) AND `+notDrySyrup+`
		)
		SELECT month, product_pid, name, form_name, ml,
		       COALESCE(SUM(units) FILTER (WHERE NOT ret), 0)::float8,
		       COALESCE(SUM(amt) FILTER (WHERE NOT ret), 0)::float8,
		       COALESCE(SUM(profit) FILTER (WHERE NOT ret), 0)::float8,
		       COUNT(*) FILTER (WHERE NOT ret AND uncosted)::int,
		       COALESCE(SUM(units) FILTER (WHERE ret), 0)::float8,
		       COALESCE(SUM(amt) FILTER (WHERE ret), 0)::float8,
		       COALESCE(SUM(profit) FILTER (WHERE ret), 0)::float8
		FROM lines
		GROUP BY 1, 2, 3, 4, 5
		ORDER BY 1, 3`, forms)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FormProductMonth{}
	for rows.Next() {
		var r FormProductMonth
		if err := rows.Scan(&r.Month, &r.PID, &r.Name, &r.Form, &r.SizeML, &r.Units, &r.Sales, &r.Profit, &r.Uncosted,
			&r.RetUnits, &r.Returns, &r.RetProfit); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
