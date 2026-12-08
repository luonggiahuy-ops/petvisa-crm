export type Role = "admin" | "sales" | "document_staff" | "operation" | "viewer" | "accountant";

export type AppUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: "active" | "disabled";
  user_kind?: "internal" | "partner";
  partner_org?: string | null;
  is_accountant?: number | boolean;
  /** Role gốc trong bảng users (role = "accountant" khi bật cờ Kế toán). */
  base_role?: string;
  /** Quyền hiệu lực, nạp một lần mỗi request từ role_permissions. */
  permissions?: string[];
};

export const CASE_STAGES = [
  "lead",
  "consult_quote",
  "deposit",
  "documents",
  "operation",
  "flight",
  "complete",
] as const;

export type CaseStage = (typeof CASE_STAGES)[number];

export const PRIMARY_SOURCES = [
  "fanpage_hotline",
  "clinic",
  "returning_customer",
  "agent_director",
] as const;

export type PrimarySource = (typeof PRIMARY_SOURCES)[number];

export const DIFFICULTY_LEVELS = ["easy", "medium", "hard"] as const;

export const DOC_TYPES = [
  "microchip_cert",
  "rabies_vaccine",
  "titer",
  "health_cert",
  "import_permit",
  "quarantine_permit",
  "cdc_endorsement",
  "airline_booking",
  "pet_space_booking",
  "owner_id",
  "other",
] as const;

export type DocType = (typeof DOC_TYPES)[number];
