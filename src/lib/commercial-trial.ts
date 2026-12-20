import { db, carregarTodasAsPaginas } from "@/lib/db";
import type { Database } from "@/integrations/supabase/types";

export type PublicCommercialPlan =
  Database["public"]["Functions"]["list_public_commercial_plans"]["Returns"][number];
export type TrialRequest = Database["public"]["Tables"]["platform_trial_requests"]["Row"];

export async function loadPublicPlans(): Promise<PublicCommercialPlan[]> {
  const { data, error } = await db.rpc("list_public_commercial_plans");
  if (error) throw new Error("Catálogo indisponível no momento. Tente novamente mais tarde.");
  return data ?? [];
}

export async function loadMyTrialRequest(userId: string): Promise<TrialRequest | null> {
  const { data, error } = await db
    .from("platform_trial_requests")
    .select("*")
    .eq("requester_id", userId)
    .maybeSingle();
  if (error) throw new Error("Não foi possível consultar a solicitação. Tente novamente.");
  return data;
}

export async function submitTrialRequest(name: string, plan: string) {
  const { error } = await db.rpc("submit_platform_trial_request", {
    p_organization_name: name.trim(),
    p_plan_id: plan,
  });
  if (error) throw new Error(error.message);
}

export async function loadTrialRequests() {
  return carregarTodasAsPaginas<TrialRequest>((start, end) =>
    db
      .from("platform_trial_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id")
      .range(start, end),
  );
}

export async function reviewTrialRequest(id: string, approve: boolean) {
  const { error } = await db.rpc("review_platform_trial_request", {
    p_request_id: id,
    p_approve: approve,
  });
  if (error) throw new Error(error.message);
}
