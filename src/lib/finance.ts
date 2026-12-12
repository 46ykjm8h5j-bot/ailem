import { languages, type Lang } from "@/i18n";
// Use Turkish's matching numeric separators when a webview lacks Azerbaijani ICU data.
const financeLocale: Record<Lang, string> = { az: "tr-TR", en: "en-GB", ru: "ru-RU", tr: "tr-TR" };
export type MinorAmount = number | bigint;
export function asMinor(amount: MinorAmount): bigint {
  if (typeof amount === "bigint") return amount;
  if (!Number.isSafeInteger(amount)) throw new Error("Money must be safe integer minor units");
  return BigInt(amount);
}
export const decimalSeparator = (lang: Lang) =>
  new Intl.NumberFormat(financeLocale[lang])
    .formatToParts(1.1)
    .find((part) => part.type === "decimal")?.value ?? ".";
export function formatMinor(amount: MinorAmount, lang: Lang): string {
  const value = asMinor(amount);
  const absolute = value < 0n ? -value : value;
  const whole = new Intl.NumberFormat(financeLocale[lang], { maximumFractionDigits: 0 }).format(
    absolute / 100n,
  );
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  return `${value < 0n ? "−" : ""}${whole}${decimalSeparator(lang)}${fraction} ${languages[lang]["fin.currency"]}`;
}
export function minorToInput(amount: MinorAmount, lang: Lang): string {
  const minor = asMinor(amount);
  return `${minor / 100n}${decimalSeparator(lang)}${(minor % 100n).toString().padStart(2, "0")}`;
}
/** Parse digits as integers; never round a third decimal or pass money through a float. */
export function parseMinorInput(input: string, lang: Lang): bigint | null {
  const decimal = decimalSeparator(lang);
  const group = new Intl.NumberFormat(financeLocale[lang])
    .formatToParts(1000)
    .find((part) => part.type === "group")?.value;
  let normalized = input.trim().replace(/[\s\u00a0\u202f]/g, "");
  if (group && group !== decimal) normalized = normalized.split(group).join("");
  normalized = normalized.replace(decimal, ".");
  if (!/^\d+(?:\.\d{0,2})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  if (!whole) return null;
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0") || "0");
}
export const requiresAmountConfirmation = (amount: MinorAmount) => asMinor(amount) > 100_000_000n;
export const budgetStatus = (spent: number, limit: number): "onTrack" | "near" | "over" =>
  spent > limit ? "over" : spent * 100 >= limit * 80 ? "near" : "onTrack";
