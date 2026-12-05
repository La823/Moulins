package margede

import (
	"log"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/margede"
)

// GET /admin/marg-analysis/forms?group=liquids[&gst=0] — this year's sales of
// a group of product forms, by month and product (see margede.FormSales).
func FormSalesHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		group := r.URL.Query().Get("group")
		if group == "" {
			group = "liquids"
		}
		forms, ok := margede.FormGroups[group]
		if !ok {
			http.Error(w, "unknown form group", http.StatusBadRequest)
			return
		}
		rows, err := margede.FormSales(r.Context(), db, forms, exGST(r))
		if err != nil {
			log.Printf("form sales: %v", err)
			http.Error(w, "could not build the report", http.StatusInternalServerError)
			return
		}
		stock, err := margede.FormStock(r.Context(), db, forms)
		if err != nil {
			log.Printf("form stock: %v", err)
			http.Error(w, "could not build the report", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"group": group, "forms": forms, "rows": rows, "stock": stock})
	}
}
