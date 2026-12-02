type Membership = { tenant_id: string; user_id: string; status: string };

type MembershipResult = {
  data: Membership | null;
  error: unknown;
};

// UX preflight only. primus-ai and its usage RPC remain authoritative.
export async function loadAiForActiveMembership<T>(options: {
  tenantId: string;
  userId: string;
  checkMembership: () => PromiseLike<MembershipResult>;
  isCurrent: () => boolean;
  invoke: () => Promise<T>;
}): Promise<{ allowed: false; reason: string } | { allowed: true; result: T }> {
  const membership = await options.checkMembership();
  if (!options.isCurrent()) return { allowed: false, reason: "" };
  if (membership.error) {
    return {
      allowed: false,
      reason:
        "Não foi possível verificar seu vínculo com a Secretaria. Tente atualizar as permissões.",
    };
  }
  if (
    membership.data?.tenant_id !== options.tenantId ||
    membership.data.user_id !== options.userId ||
    membership.data.status !== "active"
  ) {
    return {
      allowed: false,
      reason:
        "Para usar a IA, sua conta precisa de um vínculo municipal ativo nesta Secretaria. O acesso Master ou de suporte não substitui esse vínculo. Selecione uma Secretaria onde você tenha vínculo ou solicite acesso ao administrador municipal.",
    };
  }
  return { allowed: true, result: await options.invoke() };
}
