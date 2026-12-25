import { createHmac, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import {
  isSheetQuotaError,
  SHEET_QUOTA_ERROR_MESSAGE,
  SheetQuotaError,
  sheetsConfigured,
} from "./sheets-db";
import {
  createMember,
  ensureBootstrapAdmin,
  ensureDefaultSettings,
  findMemberByLogin,
  hashPassword as storeHashPassword,
  updateMember,
  verifyPassword,
} from "./sheets-store";

const derive = promisify(scrypt);

export type Account = {
  email: string;
  username?: string;
  name: string;
  role: string;
  passwordHash: string;
};

/** Login-only authentication is always enforced. */
export function privateAccessEnabled(): boolean {
  return true;
}

export function sessionSecret(): string {
  const envSecret = process.env.CRM_SESSION_SECRET || "";
  if (envSecret.length >= 32) return envSecret;
  if (sheetsConfigured()) {
    return createHmac("sha256", "estateflow-session-v1")
      .update(
        `${process.env.GOOGLE_PRIVATE_KEY}:${process.env.GOOGLE_SPREADSHEET_ID}`,
      )
      .digest("hex");
  }
  return "";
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
      .map((a) => ({
        ...a,
        email: a.email.trim().toLowerCase(),
        username:
          typeof a.username === "string" ? a.username.trim() : undefined,
      }));
  } catch {
    return [];
  }
}

/** Private sign-in needs a session secret (>= 32 chars); users live in Google Sheets Members or CRM_AUTH_ACCOUNTS. */
export const accessReady = () => sessionSecret().length >= 32;

export const envManagedEmail = (identifier: string) => {
  const norm = identifier.trim().toLowerCase();
  if (!norm) return false;
  return accounts().some(
    (a) =>
      a.email === norm ||
      (a.username && a.username.toLowerCase() === norm),
  );
};

export async function hashPassword(password: string): Promise<string> {
  return storeHashPassword(password);
}

export function passwordProblem(password: string): string {
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 128) return "Use at most 128 characters.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "Include both letters and numbers.";
  }
  return "";
}

function signature(value: string): string {
  const secret = sessionSecret();
  if (!secret) throw new Error("Private access has not been configured.");
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function issueSession(identifier: string): string {
  if (!accessReady()) {
    throw new Error("Private access has not been configured.");
  }
  const payload = Buffer.from(
    JSON.stringify({
      email: identifier,
      expires: Date.now() + 12 * 60 * 60 * 1000,
    }),
  ).toString("base64url");
  return `${payload}.${signature(payload)}`;
}

type CookieReader = { get: (name: string) => { value: string } | undefined };

export async function resolveViewer(jar: CookieReader): Promise<number | null> {
  if (!accessReady() || !sheetsConfigured()) return null;
  const token = jar.get("estateflow-session")?.value || "";
  if (!token || token.length > 1800) return null;
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return null;
  const check = signature(payload);
  if (
    Buffer.byteLength(check) !== Buffer.byteLength(mac) ||
    !timingSafeEqual(Buffer.from(check), Buffer.from(mac))
  ) {
    return null;
  }
  let ident = "";
  try {
    const claim = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    ident =
      typeof claim.email === "string"
        ? claim.email.trim()
        : typeof claim.username === "string"
          ? claim.username.trim()
          : "";
    if (!ident || !Number.isFinite(claim.expires) || claim.expires <= Date.now()) {
      return null;
    }
  } catch {
    return null;
  }
  const norm = ident.toLowerCase();
  const account = accounts().find(
    (a) =>
      a.email === norm ||
      (a.username && a.username.toLowerCase() === norm),
  );
  let member: Awaited<ReturnType<typeof findMemberByLogin>>;
  try {
    member = await findMemberByLogin(ident);
  } catch (err) {
    if (isSheetQuotaError(err)) {
      throw err instanceof SheetQuotaError
        ? err
        : new SheetQuotaError(SHEET_QUOTA_ERROR_MESSAGE);
    }
    throw err;
  }
  if (!member || !member.active) return null;
  if (account) return member.role === account.role ? member.id : null;
  return member.passwordHash ? member.id : null;
}

export async function authenticate(
  identifier: string,
  password: string,
): Promise<string | null> {
  if (!accessReady() || !sheetsConfigured() || password.length > 512) {
    return null;
  }
  const normalized = identifier.trim().toLowerCase();
  if (!normalized) return null;

  await ensureBootstrapAdmin();
  await ensureDefaultSettings();

  const account = accounts().find(
    (a) =>
      a.email === normalized ||
      (a.username && a.username.toLowerCase() === normalized),
  );

  if (account) {
    const [salt, hash] = account.passwordHash.split(":");
    const candidate = (await derive(password, salt, 64)) as Buffer;
    const expected = Buffer.from(hash || "", "hex");
    const ok =
      expected.length === candidate.length &&
      timingSafeEqual(candidate, expected);
    if (!ok) return null;

    const existing =
      (await findMemberByLogin(account.email)) ||
      (account.username ? await findMemberByLogin(account.username) : null);
    if (existing) {
      await updateMember(existing.id, {
        name: account.name,
        role: account.role,
        username: existing.username || account.username || "",
      });
    } else {
      await createMember({
        name: account.name,
        username: account.username || account.email.split("@")[0],
        email: account.email,
        role: account.role,
        color: "sage",
        title: "Team member",
        phone: "",
        serviceAreas: "",
        active: true,
        monthlyTarget: 0,
        personalWhatsapp: "",
        worksheetOptIn: false,
        passwordHash: account.passwordHash,
      });
    }
    return account.username || account.email;
  }

  const member = await findMemberByLogin(normalized);
  if (!member || !member.active || !member.passwordHash) {
    // Perform a dummy scrypt derivation to reduce timing side-channel variance.
    await derive(password, "0".repeat(32), 64);
    return null;
  }

  const ok = await verifyPassword(password, member.passwordHash);
  if (!ok) return null;

  return member.username || member.email;
}
