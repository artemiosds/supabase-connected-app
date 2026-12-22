export function isInvitationExpired(
  status: string,
  expiresAt: string,
  nowMs = Date.now(),
): boolean {
  if (status === "expired") return true;
  return status === "pending" && Date.parse(expiresAt) <= nowMs;
}

/** A successful transport is not proof that the provider accepted an invitation. */
export function isInvitationDispatchConfirmed(result: unknown): boolean {
  if (typeof result !== "object" || result === null) return false;
  return (
    "status" in result &&
    result.status === "pending" &&
    "invitation_id" in result &&
    typeof result.invitation_id === "string" &&
    result.invitation_id.trim().length > 0
  );
}
