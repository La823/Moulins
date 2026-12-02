package products

import (
	"context"
	"encoding/json"
	"log"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lavanyaarora/server/internal/utils"
)

// GET /admin/products/table — the redesigned admin products list: one lean
// row per product for the whole catalogue (a few hundred rows), so the page
// can search, filter, sort and count on the client with no reloads. Adds
// what staff open a product to check — MRP, the current Marg batch with
// its expiry and stock, licence, warehouse zone, how complete its content
// is — without touching the shared /admin/products list the storefront
// and mobile app also use.
type tableRow struct {
	ID            string   `json:"id"`
	ProductID     *int     `json:"product_id"`
	Name          string   `json:"name"`
	Price         *float64 `json:"price"`
	MRP           *float64 `json:"mrp"`
	MOQ           *int     `json:"moq"`
	Active        bool     `json:"is_active"`
	Form          *string  `json:"product_form"`
	MargCode      *string  `json:"marg_code"`
	InventoryCode *string  `json:"inventory_code"`
	LicenceID     *int     `json:"licence_type_id"`
	Licence       *string  `json:"licence"`
	Zone          *string  `json:"zone"`
	Categories    []string `json:"categories"`
	Tags          []string `json:"tags"`
	Thumb         *string  `json:"thumb"`
	Images        int      `json:"images"`
	VisualAids    int      `json:"visual_aids"`
	HasCardThumb  bool     `json:"has_card_thumb"`
	// content the mobile app shows, filled or not
	Content map[string]bool `json:"content"`
	// the current Marg batch (or, if none is marked, the earliest-expiring
	// one in stock) and the stock across all live batches
	Batch     *string  `json:"batch"`
	BatchExp  *string  `json:"batch_exp"` // YYYY-MM-DD
	BatchMRP  *float64 `json:"batch_mrp"`
	Stock     *float64 `json:"stock"`
	Batches   int      `json:"batches"`
	UpdatedAt string   `json:"updated_at"`
	// when Google indexed the public page (YYYY-MM-DD, IST); null: not indexed
	GoogleIndexedOn *string `json:"google_indexed_on"`
}

const tableSQL = `
WITH img AS (
  SELECT product_id,
         count(*) FILTER (WHERE NOT hidden) AS n,
         count(*) FILTER (WHERE visual_aid) AS va,
         (array_agg(image_key ORDER BY sort_order, created_at) FILTER (WHERE NOT hidden))[1] AS first_key
  FROM product_images GROUP BY product_id
), cats AS (
  SELECT pc.product_id, array_agg(c.name ORDER BY c.name) AS names
  FROM product_categories pc JOIN categories c ON c.id = pc.category_id GROUP BY pc.product_id
), tg AS (
  SELECT pt.product_id, array_agg(t.name ORDER BY t.name) AS names
  FROM product_tags pt JOIN tags t ON t.id = pt.tag_id GROUP BY pt.product_id
), b AS (
  SELECT m.base_code, b.curbatch, b.exp, b.mrp, b.stock, b.is_current,
         row_number() OVER (PARTITION BY m.base_code
           ORDER BY b.is_current DESC, (b.stock > 0) DESC, NULLIF(trim(b.exp), '') ASC NULLS LAST, b.curbatch) AS rn,
         sum(b.stock) OVER (PARTITION BY m.base_code) AS total_stock,
         count(*) OVER (PARTITION BY m.base_code) AS n
  FROM margmaster_product_batches b
  JOIN margmaster_products m ON m.id = b.margmaster_product_id
  WHERE NOT b.is_deleted AND NOT coalesce(m.is_deleted, false)
)
SELECT p.id::text, p.product_id, p.name, p.price::float8, p.mrp::float8, p.moq, p.is_active,
       p.product_form, NULLIF(p.marg_code, ''), p.inventory_code, p.licence_type_id, lt.name, z.code,
       coalesce(cats.names, '{}'), coalesce(tg.names, '{}'),
       coalesce(p.thumb_key, img.first_key), coalesce(img.n, 0)::int, coalesce(img.va, 0)::int, p.thumb_key IS NOT NULL,
       coalesce(trim(p.description), '') <> '', coalesce(trim(p.key_benefits), '') <> '',
       coalesce(trim(p.key_ingredients), '') <> '', coalesce(trim(p.direction_for_use), '') <> '',
       coalesce(trim(p.safety_information), '') <> '', coalesce(trim(p.edetailing), '') <> '',
       coalesce(p.audio_key, '') <> '',
       b.curbatch, NULLIF(trim(b.exp), ''), b.mrp::float8, b.total_stock::float8, coalesce(b.n, 0)::int,
       to_char(p.updated_at, 'YYYY-MM-DD"T"HH24:MI:SS'),
       to_char(p.google_indexed_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')
FROM products p
LEFT JOIN product_licence_types lt ON lt.id = p.licence_type_id
LEFT JOIN product_forms f ON f.id = p.product_form_id
LEFT JOIN warehouse_zones z ON z.id = f.zone_id
LEFT JOIN img ON img.product_id = p.id
LEFT JOIN cats ON cats.product_id = p.id
LEFT JOIN tg ON tg.product_id = p.id
LEFT JOIN b ON b.base_code = p.marg_code AND b.rn = 1
ORDER BY lower(p.name)`

func loadTable(ctx context.Context, db *pgxpool.Pool) ([]tableRow, error) {
	rows, err := db.Query(ctx, tableSQL)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []tableRow{}
	for rows.Next() {
		var t tableRow
		var thumbKey, exp *string
		var desc, benefits, ingr, dir, safety, edet, audio bool
		if err := rows.Scan(&t.ID, &t.ProductID, &t.Name, &t.Price, &t.MRP, &t.MOQ, &t.Active,
			&t.Form, &t.MargCode, &t.InventoryCode, &t.LicenceID, &t.Licence, &t.Zone,
			&t.Categories, &t.Tags, &thumbKey, &t.Images, &t.VisualAids, &t.HasCardThumb,
			&desc, &benefits, &ingr, &dir, &safety, &edet, &audio,
			&t.Batch, &exp, &t.BatchMRP, &t.Stock, &t.Batches, &t.UpdatedAt, &t.GoogleIndexedOn); err != nil {
			return nil, err
		}
		if thumbKey != nil && *thumbKey != "" {
			u := utils.GetPublicURL(*thumbKey)
			t.Thumb = &u
		}
		// Marg writes expiry as YYYYMMDD
		if exp != nil && len(*exp) == 8 {
			e := (*exp)[0:4] + "-" + (*exp)[4:6] + "-" + (*exp)[6:8]
			t.BatchExp = &e
		}
		t.Content = map[string]bool{
			"description": desc, "benefits": benefits, "ingredients": ingr,
			"directions": dir, "safety": safety, "edetailing": edet, "audio": audio,
			"images": t.Images > 0,
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func ProductTableHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rows, err := loadTable(r.Context(), db)
		if err != nil {
			log.Printf("products table: %v", err)
			http.Error(w, "could not load products", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"products": rows})
	}
}
