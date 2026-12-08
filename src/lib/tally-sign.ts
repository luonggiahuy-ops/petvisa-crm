/** Xác minh chữ ký webhook Tally. Không phụ thuộc D1. */

/** Xác minh header Tally-Signature = base64(HMAC-SHA256(body, secret)). */
export async function verifyTallySignature(rawBody: string, signature: string | null | undefined, secret: string): Promise<boolean> {
  if (!signature) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const candidates = [rawBody];
  try {
    const re = JSON.stringify(JSON.parse(rawBody));
    if (re !== rawBody) candidates.push(re);
  } catch {
    // body không phải JSON: chỉ so với nguyên văn
  }
  for (const body of candidates) {
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
    let bin = "";
    for (const b of mac) bin += String.fromCharCode(b);
    if (timingSafeEqual(btoa(bin), signature.trim())) return true;
  }
  return false;
}

/** Thử lần lượt các secret (cùng secret cho 2 form, hoặc secret riêng từng form). */
export async function verifyTallySignatureAny(rawBody: string, signature: string | null | undefined, secrets: string[]): Promise<boolean> {
  for (const secret of secrets) {
    if (secret && await verifyTallySignature(rawBody, signature, secret)) return true;
  }
  return false;
}

/** Lấy danh sách secret từ env, không log giá trị. Hỗ trợ TALLY_SIGNING_SECRET, _2, và TALLY_SIGNING_SECRETS (phân tách bằng dấu phẩy). */
export function tallySigningSecrets(env: { TALLY_SIGNING_SECRET?: string; TALLY_SIGNING_SECRET_2?: string; TALLY_SIGNING_SECRETS?: string }): string[] {
  const out: string[] = [];
  const add = (raw?: string) => {
    for (const part of String(raw || "").split(/[\s,]+/)) {
      if (part && !out.includes(part)) out.push(part);
    }
  };
  add(env.TALLY_SIGNING_SECRET);
  add(env.TALLY_SIGNING_SECRET_2);
  add(env.TALLY_SIGNING_SECRETS);
  return out;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
