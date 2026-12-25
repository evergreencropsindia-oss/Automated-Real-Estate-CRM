/** Compares numbers typed with or without a country code (last 10 digits). */
export const phoneKey = (phone: string) => phone.replace(/\D/g, "").slice(-10);
export const samePhone = (a: string, b: string) => !!phoneKey(a) && phoneKey(a) === phoneKey(b);
