-- Staff roles: a named set of permissions (Sales, Accounts, Purchase…) set up
-- once and given to employees. What an employee may do is their role's
-- permissions plus any of their own (employee_permissions, unchanged).
-- One role per employee, kept in its own table so users is untouched.
CREATE TABLE IF NOT EXISTS staff_roles (
    id          serial PRIMARY KEY,
    name        text NOT NULL UNIQUE,
    description text NOT NULL DEFAULT '',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS staff_role_permissions (
    role_id    int  NOT NULL REFERENCES staff_roles(id) ON DELETE CASCADE,
    permission text NOT NULL,
    PRIMARY KEY (role_id, permission)
);

CREATE TABLE IF NOT EXISTS employee_staff_roles (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    role_id    int  NOT NULL REFERENCES staff_roles(id) ON DELETE CASCADE,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employee_staff_roles_role ON employee_staff_roles(role_id);
