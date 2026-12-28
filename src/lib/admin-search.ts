import { normaliseLookupPhone } from "./tingkat";

// Builds the PostgREST `or` filter for staff search boxes. Values are wrapped in double
// quotes, which is how PostgREST escapes `,` `.` `:` and brackets inside a filter; quotes,
// backslashes and wildcard characters the person typed are removed first.

const MAX_LENGTH = 60;

export function cleanSearchTerm(input: string): string {
  return input
    .replace(/["\\%*]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LENGTH);
}

function ilike(column: string, term: string) {
  return `${column}.ilike."%${term}%"`;
}

/** Name, email or mobile; a phone typed as "+65 9123 4567" still matches the saved 8 digits. */
export function customerSearchFilter(input: string): string | null {
  const term = cleanSearchTerm(input);
  if (term.length < 2) return null;
  const parts = [ilike("full_name", term), ilike("email", term)];
  const digits = normaliseLookupPhone(term);
  if (/^\d{3,8}$/.test(digits)) parts.push(ilike("phone", digits));
  return parts.join(",");
}

export function profileSearchFilter(input: string): string | null {
  const term = cleanSearchTerm(input);
  if (term.length < 2) return null;
  return [ilike("full_name", term), ilike("email", term)].join(",");
}

/** Mini Buffet orders: reference, customer name or mobile. */
export function miniBuffetSearchFilter(input: string): string | null {
  const term = cleanSearchTerm(input);
  if (term.length < 2) return null;
  const parts = [ilike("order_reference", term), ilike("customer_name", term)];
  const digits = normaliseLookupPhone(term);
  if (/^\d{3,8}$/.test(digits)) parts.push(ilike("customer_mobile", digits));
  return parts.join(",");
}
