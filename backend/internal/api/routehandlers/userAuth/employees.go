package userauth

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"

	"github.com/google/uuid"
	"github.com/gorilla/mux"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/lavanyaarora/server/internal/cache"
	"github.com/lavanyaarora/server/internal/models"
	"github.com/lavanyaarora/server/internal/utils"
)

type EmployeeDetailResponse struct {
	ID              uuid.UUID `json:"id"`
	PhoneNumber     string    `json:"phone_number"`
	Username        *string   `json:"username,omitempty"`
	Email           *string   `json:"email,omitempty"`
	PlainPassword   *string   `json:"plain_password,omitempty"`
	Role            string    `json:"role"`
	IsPhoneVerified bool      `json:"is_phone_verified"`
	LastLoginAt     *string   `json:"last_login_at,omitempty"`
	CreatedAt       string    `json:"created_at"`
	Permissions     []string  `json:"permissions"` // their own; what their role adds is in staff_role
	// their staff role (migration 205), with its permissions; absent if none
	StaffRole  *models.StaffRole `json:"staff_role,omitempty"`
	StaffGroup      *string   `json:"staff_group,omitempty"` // "dispatch" for the dispatch team
}

func GetEmployeeDetailHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid user id", http.StatusBadRequest)
			return
		}

		user, err := models.GetUserByIDFull(r.Context(), db, userID)
		if err != nil {
			log.Printf("get employee detail error: %v", err)
			http.Error(w, "employee not found", http.StatusNotFound)
			return
		}

		if user.Role != "employee" && user.Role != "admin" {
			http.Error(w, "user is not staff", http.StatusBadRequest)
			return
		}

		perms, err := models.GetOwnPermissions(r.Context(), db, userID)
		if err != nil {
			log.Printf("get employee permissions error: %v", err)
			perms = []string{}
		}
		staffRole, err := models.GetEmployeeStaffRole(r.Context(), db, userID)
		if err != nil {
			log.Printf("get employee staff role error: %v", err)
		}

		resp := EmployeeDetailResponse{
			ID:              user.ID,
			PhoneNumber:     user.PhoneNumber,
			Username:        user.Username,
			Email:           user.Email,
			PlainPassword:   user.PlainPassword,
			Role:            user.Role,
			IsPhoneVerified: user.IsPhoneVerified,
			CreatedAt:       user.CreatedAt.Format("2006-01-02T15:04:05Z07:00"),
			Permissions:     perms,
			StaffRole:       staffRole,
			StaffGroup:      user.StaffGroup,
		}

		if user.LastLoginAt != nil {
			s := user.LastLoginAt.Format("2006-01-02T15:04:05Z07:00")
			resp.LastLoginAt = &s
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(resp)
	}
}

func UpdateEmployeePasswordHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid user id", http.StatusBadRequest)
			return
		}

		var body struct {
			Password string `json:"password"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}
		if err := utils.ValidatePasswordStrength(body.Password); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		if err := models.UpdateUserPassword(r.Context(), db, userID, body.Password); err != nil {
			log.Printf("update employee password error: %v", err)
			http.Error(w, "could not update password", http.StatusInternalServerError)
			return
		}

		rdb.Del(r.Context(), fmt.Sprintf("user:%s", userID))
		models.LogAction(r.Context(), db, sendEmailActorID(r), "employee.password_changed", "user", &userID, "Changed an employee's password")

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"message": "password updated"})
	}
}

// PUT /admin/employees/{id}/email — admin sets/changes an employee's or
// fellow admin's email. Empty string clears it.
func UpdateEmployeeEmailHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid user id", http.StatusBadRequest)
			return
		}

		var body struct {
			Email string `json:"email"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}

		if err := models.UpdateEmail(r.Context(), db, userID, body.Email); err != nil {
			log.Printf("update employee email error: %v", err)
			http.Error(w, "could not update email", http.StatusInternalServerError)
			return
		}

		rdb.Del(r.Context(), fmt.Sprintf("user:%s", userID))
		models.LogAction(r.Context(), db, sendEmailActorID(r), "employee.email_changed", "user", &userID, fmt.Sprintf("Changed an employee's email to %s", body.Email))

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"message": "email updated"})
	}
}

// PUT /admin/employees/{id}/role — promote an employee to admin (or demote an
// admin back to employee). The caller's own current session token keeps its
// old role until they log in again, since role lives in the JWT claims.
func UpdateEmployeeRoleHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid user id", http.StatusBadRequest)
			return
		}

		var body struct {
			Role string `json:"role"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}
		if body.Role != "admin" && body.Role != "employee" {
			http.Error(w, "role must be 'admin' or 'employee'", http.StatusBadRequest)
			return
		}

		user, err := models.GetUserByID(r.Context(), db, userID)
		if err != nil {
			log.Printf("update employee role lookup error: %v", err)
			http.Error(w, "user not found", http.StatusNotFound)
			return
		}
		if user.Role != "employee" && user.Role != "admin" {
			http.Error(w, "user is not staff", http.StatusBadRequest)
			return
		}

		if err := models.UpdateUserRole(r.Context(), db, userID, body.Role); err != nil {
			log.Printf("update employee role error: %v", err)
			http.Error(w, "could not update role", http.StatusInternalServerError)
			return
		}

		rdb.Del(r.Context(), fmt.Sprintf("user:%s", userID))
		models.LogAction(r.Context(), db, sendEmailActorID(r), "employee.role_changed", "user", &userID, fmt.Sprintf("Changed an employee's role to %s", body.Role))

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"message": "role updated", "role": body.Role})
	}
}

func DeleteEmployeeHandler(db *pgxpool.Pool, rdb *cache.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid user id", http.StatusBadRequest)
			return
		}

		user, err := models.GetUserByID(r.Context(), db, userID)
		if err != nil {
			log.Printf("delete employee lookup error: %v", err)
			http.Error(w, "employee not found", http.StatusNotFound)
			return
		}
		if user.Role != "employee" {
			http.Error(w, "user is not an employee", http.StatusBadRequest)
			return
		}

		if err := models.DeleteUser(r.Context(), db, userID); err != nil {
			log.Printf("delete employee error: %v", err)
			http.Error(w, "could not delete employee", http.StatusInternalServerError)
			return
		}

		rdb.Del(r.Context(), fmt.Sprintf("user:%s", userID))
		models.LogAction(r.Context(), db, sendEmailActorID(r), "employee.deleted", "user", &userID, fmt.Sprintf("Deleted employee %s (%s)", displayNameOrPhone(user), user.PhoneNumber))

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"message": "employee deleted"})
	}
}

func displayNameOrPhone(u *models.User) string {
	if u.Username != nil && *u.Username != "" {
		return *u.Username
	}
	return u.PhoneNumber
}

// GET /admin/employees/{id}/audit-log — this employee/admin's own recorded
// actions, most recent first (not exhaustive — only the higher-signal
// mutating actions get logged; see models.LogAction call sites).
func GetEmployeeAuditLogHandler(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, err := uuid.Parse(mux.Vars(r)["id"])
		if err != nil {
			http.Error(w, "invalid user id", http.StatusBadRequest)
			return
		}

		entries, err := models.ListAuditLogByActor(r.Context(), db, userID, 50)
		if err != nil {
			log.Printf("get employee audit log error: %v", err)
			http.Error(w, "could not fetch audit log", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"entries": entries})
	}
}
