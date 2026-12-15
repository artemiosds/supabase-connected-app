export type TenantAccessRecord = {
  id: string;
  cnpj?: string | null;
  status: string;
  commercial_status: string;
  trial_starts_at: string | null;
  trial_ends_at: string | null;
  enabled_modules: Record<string, boolean> | null;
};

export function isTenantInGoodStanding(
  tenant: Pick<
    TenantAccessRecord,
    "status" | "commercial_status" | "trial_starts_at" | "trial_ends_at"
  >,
  now: Date = new Date(),
): boolean {
  if (tenant.status !== "active") return false;
  if (tenant.commercial_status === "active") return true;
  if (tenant.commercial_status !== "trial") return false;

  const startsAt = tenant.trial_starts_at ? new Date(tenant.trial_starts_at) : null;
  const endsAt = tenant.trial_ends_at ? new Date(tenant.trial_ends_at) : null;
  if (!startsAt || Number.isNaN(startsAt.getTime()) || now < startsAt) return false;
  if (!endsAt || Number.isNaN(endsAt.getTime()) || now >= endsAt) return false;
  return true;
}

export function hasAnyEnabledModule(
  modules: Record<string, boolean> | null | undefined,
  requiredAny: readonly string[],
): boolean {
  if (!modules) return false;
  return requiredAny.some((mod) =>
    mod === "pca" || mod === "relatorios" ? modules[mod] !== false : modules[mod] === true,
  );
}

/**
 * Decodifica o nível de garantia (aal) de um JWT já verificado via auth.getUser().
 */
export function hasJwtAal2(jwtToken: string): boolean {
  const parts = jwtToken.split(".");
  if (parts.length !== 3 || !parts[1]) return false;
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
    const jsonText = atob(padded);
    const payload = JSON.parse(jsonText) as { aal?: unknown };
    return payload.aal === "aal2";
  } catch {
    return false;
  }
}

export function constantTimeEquals(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let index = 0; index < length; index += 1) {
    diff |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return diff === 0;
}

export function normalizeAppOrigin(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return "";
    if (
      parsed.protocol !== "https:" &&
      !(
        parsed.protocol === "http:" &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
      )
    ) {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}
