package products

import (
	"encoding/json"
	"log"
	"net/http"
	"time"

	"github.com/gorilla/mux"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PUT /admin/products/{id}/google-indexed — record when Google indexed the
// product's public page: {"indexed_on": "YYYY-MM-DD"}, or {"indexed_on": null}
// to clear it. Only products.google_indexed_at changes, so updated_at and the
// product itself are left as they are.
func SetGoogleIndexedHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			IndexedOn *string `json:"indexed_on"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}
		var at *time.Time
		if body.IndexedOn != nil && *body.IndexedOn != "" {
			d, err := time.ParseInLocation("2006-01-02", *body.IndexedOn, time.FixedZone("IST", 5*3600+1800))
			if err != nil {
				http.Error(w, "indexed_on must be YYYY-MM-DD", http.StatusBadRequest)
				return
			}
			at = &d
		}
		tag, err := db.Exec(r.Context(), `UPDATE products SET google_indexed_at = $2 WHERE id::text = $1`, mux.Vars(r)["id"], at)
		if err != nil {
			log.Printf("set google indexed: %v", err)
			http.Error(w, "could not save", http.StatusInternalServerError)
			return
		}
		if tag.RowsAffected() == 0 {
			http.Error(w, "product not found", http.StatusNotFound)
			return
		}
		var out *string
		if at != nil {
			s := at.Format("2006-01-02")
			out = &s
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"google_indexed_on": out})
	}
}
