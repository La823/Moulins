package userauth

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/google/uuid"
	"github.com/gorilla/mux"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/cache"
	"github.com/lavanyaarora/server/internal/middleware"
	"github.com/lavanyaarora/server/internal/models"
)

func ListAvailablePermissionsHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"permissions": models.ValidPermissions,
		})
	}
}

func GetPermissionsHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid user id", http.StatusBadRequest)
			return
		}

		// their own permissions (what PUT sets), and apart, what their staff
		// role adds — so saving what was read never copies the role's in
		perms, err := models.GetOwnPermissions(r.Context(), db, userID)
		if err != nil {
			log.Printf("get permissions error: %v", err)
			http.Error(w, "could not fetch permissions", http.StatusInternalServerError)
			return
		}
		out := map[string]any{"permissions": perms}
		if role, err := models.GetEmployeeStaffRole(r.Context(), db, userID); err == nil && role != nil {
			out["staff_role"] = role
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(out)
	}
}

func SetPermissionsHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid user id", http.StatusBadRequest)
			return
		}

		var body struct {
			Permissions []string `json:"permissions"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}

		for _, p := range body.Permissions {
			if !models.IsValidPermission(p) {
				http.Error(w, "invalid permission: "+p, http.StatusBadRequest)
				return
			}
		}

		if err := models.SetPermissions(r.Context(), db, userID, body.Permissions); err != nil {
			log.Printf("set permissions error: %v", err)
			http.Error(w, "could not update permissions", http.StatusInternalServerError)
			return
		}

		middleware.InvalidatePermissions(r.Context(), rdb, userID)
		models.LogAction(r.Context(), db, sendEmailActorID(r), "employee.permissions_changed", "user", &userID, fmt.Sprintf("Set permissions: %s", strings.Join(body.Permissions, ", ")))

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string][]string{"permissions": body.Permissions})
	}
}
