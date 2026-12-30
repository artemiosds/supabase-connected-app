import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { db } from "@/lib/db";
import { classifyBasicProfile, type BasicProfile } from "@/lib/basic-mode";
import { useAuth } from "@/hooks/use-auth";
import { useTenant } from "@/hooks/use-tenant";
import { useContractCapabilities } from "@/hooks/use-contract-capabilities";
import { useProcessCapabilities } from "@/hooks/use-process-capabilities";
import type { ProcessCapabilities } from "@/lib/process-permissions";
import type { ContractCapabilities } from "@/lib/contract-permissions";

type BasicModeContextValue = {
  /** Perfil efetivo de navegação. null enquanto carrega (nada é escondido). */
  profile: BasicProfile | null;
  /** Perfil pelo papel, antes da alternância manual de gestor/admin. */
  baseProfile: BasicProfile | null;
  /** Gestor/admin podem alternar entre entrada simples e sistema completo. */
  canToggle: boolean;
  toggle: () => void;
  canCreateDocuments: boolean | null;
  canCreateSuppliers: boolean | null;
  contractCapabilities: ContractCapabilities | null;
  processCapabilities: ProcessCapabilities | null;
};

const BasicModeContext = createContext<BasicModeContextValue | null>(null);
const CHAVE_MODO = "primus:modo-basico-preferencia";

type MembershipRolesRow = {
  membership_roles: { tenant_roles: { slug: string } | null }[] | null;
};

/**
 * Resolve o perfil do Modo Básico a partir do vínculo ativo e das
 * capacidades reais do banco. É camada de apresentação: nenhuma decisão
 * aqui autoriza ação — RLS/RPC continuam sendo a autorização final.
 * Operador fica sempre no modo básico; gestor/admin podem alternar para
 * homologar a entrada simples sem perder o sistema completo.
 */
export function BasicModeProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { selecionado, supportAccess } = useTenant();
  const { capabilities: contractCapabilities } = useContractCapabilities(selecionado?.id);
  const { capabilities: processCapabilities } = useProcessCapabilities(selecionado?.id);
  const [roleSlugs, setRoleSlugs] = useState<string[] | null>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [canCreateDocuments, setCanCreateDocuments] = useState<boolean | null>(null);
  const [canCreateSuppliers, setCanCreateSuppliers] = useState<boolean | null>(null);
  // Leitura síncrona da preferência: sem ela, cada remontagem do layout
  // (troca de tela) voltava ao sistema completo antes do efeito rodar.
  const [preferenciaBasica, setPreferenciaBasica] = useState<boolean | null>(() => {
    try {
      const salvo = window.localStorage.getItem(CHAVE_MODO);
      return salvo === null ? null : salvo === "basico";
    } catch {
      return null;
    }
  });

  useEffect(() => {
    let ativo = true;
    setRoleSlugs(null);
    setCanCreateDocuments(null);
    setCanCreateSuppliers(null);
    const userId = session?.user.id;
    const tenantId = selecionado?.id;
    if (!userId || !tenantId) return;
    // Suporte/plataforma não é vínculo municipal: sistema completo.
    if (supportAccess?.is_agent || supportAccess?.session_id || supportAccess?.is_platform_admin) {
      setIsPlatformAdmin(true);
      setRoleSlugs([]);
      return;
    }
    void (async () => {
      const [adminRes, membershipRes, docRes, supplierRes] = await Promise.all([
        db
          .from("platform_admins")
          .select("user_id")
          .eq("user_id", userId)
          .eq("is_active", true)
          .maybeSingle(),
        db
          .from("tenant_memberships")
          .select("membership_roles(tenant_roles(slug))")
          .eq("tenant_id", tenantId)
          .eq("user_id", userId)
          .eq("status", "active")
          .maybeSingle(),
        db.rpc("get_document_capabilities", { p_tenant_id: tenantId }),
        db.rpc("get_supplier_capabilities", { p_tenant_id: tenantId }),
      ]);
      if (!ativo) return;
      setIsPlatformAdmin(Boolean(adminRes.data));
      const row = membershipRes.data as MembershipRolesRow | null;
      setRoleSlugs(
        membershipRes.error
          ? []
          : (row?.membership_roles ?? [])
              .map((item) => item.tenant_roles?.slug)
              .filter((slug): slug is string => Boolean(slug)),
      );
      setCanCreateDocuments(docRes.error ? null : Boolean(docRes.data?.[0]?.can_create));
      setCanCreateSuppliers(supplierRes.error ? null : Boolean(supplierRes.data?.[0]?.can_create));
    })().catch(() => {
      if (!ativo) return;
      // Falha de leitura não pode prender o usuário: cai no modo básico e o
      // backend continua decidindo cada ação.
      setRoleSlugs([]);
    });
    return () => {
      ativo = false;
    };
  }, [session?.user.id, selecionado?.id, supportAccess]);

  const baseProfile = classifyBasicProfile(roleSlugs, { isPlatformAdmin });
  const canToggle = baseProfile === "completo" || baseProfile === "gestor";
  const profile: BasicProfile | null =
    baseProfile === null
      ? null
      : baseProfile === "basico"
        ? "basico"
        : preferenciaBasica === true
          ? baseProfile === "completo"
            ? "gestor"
            : "gestor"
          : preferenciaBasica === false
            ? "completo"
            : baseProfile;

  const toggle = useCallback(() => {
    setPreferenciaBasica((atual) => {
      const proxima = !(atual ?? profile !== "completo");
      try {
        window.localStorage.setItem(CHAVE_MODO, proxima ? "basico" : "completo");
      } catch {
        // Preferência é conforto visual; falhar ao salvar não quebra a tela.
      }
      return proxima;
    });
  }, [profile]);

  const value = useMemo<BasicModeContextValue>(
    () => ({
      profile,
      baseProfile,
      canToggle,
      toggle,
      canCreateDocuments,
      canCreateSuppliers,
      contractCapabilities,
      processCapabilities,
    }),
    [
      profile,
      baseProfile,
      canToggle,
      toggle,
      canCreateDocuments,
      canCreateSuppliers,
      contractCapabilities,
      processCapabilities,
    ],
  );

  return <BasicModeContext.Provider value={value}>{children}</BasicModeContext.Provider>;
}

export function useBasicMode(): BasicModeContextValue {
  const ctx = useContext(BasicModeContext);
  if (!ctx) {
    return {
      profile: null,
      baseProfile: null,
      canToggle: false,
      toggle: () => undefined,
      canCreateDocuments: null,
      canCreateSuppliers: null,
      contractCapabilities: null,
      processCapabilities: null,
    };
  }
  return ctx;
}
