import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useTenant } from "@/hooks/use-tenant";
import { getTenantAccessState } from "@/lib/commercial-access";
import { db } from "@/lib/db";
import {
  defaultSidebarPreferences,
  parseSidebarPreferences,
  type SidebarPreferences,
} from "@/lib/sidebar-preferences";

type Counts = Partial<Record<string, number>>;
type NavigationState = {
  preferences: SidebarPreferences;
  ready: boolean;
  update: (change: (current: SidebarPreferences) => SidebarPreferences) => void;
  counts: Counts;
  isPlatformAdmin: boolean;
  isPlatformStaff: boolean;
};
const SidebarContext = createContext<NavigationState | null>(null);
const EMPTY = defaultSidebarPreferences();

export function SidebarNavigationProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { selecionado, loading, supportAccess } = useTenant();
  const userId = session?.user.id ?? "";
  const tenantId = selecionado?.id ?? "";
  const scope = userId ? `primus:sidebar:v1:${userId}:${tenantId || "no-tenant"}` : "";
  const [state, setState] = useState({ scope: "", preferences: EMPTY });
  const [summary, setSummary] = useState<{ scope: string; counts: Counts }>({
    scope: "",
    counts: {},
  });
  const [platformAccess, setPlatformAccess] = useState({
    userId: "",
    admin: false,
    staff: false,
  });

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let request = 0;

    async function refreshAccess() {
      const current = ++request;
      try {
        const { data: admin, error } = await db
          .from("platform_admins")
          .select("user_id")
          .eq("user_id", userId)
          .eq("is_active", true)
          .maybeSingle();
        if (!active || current !== request) return;
        if (error) throw error;
        if (admin) {
          setPlatformAccess({ userId, admin: true, staff: false });
          return;
        }
        const { data: staff, error: staffError } = await db.rpc("get_my_platform_staff_access");
        if (!active || current !== request) return;
        if (staffError) throw staffError;
        setPlatformAccess({
          userId,
          admin: false,
          staff: staff?.[0]?.is_staff === true && staff[0]?.staff_status === "active",
        });
      } catch {
        if (active && current === request) {
          setPlatformAccess({ userId, admin: false, staff: false });
        }
      }
    }

    const refresh = () => void refreshAccess();
    refresh();
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
      window.clearInterval(timer);
    };
  }, [userId]);

  const ready = !!scope && state.scope === scope;
  const preferences = ready ? state.preferences : EMPTY;
  const update = useCallback(
    (change: (current: SidebarPreferences) => SidebarPreferences) => {
      setState((current) => {
        if (current.scope !== scope || !scope) return current;
        const preferences = change(current.preferences);
        return preferences === current.preferences ? current : { scope, preferences };
      });
    },
    [scope],
  );

  useEffect(() => {
    let preferences = defaultSidebarPreferences();
    if (scope) {
      try {
        preferences = parseSidebarPreferences(window.localStorage.getItem(scope));
      } catch {
        // Browser storage is optional.
      }
    }
    setState({ scope, preferences });
  }, [scope]);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(scope, JSON.stringify(preferences));
    } catch {
      // Keep preferences in memory when browser storage is unavailable.
    }
  }, [scope, ready, preferences]);

  const enabled =
    !loading &&
    !!userId &&
    !!selecionado &&
    getTenantAccessState(selecionado) === "allowed" &&
    !supportAccess?.is_agent &&
    !supportAccess?.session_id;
  const contractsEnabled = enabled && selecionado?.enabled_modules["contratos"] === true;
  useEffect(() => {
    let active = true;
    let request = 0;
    setSummary({ scope: "", counts: {} });
    if (!enabled || !tenantId) return;
    async function load() {
      const currentRequest = ++request;
      const limit = new Date();
      limit.setDate(limit.getDate() + 7);
      const [flows, renewals] = await Promise.allSettled([
        db
          .from("workflow_instances")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId)
          .eq("assigned_to", userId)
          .eq("status", "em_andamento")
          .not("due_date", "is", null)
          .lte("due_date", limit.toISOString().slice(0, 10)),
        contractsEnabled
          ? db
              .from("contract_renewal_checklist_items")
              .select("id", { count: "exact", head: true })
              .eq("tenant_id", tenantId)
              .eq("assigned_user_id", userId)
              .in("status", ["pending", "in_progress"])
          : Promise.resolve(null),
      ]);
      if (!active || currentRequest !== request) return;
      const counts: Counts = {};
      if (flows.status === "fulfilled" && !flows.value.error && flows.value.count !== null) {
        counts["/fluxos"] = flows.value.count;
      }
      if (
        renewals.status === "fulfilled" &&
        renewals.value &&
        !renewals.value.error &&
        renewals.value.count !== null
      ) {
        counts["/contratos"] = renewals.value.count;
      }
      setSummary({ scope, counts });
    }
    const refresh = () => {
      void load().catch(() => {
        if (active) setSummary({ scope, counts: {} });
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("primus:renewal-followup", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("primus:renewal-followup", refresh);
    };
  }, [scope, enabled, tenantId, userId, contractsEnabled]);

  return (
    <SidebarContext.Provider
      value={{
        preferences,
        ready,
        update,
        counts: enabled && summary.scope === scope ? summary.counts : {},
        isPlatformAdmin: !!userId && platformAccess.userId === userId && platformAccess.admin,
        isPlatformStaff: !!userId && platformAccess.userId === userId && platformAccess.staff,
      }}
    >
      {children}
    </SidebarContext.Provider>
  );
}

export function useSidebarNavigation() {
  const state = useContext(SidebarContext);
  if (!state) throw new Error("SidebarNavigationProvider ausente");
  return state;
}
