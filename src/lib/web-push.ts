/** Web Push (RFC 8291 / 8292) dùng Web Crypto, chạy được trên Workers. */

export type PushSubscriptionRow = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type PushPayload = {
  title: string;
  body?: string;
  url?: string;
  tag?: string;
};

function b64urlToBytes(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64url(buf: ArrayBuffer | Uint8Array): string {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

export function vapidConfigured(env: Env): boolean {
  return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
}

export function vapidPublicKey(env: Env): string | null {
  return env.VAPID_PUBLIC_KEY || null;
}

async function hkdf(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource }, key, length * 8));
}

/** Tham số ECDH: lúc chạy Workers đọc khoá "public" (theo chuẩn WebCrypto); bộ khai báo kiểu lại đặt tên "$public".
 *  Giữ "public" để chạy đúng, chỉ ép kiểu cho trình kiểm tra. KHÔNG đổi thành "$public". */
function ecdhParams(pub: CryptoKey): Parameters<SubtleCrypto["deriveBits"]>[0] {
  return { name: "ECDH", public: pub } as unknown as Parameters<SubtleCrypto["deriveBits"]>[0];
}

async function encryptPayload(sub: PushSubscriptionRow, payload: string): Promise<Uint8Array> {
  const uaPub = b64urlToBytes(sub.p256dh);
  const auth = b64urlToBytes(sub.auth);
  if (uaPub.length !== 65 || auth.length !== 16) throw new Error("Đăng ký push không hợp lệ");
  const asPair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const asPub = new Uint8Array((await crypto.subtle.exportKey("raw", asPair.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey("raw", uaPub as BufferSource, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits(ecdhParams(uaKey), asPair.privateKey, 256));
  const ikm = await hkdf(secret, auth, concat(utf8("WebPush: info\0"), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(ikm, salt, utf8("Content-Encoding: nonce\0"), 12);
  const cekKey = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["encrypt"]);
  const padded = concat(utf8(payload), new Uint8Array([0x02]));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as BufferSource }, cekKey, padded as BufferSource));
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([asPub.length]), asPub, cipher);
}

async function vapidJwt(env: Env, aud: string): Promise<string> {
  const pub = b64urlToBytes(env.VAPID_PUBLIC_KEY!);
  const d = env.VAPID_PRIVATE_KEY!;
  const x = bytesToB64url(pub.slice(1, 33));
  const y = bytesToB64url(pub.slice(33, 65));
  const jwk: JsonWebKey = { kty: "EC", crv: "P-256", x, y, d, ext: true };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const header = bytesToB64url(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = bytesToB64url(utf8(JSON.stringify({
    aud,
    exp: now + 12 * 3600,
    sub: env.VAPID_SUBJECT || "mailto:it@petvisa.vn",
  })));
  const signing = utf8(`${header}.${payload}`);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, signing as BufferSource));
  return `${header}.${payload}.${bytesToB64url(sig)}`;
}

export type PushSendResult = { ok: boolean; status: number; gone: boolean; error?: string };

export async function sendWebPush(env: Env, sub: PushSubscriptionRow, data: PushPayload): Promise<PushSendResult> {
  if (!vapidConfigured(env)) return { ok: false, status: 0, gone: false, error: "Chưa cấu hình VAPID" };
  let origin: string;
  try { origin = new URL(sub.endpoint).origin; } catch { return { ok: false, status: 0, gone: true, error: "endpoint không hợp lệ" }; }
  const jwt = await vapidJwt(env, origin);
  const body = await encryptPayload(sub, JSON.stringify({
    title: data.title,
    body: data.body || "",
    url: data.url || "/",
    tag: data.tag || "",
  }));
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
      TTL: "86400",
      Urgency: "high",
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
    },
    body: body as unknown as BodyInit,
  });
  const gone = res.status === 404 || res.status === 410;
  if (!res.ok) {
    const err = await res.text().catch(() => "");
    return { ok: false, status: res.status, gone, error: err.slice(0, 300) };
  }
  return { ok: true, status: res.status, gone: false };
}

/** Tạo JWT + khung mã hóa (không gửi) để kiểm tra cục bộ. */
export async function buildPushBodyForTest(env: Env, sub: PushSubscriptionRow, data: PushPayload): Promise<{ jwt: string; body: Uint8Array }> {
  const origin = new URL(sub.endpoint).origin;
  const jwt = await vapidJwt(env, origin);
  const body = await encryptPayload(sub, JSON.stringify({ title: data.title, body: data.body || "", url: data.url || "/" }));
  return { jwt, body };
}
