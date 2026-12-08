const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function newId(prefix?: string): string {
  const id = ulid();
  return prefix ? `${prefix}_${id.toLowerCase()}` : id;
}

export function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** ULID tối giản (thời gian + 16 byte ngẫu nhiên, mã Crockford). */
export function ulid(): string {
  let time = Date.now();
  let timePart = "";
  for (let i = 0; i < 10; i++) {
    timePart = CROCKFORD[time % 32] + timePart;
    time = Math.floor(time / 32);
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let acc = 0n;
  for (const b of bytes) acc = (acc << 8n) + BigInt(b);
  let randPart = "";
  for (let i = 0; i < 16; i++) {
    randPart = CROCKFORD[Number(acc % 32n)] + randPart;
    acc /= 32n;
  }
  return timePart + randPart;
}
