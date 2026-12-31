/** Compares numbers typed with or without a country code (last 10 digits). */
export const phoneKey = (phone: string) => phone.replace(/\D/g, "").slice(-10);
export const samePhone = (a: string, b: string) => !!phoneKey(a) && phoneKey(a) === phoneKey(b);

const MOBILE_RE = /^[6-9]\d{9}$/;

/** True for a 10-digit Indian mobile number, with or without a +91/91/0 prefix. */
export function isValidMobile(raw: string): boolean {
  const digits = String(raw || "").replace(/\D/g, "");
  const last10 = digits.length > 10 ? digits.slice(-10) : digits;
  return MOBILE_RE.test(last10);
}

/** Formats a valid Indian mobile number as "+91 XXXXXXXXXX"; returns the trimmed input unchanged if invalid. */
export function formatMobile(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  const last10 = digits.length > 10 ? digits.slice(-10) : digits;
  return MOBILE_RE.test(last10) ? `+91 ${last10}` : String(raw || "").trim();
}
