package cheques

import (
	"log"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/cheques"
)

// GET /admin/cheques/activity?actor=&action=&supplier=&from=&to=&search=&page=
// — the register's activity log, newest first, 100 a page, with the people
// in it (for the filter).
func ActivityHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		page, _ := strconv.Atoi(q.Get("page"))
		if page < 1 {
			page = 1
		}
		const size = 100
		list, total, people, err := cheques.ListActivity(r.Context(), db, cheques.ActivityFilter{
			Actor: q.Get("actor"), Action: q.Get("action"), Supplier: q.Get("supplier"),
			From: q.Get("from"), To: q.Get("to"), Search: q.Get("search"),
			Limit: size, Offset: (page - 1) * size,
		})
		if err != nil {
			log.Printf("cheque activity: %v", err)
			http.Error(w, "could not load the activity", http.StatusInternalServerError)
			return
		}
		writeJSON(w, map[string]any{"activity": list, "total": total, "people": people, "page": page, "page_size": size})
	}
}
