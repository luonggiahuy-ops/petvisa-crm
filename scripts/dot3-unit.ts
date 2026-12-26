/** Kiểm tra Đợt 3: khóa VAPID, nhận diện loại ca, khung Web Push. Không in khóa bí mật. */
import { buildPushBodyForTest, vapidConfigured } from "../src/lib/web-push.ts";

function parseCaseKind(v: unknown, fallback = "export") {
  const s = String(v || "").trim();
  return s === "import" || s === "export" ? s : fallback;
}
function isImportKey(itemKey: string) {
  return String(itemKey || "").startsWith("imp_");
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

assert(parseCaseKind("import") === "import", "parse import");
assert(parseCaseKind("export") === "export", "parse export");
assert(parseCaseKind("nope") === "export", "parse fallback");
assert(isImportKey("imp_ticket"), "imp key");
assert(isImportKey("imp_health_cert__pet1"), "imp key suffix");
assert(!isImportKey("rabies_cert"), "export key");

const env = {
  VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY || "",
  VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY || "",
  VAPID_SUBJECT: process.env.VAPID_SUBJECT || "mailto:it@petvisa.vn",
} as unknown as Env;

if (!vapidConfigured(env)) {
  // Tải từ .dev.vars nếu chạy ngoài wrangler
  const { readFileSync } = await import("node:fs");
  try {
    const raw = readFileSync(new URL("../.dev.vars", import.meta.url), "utf8");
    for (const line of raw.split("\n")) {
      const m = line.match(/^(VAPID_PUBLIC_KEY|VAPID_PRIVATE_KEY|VAPID_SUBJECT)=(.*)$/);
      if (m) (env as unknown as Record<string, string>)[m[1]] = m[2];
    }
  } catch { /* */ }
}
if (!vapidConfigured(env)) {
  // Máy kiểm thử tự động (GitHub Actions) không có .dev.vars: tạo một cặp khoá VAPID tạm chỉ dùng trong lần chạy này,
  // để vẫn kiểm được khung JWT và mã hoá Web Push bên dưới. Khoá thật của production không liên quan.
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  (env as unknown as Record<string, string>).VAPID_PUBLIC_KEY = Buffer.from(rawPub).toString("base64url");
  (env as unknown as Record<string, string>).VAPID_PRIVATE_KEY = String(jwk.d);
  console.log("dot3-unit: không có khoá VAPID local, dùng cặp khoá tạm cho lần chạy này");
}
assert(vapidConfigured(env), "VAPID đã cấu hình (không in khóa)");
assert((env.VAPID_PUBLIC_KEY || "").startsWith("B"), "public key uncompressed");
assert((env.VAPID_PUBLIC_KEY || "").length >= 80, "public key length");

// Tạo cặp UA giả để kiểm khung mã hóa
const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const uaPub = new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey));
const auth = crypto.getRandomValues(new Uint8Array(16));
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64url");
const { jwt, body } = await buildPushBodyForTest(
  env,
  { endpoint: "https://fcm.googleapis.com/fcm/send/test", p256dh: b64(uaPub), auth: b64(auth) },
  { title: "Petvisa CRM", body: "Kiểm tra" },
);
assert(jwt.split(".").length === 3, "JWT 3 phần");
assert(body.length > 16 + 4 + 1 + 65, "khung aes128gcm đủ dài");
assert(body[16 + 4] === 65, "idlen = 65");
const head = JSON.parse(Buffer.from(jwt.split(".")[0], "base64url").toString());
assert(head.alg === "ES256", "ES256");
console.log("dot3-unit: ok");
