/** Mapping mặc định và gộp nhãn Tally (Việt + Anh). Không phụ thuộc D1. */
import { unionLabelLists, unionLabelMap } from "./tally-map";

export type TallyMapping = {
  customer: Record<string, string[]>;
  pet: Record<string, string[]>;
  destination: string[];
  travel_date?: string[];
  notes?: string[];
  origin_airport?: string[];
  destination_airport?: string[];
  pet_travel_mode?: string[];
  trip_type?: string[];
  flying_with?: string[];
  pet_count?: string[];
  species_values?: Record<string, string[]>;
  travel_mode_values?: Record<string, string[]>;
  file_fields?: "all" | string[];
  create_case?: boolean;
  default_assignee_id?: string | null;
  customer_source?: string;
};

export const DEFAULT_MAPPING: TallyMapping = {
  customer: {
    full_name: ["question_WeEELe", "question_o0Ljd5", "Họ tên ba mẹ", "Họ và tên của bạn", "Họ và tên", "Họ tên", "Tên chủ nuôi", "Tên khách hàng", "Your full name", "Full name", "Name"],
    phone: ["question_Yo04aB", "question_GoAPDQ", "Số Điện Thoại / Zalo", "Số điện thoại (Zalo / WhatsApp / Viber)", "Số điện thoại", "SĐT", "Điện thoại", "Zalo", "Phone number (Zalo / WhatsApp / Viber)", "Phone number", "Phone"],
    email: ["question_61jjgA", "Email (Không bắt buộc)", "Email (Optional)", "Email", "E-mail"],
    city: ["Tỉnh / thành", "Thành phố", "City"],
  },
  pet: {
    name: ["question_p0yyQ1", "Tên bé", "Tên thú cưng", "Pet's name", "Pet name"],
    species: ["question_1bddLg", "Bé là loài?", "Loài", "Bé là chó hay mèo", "Species?", "Species"],
    breed: ["question_MrNNWl", "Bé thuộc giống?", "Giống", "Breed?", "Breed"],
    date_of_birth: ["question_gQddEP", "Tuổi hoặc ngày sinh", "Ngày sinh của bé", "Ngày sinh", "Age or date of birth", "Date of birth"],
    microchip_number: ["question_41PvEX", "Số microchip (15 số)", "Số microchip", "Microchip number (15 digits)", "Microchip number"],
    weight_kg: ["question_JVppQr", "Cân nặng ước tính (kg)", "Cân nặng", "Estimated weight (kg)", "Weight"],
  },
  destination: ["question_v0eelg", "Nước đến", "Điểm đến", "Quốc gia đến", "Destination country", "Destination"],
  travel_date: ["question_b2jjo6", "Ngày bay dự kiến", "Ngày bay", "Expected flight date", "Travel date"],
  notes: ["question_dZaaOr", "Ghi chú thêm (Bạn có muốn nhắn gửi điều gì cho Pet Visa không?)", "Ghi chú thêm", "Ghi chú", "Nhu cầu", "Additional notes", "Notes"],
  origin_airport: ["question_0bBOPy", "Bay đi từ sân bay nào?", "question_z0yYeR", "Sân bay đi (nếu đã biết)", "Sân bay đi", "Departure airport in Vietnam (if known)", "Departure airport (if known)", "Departure airport"],
  destination_airport: ["question_8Jaxe5", "Sân bay đến (nếu đã biết)", "Sân bay đến", "Destination airport (if known)", "Destination airport"],
  pet_travel_mode: ["question_JV8LaR", "Hình thức vận chuyển bé", "How will your pet travel?"],
  trip_type: ["question_7JLLya", "Bạn cần đưa bé đi đâu?", "Where are you taking your pet?"],
  flying_with: ["question_l0e6rk", "Bạn có bay cùng bé không?", "Are you flying with your pet?"],
  pet_count: ["question_k0ee2r", "Số lượng bé", "Number of pets"],
  species_values: { dog: ["chó", "dog", "cún"], cat: ["mèo", "cat"] },
  travel_mode_values: {
    petc: ["petc", "cabin", "đi cùng trên cabin", "khoang khách"],
    avih: ["avih", "hành lý", "ký gửi"],
    cargo: ["cargo", "hàng hóa"],
  },
  file_fields: "all",
  create_case: true,
  default_assignee_id: null,
  customer_source: "website",
};

const CUSTOMER_SOURCES = ["zalo_oa", "facebook", "website", "referral", "other"];

export function validateMapping(input: unknown): TallyMapping {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Mapping phải là một object JSON");
  const m = input as Record<string, unknown>;
  const asList = (v: unknown, name: string): string[] => {
    if (v == null) return [];
    if (typeof v === "string") return [v];
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new Error(`${name} phải là chuỗi hoặc mảng chuỗi`);
    return v as string[];
  };
  const section = (v: unknown, name: string): Record<string, string[]> => {
    if (v == null) return {};
    if (typeof v !== "object" || Array.isArray(v)) throw new Error(`${name} phải là object`);
    const out: Record<string, string[]> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = asList(val, `${name}.${k}`);
    return out;
  };
  const customer = section(m.customer, "customer");
  const pet = section(m.pet, "pet");
  const allowedCustomer = ["full_name", "phone", "email", "city", "zalo_id"];
  const allowedPet = ["name", "species", "breed", "date_of_birth", "microchip_number", "sex", "color", "weight_kg"];
  for (const k of Object.keys(customer)) if (!allowedCustomer.includes(k)) throw new Error(`customer.${k} không hỗ trợ (dùng: ${allowedCustomer.join(", ")})`);
  for (const k of Object.keys(pet)) if (!allowedPet.includes(k)) throw new Error(`pet.${k} không hỗ trợ (dùng: ${allowedPet.join(", ")})`);
  const ff = m.file_fields;
  if (ff != null && ff !== "all" && !Array.isArray(ff)) throw new Error('file_fields phải là "all" hoặc mảng nhãn');
  const src = m.customer_source == null ? "website" : String(m.customer_source);
  if (!CUSTOMER_SOURCES.includes(src)) throw new Error(`customer_source phải là ${CUSTOMER_SOURCES.join(", ")}`);
  const sv = m.species_values == null ? DEFAULT_MAPPING.species_values : section(m.species_values, "species_values");
  const tv = m.travel_mode_values == null ? DEFAULT_MAPPING.travel_mode_values : section(m.travel_mode_values, "travel_mode_values");
  return {
    customer,
    pet,
    destination: asList(m.destination, "destination"),
    travel_date: asList(m.travel_date, "travel_date"),
    notes: asList(m.notes, "notes"),
    origin_airport: asList(m.origin_airport, "origin_airport"),
    destination_airport: asList(m.destination_airport, "destination_airport"),
    pet_travel_mode: asList(m.pet_travel_mode, "pet_travel_mode"),
    trip_type: asList(m.trip_type, "trip_type"),
    flying_with: asList(m.flying_with, "flying_with"),
    pet_count: asList(m.pet_count, "pet_count"),
    species_values: sv,
    travel_mode_values: tv,
    file_fields: (ff == null ? "all" : ff) as "all" | string[],
    create_case: m.create_case == null ? true : Boolean(m.create_case),
    default_assignee_id: m.default_assignee_id ? String(m.default_assignee_id) : null,
    customer_source: src,
  };
}

/** Gộp nhãn mặc định (Việt + Anh) với mapping đã lưu: thêm nhãn mới, giữ key/tuỳ chỉnh của nhân viên. */
export function mergeMapping(stored: TallyMapping, defaults: TallyMapping = DEFAULT_MAPPING): TallyMapping {
  return {
    ...defaults,
    ...stored,
    customer: unionLabelMap(defaults.customer, stored.customer),
    pet: unionLabelMap(defaults.pet, stored.pet),
    destination: unionLabelLists(defaults.destination, stored.destination),
    travel_date: unionLabelLists(defaults.travel_date, stored.travel_date),
    notes: unionLabelLists(defaults.notes, stored.notes),
    origin_airport: unionLabelLists(defaults.origin_airport, stored.origin_airport),
    destination_airport: unionLabelLists(defaults.destination_airport, stored.destination_airport),
    pet_travel_mode: unionLabelLists(defaults.pet_travel_mode, stored.pet_travel_mode),
    trip_type: unionLabelLists(defaults.trip_type, stored.trip_type),
    flying_with: unionLabelLists(defaults.flying_with, stored.flying_with),
    pet_count: unionLabelLists(defaults.pet_count, stored.pet_count),
    species_values: unionLabelMap(defaults.species_values, stored.species_values),
    travel_mode_values: unionLabelMap(defaults.travel_mode_values, stored.travel_mode_values),
    file_fields: stored.file_fields ?? defaults.file_fields,
    create_case: stored.create_case ?? defaults.create_case,
    default_assignee_id: stored.default_assignee_id ?? defaults.default_assignee_id,
    customer_source: stored.customer_source || defaults.customer_source || "website",
  };
}

