// Fallback temporário enquanto migrations já versionadas ainda não foram
// aplicadas no banco: só schema ausente degrada; erro real continua visível.
const MISSING_SCHEMA_CODES = new Set([
  "42703",
  "42P01",
  "42883",
  "PGRST202",
  "PGRST204",
  "PGRST205",
]);

export const AMENDMENT_LINK_UNAVAILABLE_MESSAGE =
  "Vínculo aditivo↔minuta indisponível aguardando migration. Aplique as migrations de 29/12/2026 para gerar a minuta a partir do aditivo.";
export const COMMITMENTS_UNAVAILABLE_MESSAGE =
  "Saldo financeiro indisponível aguardando migration. Aplique as migrations de 29/12/2026 para registrar empenhos.";

type SchemaErrorLike = { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };

export function isMissingSchemaError(error: unknown, identifiers: string[] = []): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message, details, hint } = error as SchemaErrorLike;
  const text = [message, details, hint]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();
  const mentionsIdentifier =
    identifiers.length === 0 ||
    identifiers.some((identifier) => text.includes(identifier.toLowerCase()));
  if (!mentionsIdentifier) return false;
  if (typeof code === "string" && MISSING_SCHEMA_CODES.has(code.toUpperCase())) return true;
  return (
    text.includes("schema cache") ||
    text.includes("does not exist") ||
    text.includes("could not find the") ||
    text.includes("undefined column") ||
    text.includes("undefined table") ||
    text.includes("undefined function")
  );
}
