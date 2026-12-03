package userauth

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"github.com/gorilla/mux"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/cache"
	"github.com/lavanyaarora/server/internal/middleware"
	"github.com/lavanyaarora/server/internal/models"
)

// Staff roles (migration 205): GET /admin/staff-roles lists them;
// POST/PUT/DELETE /admin/staff-roles[/{id}] manage them; PUT
// /admin/employees/{id}/staff-role gives an employee one (or none). Changing a
// role's permissions refreshes every member's access at once.

func ListStaffRolesHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		roles, err := models.ListStaffRoles(r.Context(), db)
		if err != nil {
			log.Printf("list staff roles: %v", err)
			http.Error(w, "could not load the roles", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"roles": roles})
	}
}

func SaveStaffRoleHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := 0
		if v, ok := mux.Vars(r)["id"]; ok {
			id, _ = strconv.Atoi(v)
		}
		var body struct {
			Name        string   `json:"name"`
			Description string   `json:"description"`
			Permissions []string `json:"permissions"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}
		if strings.TrimSpace(body.Name) == "" {
			http.Error(w, "give the role a name", http.StatusBadRequest)
			return
		}
		for _, p := range body.Permissions {
			if !models.IsValidPermission(p) {
				http.Error(w, "invalid permission: "+p, http.StatusBadRequest)
				return
			}
		}
		newID, err := models.SaveStaffRole(r.Context(), db, id, body.Name, body.Description, body.Permissions)
		if errors.Is(err, models.ErrRoleNameTaken) {
			http.Error(w, err.Error(), http.StatusConflict)
			return
		}
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(w, "role not found", http.StatusNotFound)
			return
		}
		if err != nil {
			log.Printf("save staff role: %v", err)
			http.Error(w, "could not save the role", http.StatusInternalServerError)
			return
		}
		refreshMembers(r, db, rdb, newID)
		models.LogAction(r.Context(), db, sendEmailActorID(r), "staff_role.saved", "staff_role", nil,
			fmt.Sprintf("Saved role %s: %s", strings.TrimSpace(body.Name), strings.Join(body.Permissions, ", ")))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]int{"id": newID})
	}
}

func DeleteStaffRoleHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, _ := strconv.Atoi(mux.Vars(r)["id"])
		members, _ := models.StaffRoleMembers(r.Context(), db, id)
		if err := models.DeleteStaffRole(r.Context(), db, id); err != nil {
			log.Printf("delete staff role: %v", err)
			http.Error(w, "could not delete the role", http.StatusInternalServerError)
			return
		}
		for _, u := range members {
			middleware.InvalidatePermissions(r.Context(), rdb, u)
		}
		models.LogAction(r.Context(), db, sendEmailActorID(r), "staff_role.deleted", "staff_role", nil, fmt.Sprintf("Deleted role %d", id))
		w.WriteHeader(http.StatusNoContent)
	}
}

func SetEmployeeStaffRoleHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid user id", http.StatusBadRequest)
			return
		}
		var body struct {
			RoleID *int `json:"role_id"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}
		if err := models.SetEmployeeStaffRole(r.Context(), db, userID, body.RoleID); err != nil {
			log.Printf("set employee staff role: %v", err)
			http.Error(w, "could not set the role", http.StatusInternalServerError)
			return
		}
		middleware.InvalidatePermissions(r.Context(), rdb, userID)
		desc := "Took away their staff role"
		if body.RoleID != nil {
			desc = fmt.Sprintf("Gave staff role %d", *body.RoleID)
		}
		models.LogAction(r.Context(), db, sendEmailActorID(r), "employee.staff_role_changed", "user", &userID, desc)
		role, _ := models.GetEmployeeStaffRole(r.Context(), db, userID)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"staff_role": role})
	}
}

// a role's members get its new permissions at once, not after the cache runs out
func refreshMembers(r *http.Request, db *pgxpool.Pool, rdb *cache.Client, roleID int) {
	members, err := models.StaffRoleMembers(r.Context(), db, roleID)
	if err != nil {
		return
	}
	for _, u := range members {
		middleware.InvalidatePermissions(r.Context(), rdb, u)
	}
}
