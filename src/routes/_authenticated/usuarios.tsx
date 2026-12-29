import { createFileRoute } from "@tanstack/react-router";
import { CounterValue } from "@/components/counter-value";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Copy,
  Ellipsis,
  Eye,
  Loader2,
  LockKeyhole,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserRound,
  UserX,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  filtrarPermissaoPorTexto,
  gerarSlugPerfilPersonalizado,
  selecionarPapelPadraoConvite,
  traduzirModuloPermissao,
} from "@/lib/access-profiles";
import {
  calcularVagasUsuarios,
  filtrarConvites,
  podeAlterarStatusMembro,
} from "@/lib/tenant-settings-helpers";
import { isInvitationDispatchConfirmed, isInvitationExpired } from "@/lib/invitations";
import { db } from "@/lib/db";
import { useAuth } from "@/hooks/use-auth";
import { useTenant } from "@/hooks/use-tenant";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Tables } from "@/integrations/supabase/types";

export const Route = createFileRoute("/_authenticated/usuarios")({
  head: () => ({ meta: [{ title: "Usuários e permissões — Primus Gestão" }] }),
  component: Usuarios,
});

type Membership = Tables<"tenant_memberships">;
type TenantRole = Tables<"tenant_roles">;
type Convite = Pick<
  Tables<"tenant_invitations">,
  "id" | "invited_email" | "role_id" | "status" | "expires_at"
>;
type Membro = Membership & {
  profiles?: { full_name: string } | null;
  membership_roles?: { role_id: string; tenant_roles?: { name: string; slug: string } | null }[];
};
type Capabilities = {
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_assign_role: boolean;
  can_suspend: boolean;
};
type Candidate = { user_id: string; full_name: string };

function Usuarios() {
  const { selecionado } = useTenant();
  const { session } = useAuth();
  const [membros, setMembros] = useState<Membro[]>([]);
  const [cargaPorUsuario, setCargaPorUsuario] = useState<
    Record<string, { processos: number; contratos: number }>
  >({});
  const [papeis, setPapeis] = useState<TenantRole[]>([]);
  const [convites, setConvites] = useState<Convite[]>([]);
  const [capacidades, setCapacidades] = useState<Capabilities>({
    can_view: false,
    can_create: false,
    can_edit: false,
    can_assign_role: false,
    can_suspend: false,
  });
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [dialogoAberto, setDialogoAberto] = useState(false);
  const [dialogoConviteAberto, setDialogoConviteAberto] = useState(false);
  const [nomeConvite, setNomeConvite] = useState("");
  const [emailConvite, setEmailConvite] = useState("");
  const [papelConviteId, setPapelConviteId] = useState("");
  const [enviandoConvite, setEnviandoConvite] = useState(false);
  const [erroConvite, setErroConvite] = useState<string | null>(null);
  const envioConviteEmCurso = useRef(false);
  const [cancelandoConviteId, setCancelandoConviteId] = useState<string | null>(null);
  const [membroEmEdicao, setMembroEmEdicao] = useState<Membro | null>(null);
  const [novoPapelId, setNovoPapelId] = useState("");
  const [salvandoPapel, setSalvandoPapel] = useState(false);
  const [email, setEmail] = useState("");
  const [candidato, setCandidato] = useState<Candidate | null>(null);
  const [papelId, setPapelId] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [vinculando, setVinculando] = useState(false);
  const [busca, setBusca] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("todos");
  const [filtroPapel, setFiltroPapel] = useState("todos");
  const [canManageRoles, setCanManageRoles] = useState(false);
  const [permissionCatalog, setPermissionCatalog] = useState<
    { id: string; code: string; name: string; description: string; module: string }[]
  >([]);
  const [rolePermissionRows, setRolePermissionRows] = useState<
    { role_id: string; permission_id: string }[]
  >([]);
  const [roleDialogOpen, setRoleDialogOpen] = useState(false);
  const [roleEditing, setRoleEditing] = useState<TenantRole | null>(null);
  const [roleReadOnly, setRoleReadOnly] = useState(false);
  const [roleSearch, setRoleSearch] = useState("");
  const [roleName, setRoleName] = useState("");
  const [roleSlug, setRoleSlug] = useState("");
  const [roleDescription, setRoleDescription] = useState("");
  const [selectedPermissionIds, setSelectedPermissionIds] = useState<string[]>([]);
  const [savingRole, setSavingRole] = useState(false);
  const [deletingRoleId, setDeletingRoleId] = useState<string | null>(null);
  const [abaAtiva, setAbaAtiva] = useState<"equipe" | "convites" | "perfis">("equipe");
  const [suspenderAlvo, setSuspenderAlvo] = useState<Membro | null>(null);
  const [alterandoStatusId, setAlterandoStatusId] = useState<string | null>(null);
  const [conviteReenvioId, setConviteReenvioId] = useState<string | null>(null);
  const [buscaConvite, setBuscaConvite] = useState("");
  const [filtroStatusConvite, setFiltroStatusConvite] = useState("todos");
  const requisicaoRef = useRef(0);

  const carregar = useCallback(async () => {
    const reqId = ++requisicaoRef.current;
    if (!selecionado?.id) {
      setMembros([]);
      setCargaPorUsuario({});
      setPapeis([]);
      setConvites([]);
      setCanManageRoles(false);
      setPermissionCatalog([]);
      setRolePermissionRows([]);
      setCapacidades({
        can_view: false,
        can_create: false,
        can_edit: false,
        can_assign_role: false,
        can_suspend: false,
      });
      setLoading(false);
      return;
    }
    setLoading(true);
    setErro(null);
    setCanManageRoles(false);
    setPermissionCatalog([]);
    setRolePermissionRows([]);
    try {
      const [cap, membershipResult, roleResult, invitationResult] = await Promise.all([
        db.rpc("get_tenant_user_capabilities", { p_tenant_id: selecionado.id }),
        db
          .from("tenant_memberships")
          .select(
            "id,tenant_id,user_id,status,created_at,updated_at,profiles(full_name),membership_roles(role_id,tenant_roles(name,slug))",
          )
          .eq("tenant_id", selecionado.id)
          .order("created_at", { ascending: false }),
        db
          .from("tenant_roles")
          .select("id,name,slug,description,is_system,tenant_id,created_at,updated_at")
          .eq("tenant_id", selecionado.id)
          .order("name"),
        db
          .from("tenant_invitations")
          .select("id,invited_email,role_id,status,expires_at")
          .eq("tenant_id", selecionado.id)
          .order("created_at", { ascending: false }),
      ]);
      if (cap.error) throw cap.error;
      if (membershipResult.error) throw membershipResult.error;
      if (roleResult.error) throw roleResult.error;
      if (invitationResult.error) throw invitationResult.error;
      if (reqId !== requisicaoRef.current) return;
      const allowed = cap.data?.[0] ?? {
        can_view: false,
        can_create: false,
        can_edit: false,
        can_assign_role: false,
        can_suspend: false,
      };
      setCapacidades(allowed);
      setMembros(allowed.can_view ? ((membershipResult.data ?? []) as unknown as Membro[]) : []);
      setPapeis(roleResult.data ?? []);
      setConvites(allowed.can_view ? (invitationResult.data ?? []) : []);
      if (allowed.can_view) {
        Promise.all([
          db
            .from("procurement_processes")
            .select("responsible_user_id")
            .eq("tenant_id", selecionado.id)
            .neq("status", "concluido")
            .neq("status", "arquivado")
            .not("responsible_user_id", "is", null),
          db
            .from("contracts")
            .select("manager_user_id,inspector_user_id")
            .eq("tenant_id", selecionado.id)
            .eq("status", "vigente"),
        ])
          .then(([procRes, contrRes]) => {
            if (reqId !== requisicaoRef.current) return;
            const map: Record<string, { processos: number; contratos: number }> = {};
            if (!procRes.error && procRes.data) {
              for (const p of procRes.data) {
                if (!p.responsible_user_id) continue;
                const prev = map[p.responsible_user_id] ?? { processos: 0, contratos: 0 };
                map[p.responsible_user_id] = { ...prev, processos: prev.processos + 1 };
              }
            }
            if (!contrRes.error && contrRes.data) {
              for (const c of contrRes.data) {
                const ids = new Set(
                  [c.manager_user_id, c.inspector_user_id].filter((id): id is string =>
                    Boolean(id),
                  ),
                );
                for (const uid of ids) {
                  const prev = map[uid] ?? { processos: 0, contratos: 0 };
                  map[uid] = { ...prev, contratos: prev.contratos + 1 };
                }
              }
            }
            setCargaPorUsuario(map);
          })
          .catch(() => {
            if (reqId === requisicaoRef.current) setCargaPorUsuario({});
          });
      } else {
        setCargaPorUsuario({});
      }
      const roleManagement = await db.rpc("get_tenant_role_management_capability", {
        p_tenant_id: selecionado.id,
      });
      if (roleManagement.error) throw roleManagement.error;
      if (reqId !== requisicaoRef.current) return;
      const canManage = Boolean(roleManagement.data);
      setCanManageRoles(canManage);
      if (canManage) {
        const [permissionResult, rolePermissionResult] = await Promise.all([
          db
            .from("permissions")
            .select("id,code,name,description,module")
            .order("module")
            .order("name"),
          db.from("tenant_role_permissions").select("role_id,permission_id"),
        ]);
        if (permissionResult.error) throw permissionResult.error;
        if (rolePermissionResult.error) throw rolePermissionResult.error;
        if (reqId !== requisicaoRef.current) return;
        setPermissionCatalog(permissionResult.data ?? []);
        setRolePermissionRows(rolePermissionResult.data ?? []);
      } else {
        setPermissionCatalog([]);
        setRolePermissionRows([]);
      }
      const defaultRoleId = selecionarPapelPadraoConvite(roleResult.data ?? []);
      setPapelId((current) =>
        roleResult.data?.some((role) => role.id === current) ? current : defaultRoleId,
      );
      setPapelConviteId((current) =>
        roleResult.data?.some((role) => role.id === current) ? current : defaultRoleId,
      );
    } catch (e) {
      if (reqId !== requisicaoRef.current) return;
      setErro(e instanceof Error ? e.message : String(e));
      setMembros([]);
      setCargaPorUsuario({});
      setPapeis([]);
      setConvites([]);
      setCanManageRoles(false);
      setPermissionCatalog([]);
      setRolePermissionRows([]);
    } finally {
      if (reqId === requisicaoRef.current) setLoading(false);
    }
  }, [selecionado?.id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const convitesPendentes = convites.filter(
    (invite) => invite.status === "pending" && !conviteExpirado(invite),
  );
  const convitesFiltrados = filtrarConvites(convites, buscaConvite, filtroStatusConvite);
  const ativosCount = membros.filter((m) => m.status === "active").length;
  const vagas = calcularVagasUsuarios(
    selecionado?.max_users,
    ativosCount,
    convitesPendentes.length,
  );
  const lista = membros.filter((member) => {
    const term = busca.trim().toLocaleLowerCase("pt-BR");
    const matchesName =
      !term || (member.profiles?.full_name ?? "").toLocaleLowerCase("pt-BR").includes(term);
    const matchesStatus = filtroStatus === "todos" || member.status === filtroStatus;
    const matchesRole =
      filtroPapel === "todos" ||
      (member.membership_roles ?? []).some((item) => item.role_id === filtroPapel);
    return matchesName && matchesStatus && matchesRole;
  });
  const permissoesPorModulo = useMemo(
    () =>
      permissionCatalog
        .filter((permission) => filtrarPermissaoPorTexto(permission, roleSearch))
        .reduce<Record<string, typeof permissionCatalog>>((groups, permission) => {
          const moduleName = traduzirModuloPermissao(permission.module);
          (groups[moduleName] ??= []).push(permission);
          return groups;
        }, {}),
    [permissionCatalog, roleSearch],
  );
  const iniciais = (nome: string) =>
    nome
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toLocaleUpperCase("pt-BR") ?? "")
      .join("");

  async function localizarConta(e: FormEvent) {
    e.preventDefault();
    if (!selecionado) return;
    setBuscando(true);
    setCandidato(null);
    setErro(null);
    try {
      const { data, error: lookupError } = await db.rpc("find_tenant_user_by_email", {
        p_tenant_id: selecionado.id,
        p_email: email.trim(),
      });
      if (lookupError) throw lookupError;
      const candidate = data?.[0];
      if (!candidate) {
        setErro(
          "Nenhuma conta confirmada e disponível foi encontrada com esse e-mail. A pessoa precisa criar a conta e confirmar o endereço antes de ser vinculada.",
        );
        return;
      }
      setCandidato(candidate);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setBuscando(false);
    }
  }

  async function vincularConta() {
    if (!selecionado || !candidato || !papelId) return;
    setVinculando(true);
    setErro(null);
    try {
      const { error: linkError } = await db.rpc("add_tenant_member", {
        p_tenant_id: selecionado.id,
        p_user_id: candidato.user_id,
        p_role_id: papelId,
      });
      if (linkError) throw linkError;
      toast.success("Usuário vinculado à Secretaria.");
      setDialogoAberto(false);
      setEmail("");
      setCandidato(null);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setVinculando(false);
    }
  }

  function abrirNovoConvite() {
    if (!capacidades.can_create || !capacidades.can_assign_role) return;
    setErro(null);
    setErroConvite(null);
    setConviteReenvioId(null);
    setNomeConvite("");
    setEmailConvite("");
    setPapelConviteId(selecionarPapelPadraoConvite(papeis));
    setDialogoConviteAberto(true);
  }

  function abrirReenvioConvite(convite: Convite) {
    if (!capacidades.can_create || !capacidades.can_assign_role) return;
    setErro(null);
    setErroConvite(null);
    setNomeConvite("");
    setEmailConvite(convite.invited_email);
    setPapelConviteId(
      papeis.some((role) => role.id === convite.role_id)
        ? convite.role_id
        : selecionarPapelPadraoConvite(papeis),
    );
    setConviteReenvioId(convite.id);
    setDialogoConviteAberto(true);
  }

  async function enviarConvite(e: FormEvent) {
    e.preventDefault();
    if (
      !selecionado ||
      !capacidades.can_create ||
      !capacidades.can_assign_role ||
      envioConviteEmCurso.current
    )
      return;
    envioConviteEmCurso.current = true;
    setEnviandoConvite(true);
    setErroConvite(null);
    try {
      const conviteAnterior = convites.find((c) => c.id === conviteReenvioId);
      const substituirConvite =
        conviteAnterior?.status === "pending" && !conviteExpirado(conviteAnterior);
      const { data, error: inviteError } = await db.functions.invoke("invite-tenant-user", {
        body: {
          tenant_id: selecionado.id,
          email: emailConvite.trim().toLowerCase(),
          full_name: nomeConvite.trim(),
          role_id: papelConviteId,
          ...(substituirConvite && conviteAnterior
            ? { replace_invitation_id: conviteAnterior.id }
            : {}),
        },
      });
      if (inviteError) {
        let mensagem =
          "Não foi possível confirmar o envio. Confira a lista de convites antes de tentar novamente.";
        const contexto = (inviteError as { context?: unknown }).context;
        if (contexto instanceof Response) {
          try {
            const resposta = (await contexto.clone().json()) as { error?: unknown };
            if (typeof resposta.error === "string" && resposta.error.trim()) {
              mensagem = resposta.error;
            }
          } catch {
            // Keep the generic message when the server does not return JSON.
          }
        }
        setErroConvite(mensagem);
        await carregar();
        return;
      }
      if (!isInvitationDispatchConfirmed(data)) {
        setErroConvite(
          "O serviço não confirmou o envio. Consulte os convites antes de tentar novamente.",
        );
        await carregar();
        return;
      }
      toast.success(
        conviteReenvioId ? "Reenvio aceito pelo serviço de e-mail." : "Convite aceito para envio.",
        {
          description: "O acesso só será liberado após a confirmação do e-mail pelo convidado.",
        },
      );
      setDialogoConviteAberto(false);
      setConviteReenvioId(null);
      setNomeConvite("");
      setEmailConvite("");
      setPapelConviteId(selecionarPapelPadraoConvite(papeis));
      setBuscaConvite("");
      setFiltroStatusConvite("todos");
      setAbaAtiva("convites");
      await carregar();
    } catch {
      setErroConvite(
        "Não foi possível confirmar o envio. Confira a lista de convites antes de tentar novamente.",
      );
      await carregar();
    } finally {
      envioConviteEmCurso.current = false;
      setEnviandoConvite(false);
    }
  }

  async function cancelarConvite(convite: Convite) {
    if (!selecionado || convite.status !== "pending") return;
    setCancelandoConviteId(convite.id);
    const { error: revokeError } = await db.rpc("revoke_tenant_invitation", {
      p_invitation_id: convite.id,
    });
    setCancelandoConviteId(null);
    if (revokeError) {
      toast.error(revokeError.message);
      return;
    }
    toast.success("Convite cancelado. O link não poderá mais ativar o acesso.");
    await carregar();
  }

  function conviteExpirado(convite: Convite) {
    return isInvitationExpired(convite.status, convite.expires_at);
  }

  function statusConvite(convite: Convite) {
    if (conviteExpirado(convite)) return "Expirado";
    if (convite.status === "pending") return "Pendente";
    if (convite.status === "accepted") return "Aceito";
    if (convite.status === "revoked") return "Cancelado";
    if (convite.status === "already_member") return "Já era membro";
    return convite.status;
  }

  function abrirEdicaoPapel(membro: Membro) {
    if (!capacidades.can_assign_role || membro.user_id === session?.user.id) return;
    const roleId = membro.membership_roles?.[0]?.role_id ?? "";
    setMembroEmEdicao(membro);
    setNovoPapelId(roleId);
    setErro(null);
  }

  async function salvarPapel() {
    if (
      !membroEmEdicao ||
      membroEmEdicao.user_id === session?.user.id ||
      !capacidades.can_assign_role ||
      !novoPapelId ||
      !selecionado ||
      salvandoPapel
    )
      return;
    setSalvandoPapel(true);
    setErro(null);
    try {
      const { error: roleError } = await db.rpc("set_tenant_member_role", {
        p_membership_id: membroEmEdicao.id,
        p_role_id: novoPapelId,
      });
      if (roleError) throw roleError;
      toast.success("Papel do usuário atualizado.");
      setMembroEmEdicao(null);
      setNovoPapelId("");
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setSalvandoPapel(false);
    }
  }

  function abrirEditorPerfil(
    role?: TenantRole,
    options?: { readOnly?: boolean; duplicate?: boolean },
  ) {
    if (!canManageRoles) return;
    const duplicate = Boolean(options?.duplicate && role);
    const readOnly = Boolean(options?.readOnly && role && !duplicate);
    if (role?.is_system && !readOnly && !duplicate) return;

    const existingSlugs = papeis.map((p) => p.slug);
    setRoleReadOnly(readOnly);
    setRoleSearch("");
    setRoleEditing(duplicate ? null : (role ?? null));
    setRoleName(duplicate && role ? `Cópia de ${role.name}`.slice(0, 80) : (role?.name ?? ""));
    setRoleSlug(
      duplicate && role
        ? gerarSlugPerfilPersonalizado(role.slug, existingSlugs)
        : (role?.slug ?? ""),
    );
    setRoleDescription(role?.description ?? "");
    setSelectedPermissionIds(
      role
        ? rolePermissionRows.filter((x) => x.role_id === role.id).map((x) => x.permission_id)
        : [],
    );
    setRoleDialogOpen(true);
  }

  async function excluirPerfil(role: TenantRole) {
    if (!selecionado || !canManageRoles || role.is_system || deletingRoleId) return;
    setDeletingRoleId(role.id);
    try {
      const { error } = await db.rpc("delete_custom_tenant_role", {
        p_tenant_id: selecionado.id,
        p_role_id: role.id,
      });
      if (error) throw error;
      toast.success(`Perfil "${role.name}" excluído.`);
      await carregar();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Não foi possível excluir o perfil.");
    } finally {
      setDeletingRoleId(null);
    }
  }

  async function salvarPerfil(event: FormEvent) {
    event.preventDefault();
    if (
      !selecionado ||
      !canManageRoles ||
      roleReadOnly ||
      roleEditing?.is_system ||
      !selectedPermissionIds.length ||
      savingRole
    )
      return;
    setSavingRole(true);
    try {
      const { error } = await db.rpc("save_tenant_role_with_permissions", {
        p_tenant_id: selecionado.id,
        p_role_id: (roleEditing?.id ?? null) as string,
        p_name: roleName.trim(),
        p_slug: roleSlug.trim().toLowerCase(),
        p_description: (roleDescription.trim() || null) as string,
        p_permission_ids: selectedPermissionIds,
      });
      if (error) throw error;
      toast.success(
        roleEditing ? "Perfil atualizado e permissões aplicadas." : "Perfil criado com permissões.",
      );
      setRoleDialogOpen(false);
      await carregar();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Não foi possível salvar o perfil.");
    } finally {
      setSavingRole(false);
    }
  }

  async function alternarStatus(membro: Membro) {
    if (
      !selecionado ||
      membro.user_id === session?.user.id ||
      !podeAlterarStatusMembro(membro.status, capacidades) ||
      alterandoStatusId
    )
      return;
    const novoStatus = membro.status === "active" ? "suspended" : "active";
    setAlterandoStatusId(membro.id);
    try {
      const { error: updateError } = await db
        .from("tenant_memberships")
        .update({ status: novoStatus })
        .eq("id", membro.id)
        .eq("tenant_id", selecionado.id);
      setSuspenderAlvo(null);
      if (updateError) {
        toast.error(updateError.message);
        return;
      }
      toast.success(
        novoStatus === "suspended"
          ? "Acesso suspenso nesta Secretaria."
          : "Acesso reativado nesta Secretaria.",
      );
      await carregar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao alterar status do membro.");
    } finally {
      setAlterandoStatusId(null);
    }
  }

  if (!selecionado)
    return (
      <Alert>
        <AlertTitle>Selecione uma Secretaria</AlertTitle>
        <AlertDescription>
          Os usuários são vinculados e administrados separadamente em cada Secretaria.
        </AlertDescription>
      </Alert>
    );
  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-primary">
            <UserRound className="h-4 w-4" /> Administração da Secretaria
          </div>
          <h1 className="primus-module-title">Usuários e permissões</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Gerencie a equipe, acompanhe convites e organize os níveis de acesso de{" "}
            {selecionado.nome}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={() => void carregar()}
            disabled={loading}
            aria-label="Atualizar lista"
          >
            <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          </Button>
          {capacidades.can_create && capacidades.can_assign_role && (
            <>
              <Button variant="outline" onClick={abrirNovoConvite}>
                <Plus /> Convidar por e-mail
              </Button>
              <Button
                onClick={() => {
                  setErro(null);
                  setEmail("");
                  setCandidato(null);
                  setDialogoAberto(true);
                }}
              >
                <UserCheck /> Vincular conta
              </Button>
            </>
          )}
        </div>
      </header>
      {erro && (
        <Alert variant="destructive">
          <AlertTitle>Não foi possível concluir a operação</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}
      {!capacidades.can_view && !loading && !canManageRoles ? (
        <Alert>
          <ShieldCheck className="h-4 w-4" />
          <AlertTitle>Acesso de consulta não autorizado</AlertTitle>
          <AlertDescription>
            Seu papel não possui permissão para listar os usuários desta Secretaria.
          </AlertDescription>
        </Alert>
      ) : (
        <Tabs
          value={abaAtiva}
          onValueChange={(value) => setAbaAtiva(value as "equipe" | "convites" | "perfis")}
          className="space-y-5"
        >
          <TabsList className="grid h-auto w-full grid-cols-2 gap-1 rounded-xl bg-muted/70 p-1 sm:inline-grid sm:w-auto sm:grid-cols-3">
            <TabsTrigger value="equipe" className="gap-2 px-3 py-2.5">
              <UserRound className="h-4 w-4" /> Equipe vinculada
            </TabsTrigger>
            <TabsTrigger value="convites" className="gap-2 px-3 py-2.5">
              Convites{" "}
              <Badge variant="secondary" className="ml-1 px-1.5 py-0 text-xs">
                <CounterValue value={convitesPendentes.length} loading={loading} error={!!erro} />
              </Badge>
            </TabsTrigger>
            {canManageRoles && (
              <TabsTrigger value="perfis" className="col-span-2 gap-2 px-3 py-2.5 sm:col-span-1">
                <ShieldCheck className="h-4 w-4" /> Perfis e permissões
              </TabsTrigger>
            )}
          </TabsList>
          <TabsContent value="equipe" className="space-y-5">
            {!capacidades.can_view ? (
              <Alert>
                <AlertTitle>Consulta da equipe não autorizada</AlertTitle>
                <AlertDescription>
                  Seu papel não possui permissão para listar os usuários desta Secretaria.
                </AlertDescription>
              </Alert>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <Metric
                    title="Vagas do plano"
                    value={vagas.limite ?? vagas.ocupadas}
                    note={
                      vagas.limite != null
                        ? `${vagas.ocupadas} usada(s) · ${vagas.disponiveis} disponível(is)`
                        : `${vagas.ocupadas} vaga(s) em uso`
                    }
                    tone={vagas.atingido ? "amber" : "default"}
                    icon={Users}
                  />
                  <Metric
                    title="Ativos"
                    value={ativosCount}
                    note="Com acesso habilitado"
                    tone="green"
                    icon={UserCheck}
                    onClick={() => setFiltroStatus(filtroStatus === "active" ? "todos" : "active")}
                    active={filtroStatus === "active"}
                  />
                  <Metric
                    title="Suspensos"
                    value={membros.filter((m) => m.status === "suspended").length}
                    note="Sem acesso no momento"
                    tone="amber"
                    icon={UserX}
                    onClick={() =>
                      setFiltroStatus(filtroStatus === "suspended" ? "todos" : "suspended")
                    }
                    active={filtroStatus === "suspended"}
                  />
                  <Metric
                    title="Convites pendentes"
                    value={convitesPendentes.length}
                    note="Aguardando confirmação"
                    icon={Mail}
                  />
                </div>
                <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
                  <div className="border-b p-4 sm:p-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="font-semibold">Equipe da Secretaria</h2>
                        <p className="text-sm text-muted-foreground">
                          Consulte os vínculos e gerencie os acessos individuais.
                        </p>
                      </div>
                      <Badge variant="outline">{lista.length} resultado(s)</Badge>
                    </div>
                    <div className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_180px_210px]">
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          className="pl-9"
                          placeholder="Buscar pelo nome..."
                          aria-label="Buscar usuário pelo nome"
                          value={busca}
                          onChange={(e) => setBusca(e.target.value)}
                        />
                      </div>
                      <Select value={filtroStatus} onValueChange={setFiltroStatus}>
                        <SelectTrigger aria-label="Filtrar por situação">
                          <SelectValue placeholder="Situação" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="todos">Todas as situações</SelectItem>
                          <SelectItem value="active">Ativos</SelectItem>
                          <SelectItem value="suspended">Suspensos</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select value={filtroPapel} onValueChange={setFiltroPapel}>
                        <SelectTrigger aria-label="Filtrar por papel">
                          <SelectValue placeholder="Papel" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="todos">Todos os papéis</SelectItem>
                          {papeis.map((role) => (
                            <SelectItem key={role.id} value={role.id}>
                              {role.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/30 hover:bg-muted/30">
                          <TableHead className="pl-5">Profissional</TableHead>
                          <TableHead>Perfil de acesso</TableHead>
                          <TableHead className="hidden md:table-cell">Carga ativa</TableHead>
                          <TableHead>Situação</TableHead>
                          <TableHead className="w-16 pr-5 text-right">Ações</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {loading ? (
                          Array.from({ length: 4 }).map((_, i) => (
                            <TableRow key={i} aria-busy="true">
                              <TableCell className="py-3 pl-5">
                                <div className="flex items-center gap-3">
                                  <Skeleton className="size-10 rounded-full" />
                                  <div className="space-y-1.5">
                                    <Skeleton className="h-4 w-32 rounded" />
                                    <Skeleton className="h-3 w-24 rounded" />
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell>
                                <Skeleton className="h-5 w-28 rounded-md" />
                              </TableCell>
                              <TableCell className="hidden md:table-cell">
                                <Skeleton className="h-4 w-20 rounded" />
                              </TableCell>
                              <TableCell>
                                <Skeleton className="h-5 w-16 rounded-md" />
                              </TableCell>
                              <TableCell className="pr-5 text-right">
                                <Skeleton className="ml-auto size-8 rounded-md" />
                              </TableCell>
                            </TableRow>
                          ))
                        ) : lista.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={5} className="py-8">
                              <EmptyState
                                icon={busca.trim() || filtroPapel !== "todos" ? Search : UserRound}
                                title={
                                  busca.trim() || filtroPapel !== "todos"
                                    ? "Nenhum usuário filtrado"
                                    : "Nenhum usuário vinculado"
                                }
                                description={
                                  busca.trim() || filtroPapel !== "todos"
                                    ? "Tente ajustar os termos da busca ou selecione outro perfil."
                                    : "Vincule profissionais da Secretaria para começarem a atuar nos processos e contratos."
                                }
                                {...(busca.trim() || filtroPapel !== "todos"
                                  ? {
                                      action: {
                                        label: "Limpar filtros",
                                        onClick: () => {
                                          setBusca("");
                                          setFiltroPapel("todos");
                                        },
                                        icon: RefreshCw,
                                      },
                                    }
                                  : {})}
                              />
                            </TableCell>
                          </TableRow>
                        ) : (
                          lista.map((member) => {
                            const self = member.user_id === session?.user.id,
                              name = member.profiles?.full_name ?? "Usuário";
                            return (
                              <TableRow key={member.id}>
                                <TableCell className="py-3 pl-5">
                                  <div className="flex min-w-0 items-center gap-3">
                                    <Avatar className="h-10 w-10 border">
                                      <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
                                        {iniciais(name) || "US"}
                                      </AvatarFallback>
                                    </Avatar>
                                    <div className="min-w-0">
                                      <p className="truncate font-medium text-foreground">{name}</p>
                                      <p className="text-xs text-muted-foreground">
                                        {self
                                          ? "Conta atualmente conectada"
                                          : `ID: ${member.user_id.slice(0, 8)}`}
                                      </p>
                                    </div>
                                    {self && (
                                      <Badge variant="secondary" className="shrink-0">
                                        Sua conta
                                      </Badge>
                                    )}
                                  </div>
                                </TableCell>
                                <TableCell>
                                  <div className="flex flex-wrap gap-1.5">
                                    {(member.membership_roles ?? []).map((item, i) => (
                                      <Badge
                                        key={item.role_id || i}
                                        variant="secondary"
                                        className="font-medium"
                                      >
                                        {item.tenant_roles?.name ?? "—"}
                                      </Badge>
                                    ))}
                                  </div>
                                </TableCell>
                                <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                                  {(() => {
                                    const carga = cargaPorUsuario[member.user_id];
                                    if (
                                      !carga ||
                                      (carga.processos === 0 && carga.contratos === 0)
                                    ) {
                                      return <span>Sem atribuições ativas</span>;
                                    }
                                    return (
                                      <span className="font-medium text-foreground">
                                        {carga.processos} proc. · {carga.contratos} contr.
                                      </span>
                                    );
                                  })()}
                                </TableCell>
                                <TableCell>
                                  <Badge
                                    variant="outline"
                                    className={
                                      member.status === "active"
                                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                        : member.status === "suspended"
                                          ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                                          : "text-muted-foreground"
                                    }
                                  >
                                    <span
                                      className={`mr-1.5 h-1.5 w-1.5 rounded-full ${member.status === "active" ? "bg-emerald-500" : member.status === "suspended" ? "bg-amber-500" : "bg-muted-foreground"}`}
                                    />
                                    {member.status === "active"
                                      ? "Ativo"
                                      : member.status === "suspended"
                                        ? "Suspenso"
                                        : member.status === "invited"
                                          ? "Convidado"
                                          : "Inativo"}
                                  </Badge>
                                </TableCell>
                                <TableCell className="pr-5 text-right">
                                  {!self ? (
                                    <DropdownMenu>
                                      <DropdownMenuTrigger asChild>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          aria-label={`Ações de ${name}`}
                                        >
                                          <Ellipsis className="h-4 w-4" />
                                        </Button>
                                      </DropdownMenuTrigger>
                                      <DropdownMenuContent align="end">
                                        {capacidades.can_assign_role && (
                                          <DropdownMenuItem
                                            onSelect={() => abrirEdicaoPapel(member)}
                                          >
                                            <Pencil /> Alterar papel
                                          </DropdownMenuItem>
                                        )}
                                        {capacidades.can_assign_role &&
                                          podeAlterarStatusMembro(member.status, capacidades) && (
                                            <DropdownMenuSeparator />
                                          )}
                                        {podeAlterarStatusMembro(member.status, capacidades) && (
                                          <DropdownMenuItem
                                            className={
                                              member.status === "active"
                                                ? "text-destructive focus:text-destructive"
                                                : ""
                                            }
                                            disabled={alterandoStatusId === member.id}
                                            onSelect={() => {
                                              if (member.status === "active") {
                                                setSuspenderAlvo(member);
                                              } else {
                                                void alternarStatus(member);
                                              }
                                            }}
                                          >
                                            {member.status === "active" ? (
                                              <>
                                                <UserX /> Suspender acesso
                                              </>
                                            ) : (
                                              <>
                                                <UserCheck /> Reativar acesso
                                              </>
                                            )}
                                          </DropdownMenuItem>
                                        )}
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                  ) : (
                                    <span className="pr-2 text-xs text-muted-foreground">Você</span>
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })
                        )}
                      </TableBody>
                    </Table>
                  </div>
                  <div className="border-t bg-muted/20 px-4 py-3 text-xs text-muted-foreground sm:px-5">
                    A suspensão remove o acesso somente a esta Secretaria, sem apagar a conta nem o
                    histórico.
                  </div>
                </section>
              </>
            )}
          </TabsContent>
          <TabsContent value="convites" className="space-y-4">
            <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
              <div className="space-y-4 border-b p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">Acompanhamento de convites</h2>
                    <p className="text-sm text-muted-foreground">
                      O status pendente não confirma a entrega na caixa de e-mail.
                    </p>
                  </div>
                  <Badge variant="secondary">
                    <CounterValue
                      value={convitesPendentes.length}
                      loading={loading}
                      error={!!erro}
                    />{" "}
                    aguardando
                  </Badge>
                </div>
                {capacidades.can_view && convites.length > 0 && (
                  <div className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_210px]">
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        className="pl-9"
                        placeholder="Buscar convite por e-mail..."
                        aria-label="Buscar convite por e-mail"
                        value={buscaConvite}
                        onChange={(e) => setBuscaConvite(e.target.value)}
                      />
                    </div>
                    <Select value={filtroStatusConvite} onValueChange={setFiltroStatusConvite}>
                      <SelectTrigger aria-label="Filtrar convites por status">
                        <SelectValue placeholder="Status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todos os status</SelectItem>
                        <SelectItem value="pending">Pendentes</SelectItem>
                        <SelectItem value="expired">Expirados</SelectItem>
                        <SelectItem value="accepted">Aceitos</SelectItem>
                        <SelectItem value="revoked">Cancelados</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              {!capacidades.can_view ? (
                <p className="p-6 text-sm text-muted-foreground">
                  Sem permissão para consultar convites.
                </p>
              ) : convites.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={Mail}
                    title="Nenhum convite emitido"
                    description="Quando um novo convite for enviado para um profissional, ele aparecerá listado aqui para acompanhamento."
                    {...(capacidades.can_create && capacidades.can_assign_role
                      ? {
                          action: {
                            label: "Convidar usuário",
                            onClick: abrirNovoConvite,
                            icon: Plus,
                          },
                        }
                      : {})}
                  />
                </div>
              ) : convitesFiltrados.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={Search}
                    title="Nenhum convite encontrado"
                    description="Nenhum convite corresponde aos filtros de busca ou status selecionados."
                    action={{
                      label: "Limpar filtros",
                      onClick: () => {
                        setBuscaConvite("");
                        setFiltroStatusConvite("todos");
                      },
                      icon: RefreshCw,
                    }}
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/30 hover:bg-muted/30">
                        <TableHead className="pl-5">E-mail convidado</TableHead>
                        <TableHead>Perfil previsto</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Expiração</TableHead>
                        <TableHead className="pr-5 text-right">Ações</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {convitesFiltrados.map((invite) => {
                        const expirado = conviteExpirado(invite);
                        const pendenteValido = invite.status === "pending" && !expirado;
                        const podeReenviar =
                          (invite.status === "pending" || expirado) &&
                          capacidades.can_create &&
                          capacidades.can_assign_role;
                        return (
                          <TableRow key={invite.id}>
                            <TableCell className="pl-5 font-medium">
                              {invite.invited_email}
                            </TableCell>
                            <TableCell>
                              {papeis.find((role) => role.id === invite.role_id)?.name ?? "—"}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={
                                  expirado
                                    ? "border-amber-500/30 bg-amber-500/10 text-amber-700"
                                    : invite.status === "pending"
                                      ? "border-blue-500/30 bg-blue-500/10 text-blue-700"
                                      : "text-muted-foreground"
                                }
                              >
                                {statusConvite(invite)}
                              </Badge>
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                              {new Date(invite.expires_at).toLocaleDateString("pt-BR")}
                            </TableCell>
                            <TableCell className="pr-5 text-right">
                              <div className="flex justify-end gap-1.5">
                                {podeReenviar && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => abrirReenvioConvite(invite)}
                                    disabled={cancelandoConviteId !== null}
                                  >
                                    <Mail className="h-3.5 w-3.5" /> Reenviar
                                  </Button>
                                )}
                                {pendenteValido &&
                                  capacidades.can_create &&
                                  capacidades.can_assign_role && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => void cancelarConvite(invite)}
                                      disabled={cancelandoConviteId !== null}
                                    >
                                      {cancelandoConviteId === invite.id ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                      ) : (
                                        <UserX />
                                      )}{" "}
                                      Cancelar
                                    </Button>
                                  )}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>
          </TabsContent>
          {canManageRoles && (
            <TabsContent value="perfis" className="space-y-4">
              <section className="rounded-xl border bg-card p-4 shadow-sm sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">Perfis e permissões</h2>
                    <p className="text-sm text-muted-foreground">
                      Defina os acessos por função. Os perfis nativos permanecem protegidos.
                    </p>
                  </div>
                  <Button onClick={() => abrirEditorPerfil()}>
                    <Plus /> Novo perfil
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {papeis.map((role) => {
                    const count = rolePermissionRows.filter(
                      (row) => row.role_id === role.id,
                    ).length;
                    const memberCount = membros.filter((m) =>
                      (m.membership_roles ?? []).some((mr) => mr.role_id === role.id),
                    ).length;
                    const pendingInviteCount = convitesPendentes.filter(
                      (invite) => invite.role_id === role.id,
                    ).length;
                    return (
                      <article
                        key={role.id}
                        className="flex min-h-40 flex-col justify-between rounded-xl border bg-background p-4 transition-shadow hover:shadow-sm"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                              {role.is_system ? (
                                <LockKeyhole className="h-5 w-5" />
                              ) : (
                                <ShieldCheck className="h-5 w-5" />
                              )}
                            </div>
                            {role.is_system ? (
                              <Badge
                                variant="outline"
                                className="gap-1 border-primary/30 bg-primary/5 text-primary"
                              >
                                <LockKeyhole className="h-3 w-3" /> Nativo protegido
                              </Badge>
                            ) : (
                              <Badge variant="secondary">Personalizado</Badge>
                            )}
                          </div>
                          <h3 className="mt-3 font-semibold">{role.name}</h3>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {role.description || role.slug}
                          </p>
                        </div>
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                          <span className="text-xs text-muted-foreground">
                            {count} permissões ·{" "}
                            {memberCount > 0 ? (
                              <button
                                type="button"
                                className="font-medium text-primary underline-offset-2 hover:underline"
                                onClick={() => {
                                  setFiltroPapel(role.id);
                                  setAbaAtiva("equipe");
                                }}
                              >
                                {memberCount} usuário(s)
                              </button>
                            ) : (
                              "0 usuário(s)"
                            )}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {role.is_system ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => abrirEditorPerfil(role, { readOnly: true })}
                              >
                                <Eye className="h-3.5 w-3.5" /> Ver permissões
                              </Button>
                            ) : (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => abrirEditorPerfil(role)}
                                >
                                  <Pencil className="h-3.5 w-3.5" /> Editar
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-destructive hover:text-destructive"
                                  disabled={
                                    memberCount > 0 ||
                                    pendingInviteCount > 0 ||
                                    deletingRoleId === role.id
                                  }
                                  title={
                                    memberCount > 0
                                      ? "Reatribua os usuários vinculados antes de excluir este perfil."
                                      : pendingInviteCount > 0
                                        ? "Cancele os convites pendentes vinculados antes de excluir este perfil."
                                        : "Excluir perfil personalizado"
                                  }
                                  onClick={() => void excluirPerfil(role)}
                                >
                                  {deletingRoleId === role.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                  )}
                                </Button>
                              </>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Duplicar como novo perfil personalizado"
                              onClick={() => abrirEditorPerfil(role, { duplicate: true })}
                            >
                              <Copy className="h-3.5 w-3.5" />
                              <span className="sr-only">Duplicar perfil</span>
                            </Button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </TabsContent>
          )}
        </Tabs>
      )}
      <Dialog open={roleDialogOpen} onOpenChange={(open) => !savingRole && setRoleDialogOpen(open)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {roleReadOnly
                ? "Visualizar permissões do perfil nativo"
                : roleEditing
                  ? "Editar perfil personalizado"
                  : "Criar perfil personalizado"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={salvarPerfil} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Nome do perfil *</Label>
                <Input
                  required
                  disabled={roleReadOnly}
                  minLength={2}
                  maxLength={80}
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Identificador *</Label>
                <Input
                  required
                  disabled={roleReadOnly}
                  minLength={2}
                  maxLength={60}
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  value={roleSlug}
                  onChange={(e) => setRoleSlug(e.target.value)}
                  placeholder="ex: fiscal-contrato"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Descrição</Label>
                <Input
                  disabled={roleReadOnly}
                  maxLength={300}
                  value={roleDescription}
                  onChange={(e) => setRoleDescription(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Permissões disponíveis</Label>
                <span className="text-xs text-muted-foreground">
                  {selectedPermissionIds.length} selecionada(s)
                </span>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="pl-9"
                  value={roleSearch}
                  onChange={(e) => setRoleSearch(e.target.value)}
                  placeholder="Filtrar permissões por nome, módulo ou código..."
                />
              </div>
              <div className="space-y-3">
                {Object.entries(permissoesPorModulo).map(([moduleName, permissions]) => {
                  const ids = permissions.map((permission) => permission.id);
                  const count = ids.filter((id) => selectedPermissionIds.includes(id)).length;
                  const allSelected = count === ids.length;
                  return (
                    <section key={moduleName} className="rounded-lg border bg-muted/20 p-3">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold">{moduleName}</h3>
                          <p className="text-xs text-muted-foreground">
                            {count} de {ids.length} permissões selecionadas
                          </p>
                        </div>
                        {!roleReadOnly && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setSelectedPermissionIds((current) =>
                                allSelected
                                  ? current.filter((id) => !ids.includes(id))
                                  : [...new Set([...current, ...ids])],
                              )
                            }
                          >
                            {allSelected ? "Desmarcar módulo" : "Marcar módulo"}
                          </Button>
                        )}
                      </div>
                      <div className="grid gap-2 md:grid-cols-2">
                        {permissions.map((permission) => (
                          <label
                            key={permission.id}
                            className={`flex items-start gap-2 rounded-md border bg-card p-3 text-sm ${
                              roleReadOnly ? "opacity-90" : "cursor-pointer hover:border-primary/40"
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="mt-1"
                              disabled={roleReadOnly}
                              checked={selectedPermissionIds.includes(permission.id)}
                              onChange={(event) =>
                                setSelectedPermissionIds((current) =>
                                  event.target.checked
                                    ? [...new Set([...current, permission.id])]
                                    : current.filter((id) => id !== permission.id),
                                )
                              }
                            />
                            <span className="min-w-0">
                              <span className="block font-medium">{permission.name}</span>
                              <span className="block text-xs text-muted-foreground">
                                {permission.description}
                              </span>
                              <span className="block text-xs text-muted-foreground">
                                {permission.code}
                              </span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
            <DialogFooter>
              {roleReadOnly ? (
                <>
                  <Button type="button" variant="outline" onClick={() => setRoleDialogOpen(false)}>
                    Fechar
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setRoleReadOnly(false);
                      setRoleEditing(null);
                      setRoleName((n) => `Cópia de ${n}`.slice(0, 80));
                      setRoleSlug((s) =>
                        gerarSlugPerfilPersonalizado(
                          s,
                          papeis.map((p) => p.slug),
                        ),
                      );
                    }}
                  >
                    <Copy className="h-4 w-4" /> Duplicar como personalizado
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setRoleDialogOpen(false)}
                    disabled={savingRole}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={savingRole || !selectedPermissionIds.length}>
                    {savingRole ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" />
                    )}{" "}
                    Salvar perfil
                  </Button>
                </>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialogoConviteAberto}
        onOpenChange={(open) => {
          if (!enviandoConvite) {
            setDialogoConviteAberto(open);
            if (!open) {
              setConviteReenvioId(null);
              setErroConvite(null);
            }
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {conviteReenvioId ? "Reenviar convite por e-mail" : "Convidar usuário por e-mail"}
            </DialogTitle>
            <DialogDescription>
              {conviteReenvioId
                ? "O convite pendente será cancelado antes do novo envio. Se falhar, tente novamente."
                : "Enviaremos um link de convite. O acesso só será ativado após a confirmação do mesmo e-mail."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={enviarConvite} className="space-y-4">
            {vagas.atingido && !conviteReenvioId && (
              <Alert variant="destructive">
                <AlertTitle>Limite de vagas atingido</AlertTitle>
                <AlertDescription>
                  Todas as {vagas.limite} vaga(s) do plano estão ocupadas por usuários ativos ou
                  convites pendentes. Suspenda um vínculo ou cancele um convite antes de enviar novo
                  convite.
                </AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="convite-nome">Nome completo</Label>
              <Input
                id="convite-nome"
                required
                minLength={2}
                maxLength={160}
                value={nomeConvite}
                onChange={(event) => setNomeConvite(event.target.value)}
                placeholder="Nome do profissional"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="convite-email">E-mail do convidado</Label>
              <Input
                id="convite-email"
                type="email"
                autoComplete="email"
                required
                readOnly={Boolean(conviteReenvioId)}
                maxLength={254}
                value={emailConvite}
                onChange={(event) => setEmailConvite(event.target.value)}
                placeholder="usuario@orgao.gov.br"
              />
            </div>
            <div className="space-y-2">
              <Label>Papel na Secretaria</Label>
              <Select value={papelConviteId} onValueChange={setPapelConviteId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o papel" />
                </SelectTrigger>
                <SelectContent>
                  {papeis.map((role) => (
                    <SelectItem key={role.id} value={role.id}>
                      {role.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {erroConvite && (
              <Alert variant="destructive" role="alert">
                <AlertTitle>Não foi possível confirmar o convite</AlertTitle>
                <AlertDescription>{erroConvite}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDialogoConviteAberto(false);
                  setErroConvite(null);
                  setConviteReenvioId(null);
                }}
                disabled={enviandoConvite}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={
                  enviandoConvite || !papelConviteId || (vagas.atingido && !conviteReenvioId)
                }
              >
                {enviandoConvite ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                {conviteReenvioId ? "Reenviar convite" : "Enviar convite"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialogoAberto}
        onOpenChange={(open) => {
          if (!vinculando) setDialogoAberto(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Vincular usuário existente</DialogTitle>
            <DialogDescription>
              A conta precisa estar cadastrada, confirmada e ainda não vinculada a esta Secretaria.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <form onSubmit={localizarConta} className="space-y-2">
              <Label htmlFor="usuario-email">E-mail da conta</Label>
              <div className="flex gap-2">
                <Input
                  id="usuario-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setCandidato(null);
                  }}
                  placeholder="usuario@exemplo.com"
                />
                <Button type="submit" variant="outline" disabled={buscando || !email.trim()}>
                  {buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Localizar"}
                </Button>
              </div>
            </form>
            {candidato && (
              <div className="rounded-md border bg-card p-3">
                <p className="text-sm font-medium">{candidato.full_name}</p>
                <p className="text-xs text-muted-foreground">{email}</p>
                <Badge variant="secondary" className="mt-2">
                  Conta localizada
                </Badge>
              </div>
            )}
            <div className="space-y-2">
              <Label>Papel na Secretaria</Label>
              <Select value={papelId} onValueChange={setPapelId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o papel" />
                </SelectTrigger>
                <SelectContent>
                  {papeis.map((role) => (
                    <SelectItem key={role.id} value={role.id}>
                      {role.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogoAberto(false)} disabled={vinculando}>
              Cancelar
            </Button>
            <Button
              onClick={() => void vincularConta()}
              disabled={!candidato || !papelId || vinculando}
            >
              {vinculando ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserCheck className="h-4 w-4" />
              )}{" "}
              Confirmar vínculo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!membroEmEdicao}
        onOpenChange={(open) => {
          if (!open && !salvandoPapel) {
            setMembroEmEdicao(null);
            setNovoPapelId("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Alterar papel do usuário</DialogTitle>
            <DialogDescription>
              {membroEmEdicao?.profiles?.full_name ?? "Usuário"} · {selecionado.nome}. A alteração
              será registrada no histórico da Secretaria.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Novo papel</Label>
            <Select value={novoPapelId} onValueChange={setNovoPapelId}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione o papel" />
              </SelectTrigger>
              <SelectContent>
                {papeis.map((role) => (
                  <SelectItem key={role.id} value={role.id}>
                    {role.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              A Secretaria precisa manter pelo menos um administrador ativo. O banco impede rebaixar
              o último administrador.
            </p>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setMembroEmEdicao(null);
                setNovoPapelId("");
              }}
              disabled={salvandoPapel}
            >
              Cancelar
            </Button>
            <Button
              onClick={() => void salvarPapel()}
              disabled={
                !novoPapelId ||
                !membroEmEdicao ||
                novoPapelId === membroEmEdicao.membership_roles?.[0]?.role_id ||
                salvandoPapel
              }
            >
              {salvandoPapel ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Pencil className="h-4 w-4" />
              )}
              Salvar papel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(suspenderAlvo)}
        onOpenChange={(open) => {
          if (!open && !alterandoStatusId) setSuspenderAlvo(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Suspender acesso do usuário?</AlertDialogTitle>
            <AlertDialogDescription>
              {suspenderAlvo?.profiles?.full_name ?? "Este usuário"} perderá imediatamente o acesso
              a {selecionado.nome}, mas seu histórico e auditoria serão preservados e o vínculo
              poderá ser reativado a qualquer momento.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(alterandoStatusId)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={Boolean(alterandoStatusId)}
              onClick={(event) => {
                event.preventDefault();
                if (suspenderAlvo) void alternarStatus(suspenderAlvo);
              }}
            >
              {alterandoStatusId ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <UserX className="mr-2 h-4 w-4" />
              )}
              Confirmar suspensão
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
function Metric({
  title,
  value,
  note,
  tone = "default",
  icon: Icon,
  onClick,
  active = false,
}: {
  title: string;
  value: number;
  note: string;
  tone?: "default" | "green" | "amber";
  icon?: typeof UserRound;
  onClick?: () => void;
  active?: boolean;
}) {
  const conteudo = (
    <>
      <div>
        <p className="text-xs font-medium text-muted-foreground">{title}</p>
        <p
          className={`mt-1.5 text-2xl font-bold tracking-tight tabular-nums ${
            tone === "green"
              ? "text-emerald-600 dark:text-emerald-400"
              : tone === "amber"
                ? "text-amber-600 dark:text-amber-400"
                : "text-foreground"
          }`}
        >
          {value}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">{note}</p>
      </div>
      {Icon && (
        <div
          className={`flex size-11 items-center justify-center rounded-xl border transition-colors ${
            tone === "green"
              ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              : tone === "amber"
                ? "border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                : "border-primary/20 bg-primary/10 text-primary"
          }`}
        >
          <Icon className="size-5" />
        </div>
      )}
    </>
  );

  const classes = `group flex w-full items-center justify-between rounded-2xl border border-border/70 bg-card/90 p-4 text-left shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xs ${active ? "ring-2 ring-primary/40" : ""}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={`${classes} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
      >
        {conteudo}
      </button>
    );
  }

  return <div className={classes}>{conteudo}</div>;
}
