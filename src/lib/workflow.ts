import { first } from "./db";
import type { AppUser, Role } from "./types";

export type TransitionRule = {
  id: string;
  from_stage: string;
  to_stage: string;
  allowed_roles: string;
};

export async function findTransition(
  db: D1Database,
  fromStage: string,
  toStage: string,
): Promise<TransitionRule | null> {
  return first<TransitionRule>(
    db,
    "SELECT id, from_stage, to_stage, allowed_roles FROM workflow_transitions WHERE from_stage = ? AND to_stage = ?",
    fromStage,
    toStage,
  );
}

export function roleAllowed(user: AppUser, allowedRolesJson: string): boolean {
  if (user.role === "admin") return true;
  let allowed: Role[] = [];
  try {
    allowed = JSON.parse(allowedRolesJson) as Role[];
  } catch {
    allowed = [];
  }
  return allowed.includes(user.role);
}
