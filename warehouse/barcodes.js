// A scanner often acts as a keyboard. Preserve leading zeros and reject extra
// characters. Accept the spacing used on the printed human-readable line.
export function normaliseBarcode(input) {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!/^(?:\d{16}|\d{4}(?: \d{4}){3})$/.test(value)) return null;
  const digits = value.replaceAll(" ", "");
  if (!digits.startsWith("96")) return null;
  const sum = [...digits].reduce((n, x, i) => n + Number(x) * (i % 2 ? 1 : 3), 0);
  return sum % 10 === 0 ? digits : null;
}

export function spacedBarcode(digits) {
  return digits.match(/.{4}/g).join(" ");
}
