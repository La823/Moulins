package models

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Staff roles (migration 205): a named set of permissions — Sales, Accounts,
// Purchase… — given to employees. An employee may do what their role allows
// plus their own permissions (GetPermissions, HasPermission).

type StaffRole struct {
	ID          int      `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Permissions []string `json:"permissions"`
	Members     int      `json:"members"`
}

var ErrRoleNameTaken = errors.New("a role with that name already exists")

// ListStaffRoles: every role with its permissions and how many have it.
func ListStaffRoles(ctx context.Context, db *pgxpool.Pool) ([]StaffRole, error) {
	rows, err := db.Query(ctx, `
		SELECT r.id, r.name, r.description,
		       coalesce((SELECT array_agg(permission ORDER BY permission) FROM staff_role_permissions WHERE role_id = r.id), '{}'),
		       (SELECT count(*) FROM employee_staff_roles WHERE role_id = r.id)::int
		FROM staff_roles r ORDER BY lower(r.name)`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []StaffRole{}
	for rows.Next() {
		var r StaffRole
		if err := rows.Scan(&r.ID, &r.Name, &r.Description, &r.Permissions, &r.Members); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// SaveStaffRole creates the role (id 0) or updates it, with its permissions.
func SaveStaffRole(ctx context.Context, db *pgxpool.Pool, id int, name, description string, permissions []string) (int, error) {
	name = strings.TrimSpace(name)
	tx, err := db.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)
	var taken bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM staff_roles WHERE lower(name) = lower($1) AND id <> $2)`, name, id).Scan(&taken); err != nil {
		return 0, err
	}
	if taken {
		return 0, ErrRoleNameTaken
	}
	if id == 0 {
		if err := tx.QueryRow(ctx, `INSERT INTO staff_roles (name, description) VALUES ($1, $2) RETURNING id`, name, strings.TrimSpace(description)).Scan(&id); err != nil {
			return 0, err
		}
	} else {
		tag, err := tx.Exec(ctx, `UPDATE staff_roles SET name = $2, description = $3, updated_at = now() WHERE id = $1`, id, name, strings.TrimSpace(description))
		if err != nil {
			return 0, err
		}
		if tag.RowsAffected() == 0 {
			return 0, pgx.ErrNoRows
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM staff_role_permissions WHERE role_id = $1`, id); err != nil {
		return 0, err
	}
	for _, p := range permissions {
		if _, err := tx.Exec(ctx, `INSERT INTO staff_role_permissions (role_id, permission) VALUES ($1, $2) ON CONFLICT DO NOTHING`, id, p); err != nil {
			return 0, err
		}
	}
	return id, tx.Commit(ctx)
}

// DeleteStaffRole removes the role; its employees keep only their own permissions.
func DeleteStaffRole(ctx context.Context, db *pgxpool.Pool, id int) error {
	_, err := db.Exec(ctx, `DELETE FROM staff_roles WHERE id = $1`, id)
	return err
}

// StaffRoleMembers: the employees who have the role (to refresh their access).
func StaffRoleMembers(ctx context.Context, db *pgxpool.Pool, id int) ([]uuid.UUID, error) {
	rows, err := db.Query(ctx, `SELECT user_id FROM employee_staff_roles WHERE role_id = $1`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []uuid.UUID{}
	for rows.Next() {
		var u uuid.UUID
		if err := rows.Scan(&u); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

// GetEmployeeStaffRole: the employee's role with its permissions, or nil.
func GetEmployeeStaffRole(ctx context.Context, db *pgxpool.Pool, userID uuid.UUID) (*StaffRole, error) {
	var r StaffRole
	err := db.QueryRow(ctx, `
		SELECT r.id, r.name, r.description,
		       coalesce((SELECT array_agg(permission ORDER BY permission) FROM staff_role_permissions WHERE role_id = r.id), '{}')
		FROM employee_staff_roles er JOIN staff_roles r ON r.id = er.role_id
		WHERE er.user_id = $1`, userID).Scan(&r.ID, &r.Name, &r.Description, &r.Permissions)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &r, nil
}

// SetEmployeeStaffRole gives the employee a role, or takes it away (roleID nil).
func SetEmployeeStaffRole(ctx context.Context, db *pgxpool.Pool, userID uuid.UUID, roleID *int) error {
	if roleID == nil {
		_, err := db.Exec(ctx, `DELETE FROM employee_staff_roles WHERE user_id = $1`, userID)
		return err
	}
	_, err := db.Exec(ctx, `
		INSERT INTO employee_staff_roles (user_id, role_id) VALUES ($1, $2)
		ON CONFLICT (user_id) DO UPDATE SET role_id = EXCLUDED.role_id, updated_at = now()`, userID, *roleID)
	return err
}
