import {
  randomBytes,
  scrypt as scryptCallback,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

const KEY_LEN = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, KEY_LEN, SCRYPT_OPTIONS, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

// Pre-computed dummy salt/hash used to equalize timing when a login email does not exist
// or belongs to a wallet-only account without a scrypt password hash.
const DUMMY_SALT = "00112233445566778899aabbccddeeff";

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt)).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export async function verifyPasswordAsync(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    await runDummyPasswordCheck(password);
    return false;
  }
  const [, salt, hexHash] = parts;
  if (!salt || !/^[0-9a-f]+$/i.test(hexHash)) {
    await runDummyPasswordCheck(password);
    return false;
  }

  const derived = await scryptAsync(password, salt);
  const expected = Buffer.from(hexHash, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export async function runDummyPasswordCheck(password: string): Promise<void> {
  try {
    await scryptAsync(password || "dummy", DUMMY_SALT);
  } catch {
    // ignore
  }
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, KEY_LEN, SCRYPT_OPTIONS).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexHash] = parts;
  if (!salt || !/^[0-9a-f]+$/i.test(hexHash)) return false;

  const derived = scryptSync(password, salt, KEY_LEN, SCRYPT_OPTIONS);
  const expected = Buffer.from(hexHash, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}
