/**
 * Single source of truth for who can do what (ARCHITECTURE.md §6). Used for UI
 * gating and server checks; RLS policies in the database are the backstop and
 * mirror these minimum roles.
 */
export const ROLES = ["viewer", "sales_operator", "admin", "owner"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  viewer: "Viewer",
  sales_operator: "Sales operator",
  admin: "Admin",
  owner: "Owner",
};

/** Minimum role required for each action. */
export const PERMISSIONS = {
  "data.view": "viewer",
  "leads.write": "sales_operator",
  "pipeline.move": "sales_operator",
  "ai.run": "sales_operator",
  "email.approve": "sales_operator",
  "meetings.book": "sales_operator",
  "data.export": "sales_operator",
  "score.override": "admin",
  "workspace.manage": "admin",
  "workspace.delete": "owner",
} as const satisfies Record<string, Role>;

export type Permission = keyof typeof PERMISSIONS;

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function roleAtLeast(role: Role, min: Role): boolean {
  return ROLES.indexOf(role) >= ROLES.indexOf(min);
}

export function can(role: Role | null | undefined, permission: Permission): boolean {
  return role != null && roleAtLeast(role, PERMISSIONS[permission]);
}
