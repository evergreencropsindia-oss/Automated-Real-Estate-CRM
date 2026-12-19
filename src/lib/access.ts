import { db } from "@/db";
import { members } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);
export type Account = {
  email: string;
  name: string;
  role: string;
  passwordHash: string;
};
export function privateAccessEnabled() {
  return !!(
    process.env.CRM_AUTH_ACCOUNTS ||
    process.env.CRM_PRIVATE_WORKSPACE === "true" ||
    process.env.META_ACCESS_TOKEN ||
    process.env.GOOGLE_LEAD_KEY ||
    process.env.LEAD_WEBHOOK_SECRET ||
    process.env.WHATSAPP_TOKEN
  );
}
export function accounts(): Account[] {
  try {
    const rows: unknown = JSON.parse(process.env.CRM_AUTH_ACCOUNTS || "[]");
    if (!Array.isArray(rows)) return [];
    return rows
      .filter(
        (a): a is Account =>
          typeof a?.email === "string" &&
          typeof a.name === "string" &&
          ["Admin", "Staff", "Channel Partner"].includes(a.role) &&
          /^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(a.passwordHash),
      )
      .map((a) => ({ ...a, email: a.email.trim().toLowerCase() }));
  } catch {
    return [];
  }
}
/** Private sign-in needs a session secret; users may come from CRM_AUTH_ACCOUNTS or be created in the app. */
export const accessReady = () => (process.env.CRM_SESSION_SECRET || "").length >= 32;
export const envManagedEmail = (email: string) => accounts().some((a) => a.email === email.trim().toLowerCase());
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = (await derive(password, salt, 64)) as Buffer;
  return `${salt}:${hash.toString("hex")}`;
}
export function passwordProblem(password: string) {
  if (password.length < 10) return "Use at least 10 characters.";
  if (password.length > 128) return "Use at most 128 characters.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Include both letters and numbers.";
  return "";
}
function signature(value: string) {
  return createHmac("sha256", process.env.CRM_SESSION_SECRET!)
    .update(value)
    .digest("base64url");
}
export function issueSession(email: string) {
  if (!accessReady())
    throw new Error("Private access has not been configured.");
  const payload = Buffer.from(
    JSON.stringify({ email, expires: Date.now() + 12 * 60 * 60 * 1000 }),
  ).toString("base64url");
  return `${payload}.${signature(payload)}`;
}
type CookieReader = { get: (name: string) => { value: string } | undefined };
export async function resolveViewer(jar: CookieReader) {
  if (!privateAccessEnabled())
    return Number(jar.get("estateflow-view")?.value || 0);
  if (!accessReady()) return null;
  const token = jar.get("estateflow-session")?.value || "";
  if (token.length > 1800) return null;
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return null;
  const check = signature(payload);
  if (
    Buffer.byteLength(check) !== Buffer.byteLength(mac) ||
    !timingSafeEqual(Buffer.from(check), Buffer.from(mac))
  )
    return null;
  try {
    const claim = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (typeof claim.email !== "string" || !Number.isFinite(claim.expires) || claim.expires <= Date.now()) return null;
    const account = accounts().find((a) => a.email === claim.email);
    const [member] = await db.select().from(members).where(eq(members.email, claim.email)).limit(1);
    if (!member || !member.active) return null;
    if (account) return member.role === account.role ? member.id : null;
    return member.passwordHash ? member.id : null;
  } catch {
    return null;
  }
}
export async function authenticate(email: string, password: string) {
  if (!accessReady() || password.length > 512) return null;
  const normalized = email.trim().toLowerCase();
  const account = accounts().find((a) => a.email === normalized);
  const [dbUser] = account ? [] : await db.select().from(members).where(eq(members.email, normalized)).limit(1);
  const stored = account?.passwordHash || (dbUser?.active ? dbUser.passwordHash : "") || `${"0".repeat(32)}:${"0".repeat(128)}`;
  const [salt, hash] = stored.split(":");
  const candidate = (await derive(password, salt, 64)) as Buffer;
  const expected = Buffer.from(hash || "", "hex");
  const ok = expected.length === candidate.length && timingSafeEqual(candidate, expected);
  if (!ok || (!account && !dbUser?.passwordHash)) return null;
  if (!account) return dbUser!.email;
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(851935)`);
    const [existing] = await tx.select().from(members).where(eq(members.email, account.email)).limit(1);
    if (existing) await tx.update(members).set({ name: account.name, role: account.role }).where(eq(members.id, existing.id));
    else await tx.insert(members).values({ name: account.name, email: account.email, role: account.role });
  });
  return account.email;
}
