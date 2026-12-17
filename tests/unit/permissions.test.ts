import { describe, expect, it } from "vitest";
import {
  can,
  PERMISSIONS,
  ROLES,
  roleAtLeast,
  type Permission,
  type Role,
} from "@/lib/auth/permissions";

/** The matrix from ARCHITECTURE.md §6, written out explicitly. */
const EXPECTED: Record<Permission, Record<Role, boolean>> = {
  "data.view": { owner: true, admin: true, sales_operator: true, viewer: true },
  "leads.write": { owner: true, admin: true, sales_operator: true, viewer: false },
  "pipeline.move": { owner: true, admin: true, sales_operator: true, viewer: false },
  "ai.run": { owner: true, admin: true, sales_operator: true, viewer: false },
  "email.approve": { owner: true, admin: true, sales_operator: true, viewer: false },
  "meetings.book": { owner: true, admin: true, sales_operator: true, viewer: false },
  "data.export": { owner: true, admin: true, sales_operator: true, viewer: false },
  "score.override": { owner: true, admin: true, sales_operator: false, viewer: false },
  "workspace.manage": { owner: true, admin: true, sales_operator: false, viewer: false },
  "workspace.delete": { owner: true, admin: false, sales_operator: false, viewer: false },
};

describe("permission matrix", () => {
  it("covers every permission", () => {
    expect(Object.keys(EXPECTED).sort()).toEqual(Object.keys(PERMISSIONS).sort());
  });

  for (const permission of Object.keys(EXPECTED) as Permission[]) {
    for (const role of ROLES) {
      it(`${role} ${EXPECTED[permission][role] ? "can" : "cannot"} ${permission}`, () => {
        expect(can(role, permission)).toBe(EXPECTED[permission][role]);
      });
    }
  }

  it("denies everything without a role", () => {
    expect(can(null, "data.view")).toBe(false);
    expect(can(undefined, "data.view")).toBe(false);
  });

  it("orders roles like the database enum", () => {
    expect(ROLES).toEqual(["viewer", "sales_operator", "admin", "owner"]);
    expect(roleAtLeast("admin", "sales_operator")).toBe(true);
    expect(roleAtLeast("sales_operator", "admin")).toBe(false);
  });
});
