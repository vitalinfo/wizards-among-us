import { decodeHtmlEntities } from "@/lib/auth/telegramOidc";

// Names stored HTML-escaped by the Telegram OIDC login before it decoded them
// (`Мар&#39;яна`). What `users:decode-names` repairs; see the script.

// Postgres regex (`~*`) for "holds something that looks like an entity" — a
// pre-filter only. Whether a name actually changes is decided by
// decodeHtmlEntities, the same function login uses, so `a &nbsp; b` is
// listed by the query and then left alone.
export const ENTITY_PATTERN = "&(#[0-9]+|#x[0-9a-f]+|[a-z]+);";

export type StoredName = {
  firstName: string | null;
  lastName: string | null;
};

// The decoded pair, or null when decoding changes neither name.
export function decodedNames(name: StoredName): StoredName | null {
  const firstName =
    name.firstName === null ? null : decodeHtmlEntities(name.firstName);
  const lastName =
    name.lastName === null ? null : decodeHtmlEntities(name.lastName);
  return firstName === name.firstName && lastName === name.lastName
    ? null
    : { firstName, lastName };
}
