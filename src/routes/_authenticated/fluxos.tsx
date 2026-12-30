import { createFileRoute } from "@tanstack/react-router";
import { CounterValue } from "@/components/counter-value";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Layers,
  ListTree,
  Loader2,
  Pencil,
  Plus,
  Power,
  Trash2,
  Workflow,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { WorkflowInstancesPanel } from "@/components/workflows/workflow-instances-panel";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { useTenant } from "@/hooks/use-tenant";
import { db } from "@/lib/db";
import {
  normalizarEtapasFluxo,
  normalizarTipoEntidade,
  rotuloTipoEntidade,
  validarModeloFluxo,
  WORKFLOW_ENTITY_TYPES,
  type WorkflowEntityType,
} from "@/lib/custom-workflows";
import type { Tables } from "@/integrations/supabase/types";

export const Route = createFileRoute("/_authenticated/fluxos")({
  head: () => ({ meta: [{ title: "Fluxos personalizados — Primus Gestão" }] }),
  component: FluxosPage,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search["fluxo"] === "string" && search["fluxo"] ? { fluxo: search["fluxo"] } : {}),
    ...(search["voltar"] === "pendencias" ? { voltar: "pendencias" as const } : {}),
  }),
});

type Template = Tables<"workflow_templates">;
type TemplateStep = Tables<"workflow_template_steps">;

type StepDraft = {
  key: number;
  name: string;
  description: string;
  checklist: string;
};

function parseChecklist(texto: string): string[] {
  return texto
    .split("\n")
    .map((linha) => linha.trim())
    .filter((linha) => linha.length > 0)
    .slice(0, 30)
    .map((linha) => linha.slice(0, 200));
}

function FluxosPage() {
  const { fluxo: fluxoSolicitado } = Route.useSearch();
  const { selecionado, loading: carregandoTenant } = useTenant();
  const { session } = useAuth();

  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [stepRows, setStepRows] = useState<TemplateStep[]>([]);
  const [stepItemRows, setStepItemRows] = useState<Tables<"workflow_template_step_items">[]>([]);
  const [instancias, setInstancias] = useState<Tables<"workflow_instances">[]>([]);
  const [checks, setChecks] = useState<Tables<"workflow_instance_item_checks">[]>([]);
  const [instanceStepRows, setInstanceStepRows] = useState<Tables<"workflow_instance_steps">[]>([]);
  const [instanceStepItemRows, setInstanceStepItemRows] = useState<
    Tables<"workflow_instance_step_items">[]
  >([]);
  const [podeGerenciar, setPodeGerenciar] = useState(false);
  const [podeCriar, setPodeCriar] = useState(false);
  const [podeOperar, setPodeOperar] = useState(false);
  const [tenantCarregadoId, setTenantCarregadoId] = useState<string | null>(null);
  const requisicaoRef = useRef(0);

  const [dialogAberto, setDialogAberto] = useState(false);
  const [editando, setEditando] = useState<Template | null>(null);
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [tipoEntidade, setTipoEntidade] = useState<WorkflowEntityType>("processo");
  const [etapas, setEtapas] = useState<StepDraft[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState<Template | null>(null);
  const [removendo, setRemovendo] = useState(false);
  const proximaChaveRef = useRef(1);

  const criarEtapaVazia = useCallback((): StepDraft => {
    const key = proximaChaveRef.current++;
    return { key, name: "", description: "", checklist: "" };
  }, []);

  const carregar = useCallback(async () => {
    const req = ++requisicaoRef.current;
    if (!selecionado?.id) {
      setTemplates([]);
      setStepRows([]);
      setStepItemRows([]);
      setInstancias([]);
      setChecks([]);
      setInstanceStepRows([]);
      setInstanceStepItemRows([]);
      setPodeGerenciar(false);
      setPodeCriar(false);
      setPodeOperar(false);
      setErro(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErro(null);
    try {
      const [
        templatesRes,
        stepsRes,
        stepItemsRes,
        instancesRes,
        instanceStepsRes,
        instanceStepItemsRes,
        checksRes,
        capsRes,
      ] = await Promise.all([
        db
          .from("workflow_templates")
          .select("*")
          .eq("tenant_id", selecionado.id)
          .order("name", { ascending: true }),
        db
          .from("workflow_template_steps")
          .select("*")
          .eq("tenant_id", selecionado.id)
          .order("sort_order", { ascending: true }),
        db
          .from("workflow_template_step_items")
          .select("*")
          .eq("tenant_id", selecionado.id)
          .order("sort_order", { ascending: true }),
        db
          .from("workflow_instances")
          .select("*")
          .eq("tenant_id", selecionado.id)
          .order("updated_at", { ascending: false }),
        db
          .from("workflow_instance_steps")
          .select("*")
          .eq("tenant_id", selecionado.id)
          .order("sort_order", { ascending: true }),
        db
          .from("workflow_instance_step_items")
          .select("*")
          .eq("tenant_id", selecionado.id)
          .order("sort_order", { ascending: true }),
        db.from("workflow_instance_item_checks").select("*").eq("tenant_id", selecionado.id),
        db.rpc("get_document_capabilities", { p_tenant_id: selecionado.id }),
      ]);

      if (req !== requisicaoRef.current) return;
      if (templatesRes.error) throw templatesRes.error;
      if (stepsRes.error) throw stepsRes.error;
      if (stepItemsRes.error) throw stepItemsRes.error;
      if (instancesRes.error) throw instancesRes.error;
      if (instanceStepsRes.error) throw instanceStepsRes.error;
      if (instanceStepItemsRes.error) throw instanceStepItemsRes.error;
      if (checksRes.error) throw checksRes.error;

      setTemplates(templatesRes.data ?? []);
      setStepRows(stepsRes.data ?? []);
      setStepItemRows(stepItemsRes.data ?? []);
      setInstancias(instancesRes.data ?? []);
      setInstanceStepRows(instanceStepsRes.data ?? []);
      setInstanceStepItemRows(instanceStepItemsRes.data ?? []);
      setChecks(checksRes.data ?? []);
      setPodeGerenciar(Boolean(capsRes.data?.[0]?.can_manage_templates));
      setPodeCriar(Boolean(capsRes.data?.[0]?.can_create));
      setPodeOperar(Boolean(capsRes.data?.[0]?.can_update));
      setTenantCarregadoId(selecionado.id);
    } catch (cause) {
      if (req !== requisicaoRef.current) return;
      setErro(
        cause instanceof Error
          ? cause.message
          : "Não foi possível carregar os fluxos personalizados desta Secretaria.",
      );
      setTenantCarregadoId(selecionado.id);
    } finally {
      if (req === requisicaoRef.current) setLoading(false);
    }
  }, [selecionado?.id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const etapasPorTemplate = useMemo(() => {
    const mapa = new Map<string, TemplateStep[]>();
    for (const etapa of stepRows) {
      const lista = mapa.get(etapa.template_id) ?? [];
      lista.push(etapa);
      mapa.set(etapa.template_id, lista);
    }
    for (const lista of mapa.values()) {
      lista.sort((a, b) => a.sort_order - b.sort_order);
    }
    return mapa;
  }, [stepRows]);

  const itensPorEtapa = useMemo(() => {
    const mapa = new Map<string, Tables<"workflow_template_step_items">[]>();
    for (const item of stepItemRows) {
      const lista = mapa.get(item.step_id) ?? [];
      lista.push(item);
      mapa.set(item.step_id, lista);
    }
    for (const lista of mapa.values()) {
      lista.sort((a, b) => a.sort_order - b.sort_order);
    }
    return mapa;
  }, [stepItemRows]);

  const passosPorInstancia = useMemo(() => {
    const mapa = new Map<string, Tables<"workflow_instance_steps">[]>();
    for (const passo of instanceStepRows) {
      const lista = mapa.get(passo.instance_id) ?? [];
      lista.push(passo);
      mapa.set(passo.instance_id, lista);
    }
    for (const lista of mapa.values()) {
      lista.sort((a, b) => a.sort_order - b.sort_order);
    }
    return mapa;
  }, [instanceStepRows]);

  const itensPorPassoInstancia = useMemo(() => {
    const mapa = new Map<string, Tables<"workflow_instance_step_items">[]>();
    for (const item of instanceStepItemRows) {
      const lista = mapa.get(item.instance_step_id) ?? [];
      lista.push(item);
      mapa.set(item.instance_step_id, lista);
    }
    for (const lista of mapa.values()) {
      lista.sort((a, b) => a.sort_order - b.sort_order);
    }
    return mapa;
  }, [instanceStepItemRows]);

  const temModelos = templates.length > 0;
  const dadosAtuais = Boolean(selecionado?.id) && tenantCarregadoId === selecionado?.id;

  function abrirNovo() {
    setEditando(null);
    setNome("");
    setDescricao("");
    setTipoEntidade("processo");
    setEtapas([criarEtapaVazia()]);
    setDialogAberto(true);
  }

  function abrirEdicao(template: Template) {
    setEditando(template);
    setNome(template.name);
    setDescricao(template.description ?? "");
    setTipoEntidade(normalizarTipoEntidade(template.entity_type));
    const atuais = etapasPorTemplate.get(template.id) ?? [];
    setEtapas(
      atuais.length > 0
        ? atuais.map((etapa) => ({
            key: proximaChaveRef.current++,
            name: etapa.name,
            description: etapa.description ?? "",
            checklist: (itensPorEtapa.get(etapa.id) ?? []).map((item) => item.name).join("\n"),
          }))
        : [criarEtapaVazia()],
    );
    setDialogAberto(true);
  }

  async function salvar() {
    if (!selecionado?.id || !session?.user.id || salvando) return;
    const erroValidacao = validarModeloFluxo({ name: nome, etapas });
    if (erroValidacao) {
      toast.error(erroValidacao);
      return;
    }

    const etapasNormalizadas = normalizarEtapasFluxo(etapas);

    const checklistsPorOrdem = etapas
      .filter((etapa) => etapa.name.trim().length > 0)
      .map((etapa) => parseChecklist(etapa.checklist));

    setSalvando(true);
    try {
      const stepsPayload = etapasNormalizadas.map((etapa) => ({
        name: etapa.name,
        description: etapa.description,
        sort_order: etapa.sort_order,
        checklist: checklistsPorOrdem[etapa.sort_order] ?? [],
      }));

      const { error: rpcError } = await db.rpc("save_workflow_template_atomic", {
        p_tenant_id: selecionado.id,
        p_template_id: editando?.id ?? null,
        p_name: nome.trim(),
        p_description: descricao.trim() || null,
        p_entity_type: tipoEntidade,
        p_steps: stepsPayload,
      });

      if (!rpcError) {
        toast.success(editando ? "Fluxo atualizado." : "Fluxo criado.");
      } else if (rpcError.code !== "PGRST202") {
        throw rpcError;
      } else if (editando) {
        // Fallback seguro enquanto a RPC atômica ainda não foi publicada: insere novas etapas antes de remover as antigas.
        const { data: existentes } = await db
          .from("workflow_template_steps")
          .select("id")
          .eq("tenant_id", selecionado.id)
          .eq("template_id", editando.id);
        const idsAntigos = (existentes ?? []).map((s) => s.id);
        const offset = 10_000;

        const { data: passosCriados, error: insertError } = await db
          .from("workflow_template_steps")
          .insert(
            etapasNormalizadas.map((etapa) => ({
              tenant_id: selecionado.id,
              template_id: editando.id,
              name: etapa.name,
              description: etapa.description,
              sort_order: etapa.sort_order + offset,
            })),
          )
          .select("id,sort_order");
        if (insertError) throw insertError;

        const itensCriados = (passosCriados ?? []).flatMap((passo) => {
          const ordemOriginal = passo.sort_order - offset;
          return (checklistsPorOrdem[ordemOriginal] ?? []).map((itemNome, indice) => ({
            tenant_id: selecionado.id!,
            step_id: passo.id,
            name: itemNome,
            sort_order: indice,
          }));
        });
        if (itensCriados.length > 0) {
          const { error: itemsError } = await db
            .from("workflow_template_step_items")
            .insert(itensCriados);
          if (itemsError) {
            await db
              .from("workflow_template_steps")
              .delete()
              .in(
                "id",
                (passosCriados ?? []).map((p) => p.id),
              );
            throw itemsError;
          }
        }

        const { error: updateError } = await db
          .from("workflow_templates")
          .update({
            name: nome.trim(),
            description: descricao.trim() || null,
            entity_type: tipoEntidade,
          })
          .eq("tenant_id", selecionado.id)
          .eq("id", editando.id);
        if (updateError) throw updateError;

        if (idsAntigos.length > 0) {
          const { error: deleteError } = await db
            .from("workflow_template_steps")
            .delete()
            .eq("tenant_id", selecionado.id)
            .in("id", idsAntigos);
          if (deleteError) throw deleteError;
        }

        for (const passo of passosCriados ?? []) {
          await db
            .from("workflow_template_steps")
            .update({ sort_order: passo.sort_order - offset })
            .eq("tenant_id", selecionado.id)
            .eq("id", passo.id);
        }

        toast.success("Fluxo atualizado.");
      } else {
        const { data, error: insertError } = await db
          .from("workflow_templates")
          .insert({
            tenant_id: selecionado.id,
            name: nome.trim(),
            description: descricao.trim() || null,
            entity_type: tipoEntidade,
            created_by: session.user.id,
          })
          .select("id")
          .single();
        if (insertError) throw insertError;

        const { data: passosCriados, error: stepsError } = await db
          .from("workflow_template_steps")
          .insert(
            etapasNormalizadas.map((etapa) => ({
              tenant_id: selecionado.id!,
              template_id: data.id,
              name: etapa.name,
              description: etapa.description,
              sort_order: etapa.sort_order,
            })),
          )
          .select("id,sort_order");
        if (stepsError) throw stepsError;

        const itensCriados = (passosCriados ?? []).flatMap((passo) =>
          (checklistsPorOrdem[passo.sort_order] ?? []).map((itemNome, indice) => ({
            tenant_id: selecionado.id!,
            step_id: passo.id,
            name: itemNome,
            sort_order: indice,
          })),
        );
        if (itensCriados.length > 0) {
          const { error: itemsError } = await db
            .from("workflow_template_step_items")
            .insert(itensCriados);
          if (itemsError) throw itemsError;
        }

        toast.success("Fluxo criado.");
      }

      setDialogAberto(false);
      await carregar();
    } catch (cause) {
      const mensagem = cause instanceof Error ? cause.message : String(cause);
      toast.error(
        mensagem.includes("ux_workflow_templates_tenant_name")
          ? "Já existe um fluxo com este nome nesta Secretaria."
          : "Não foi possível salvar o fluxo.",
      );
    } finally {
      setSalvando(false);
    }
  }

  async function alternarAtivo(template: Template) {
    if (!selecionado?.id || !podeGerenciar) return;
    const { error } = await db
      .from("workflow_templates")
      .update({ is_active: !template.is_active })
      .eq("tenant_id", selecionado.id)
      .eq("id", template.id);
    if (error) {
      toast.error("Não foi possível alterar a situação do fluxo.");
      return;
    }
    toast.success(template.is_active ? "Fluxo inativado." : "Fluxo ativado.");
    await carregar();
  }

  async function excluir() {
    if (!selecionado?.id || !excluindo || removendo) return;
    if (instancias.some((instancia) => instancia.template_id === excluindo.id)) {
      toast.error("Este fluxo já possui acompanhamentos. Inative-o em vez de excluir.");
      setExcluindo(null);
      return;
    }
    setRemovendo(true);
    try {
      const { error } = await db
        .from("workflow_templates")
        .delete()
        .eq("tenant_id", selecionado.id)
        .eq("id", excluindo.id);
      if (error) throw error;
      toast.success("Fluxo excluído.");
      setExcluindo(null);
      await carregar();
    } catch {
      toast.error("Não foi possível excluir o fluxo.");
    } finally {
      setRemovendo(false);
    }
  }

  function moverEtapa(indice: number, direcao: -1 | 1) {
    setEtapas((atuais) => {
      const destino = indice + direcao;
      if (destino < 0 || destino >= atuais.length) return atuais;
      const copia = [...atuais];
      const atual = copia[indice];
      const alvo = copia[destino];
      if (!atual || !alvo) return atuais;
      copia[indice] = alvo;
      copia[destino] = atual;
      return copia;
    });
  }

  if (carregandoTenant) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="primus-module-title">Fluxos personalizados</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Crie fluxos próprios, com etapas e ordem definidas pela Secretaria, para usar em
            processos, contratos, fornecedores, documentos ou outras rotinas.
          </p>
        </div>
        {podeGerenciar && (
          <Button onClick={abrirNovo} disabled={!selecionado}>
            <Plus className="size-4" aria-hidden="true" /> Novo fluxo
          </Button>
        )}
      </div>

      <Tabs
        key={`${selecionado?.id ?? ""}:${fluxoSolicitado ?? ""}`}
        defaultValue={fluxoSolicitado ? "acompanhamento" : "modelos"}
        className="space-y-4"
      >
        <TabsList>
          <TabsTrigger value="modelos">
            Modelos (<CounterValue value={templates.length} loading={loading} error={!!erro} />)
          </TabsTrigger>
          <TabsTrigger value="acompanhamento">
            Acompanhamento (
            <CounterValue value={instancias.length} loading={loading} error={!!erro} />)
          </TabsTrigger>
        </TabsList>

        <TabsContent value="modelos" className="space-y-4">
          {!selecionado ? (
            <Alert>
              <AlertTitle>Selecione uma Secretaria</AlertTitle>
              <AlertDescription>
                Escolha uma Secretaria no seletor superior para gerenciar os fluxos personalizados.
              </AlertDescription>
            </Alert>
          ) : erro ? (
            <Alert variant="destructive">
              <AlertTitle>Não foi possível carregar os fluxos</AlertTitle>
              <AlertDescription>{erro}</AlertDescription>
            </Alert>
          ) : loading || !dadosAtuais ? (
            <div
              className="space-y-4"
              aria-busy="true"
              aria-label="Carregando fluxos personalizados"
            >
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-44 rounded-2xl" />
                ))}
              </div>
            </div>
          ) : !temModelos ? (
            <EmptyState
              icon={ListTree}
              title="Nenhum fluxo personalizado"
              description="Crie um modelo de fluxo com as etapas da sua Secretaria. Depois você poderá vinculá-lo a processos, contratos, fornecedores e documentos."
              {...(podeGerenciar
                ? {
                    action: {
                      label: "Novo fluxo",
                      onClick: abrirNovo,
                      icon: Plus,
                    },
                  }
                : {})}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {templates.map((template) => {
                const etapasTemplate = etapasPorTemplate.get(template.id) ?? [];
                const emUso = instancias.some((instancia) => instancia.template_id === template.id);
                return (
                  <Card
                    key={template.id}
                    className="group flex flex-col justify-between rounded-2xl border border-border/70 bg-card/90 shadow-2xs transition-all duration-200 hover:border-primary/40 hover:shadow-xs"
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <CardTitle className="text-base font-semibold tracking-tight">
                            {template.name}
                          </CardTitle>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="rounded-full text-xs">
                              {rotuloTipoEntidade(template.entity_type)}
                            </Badge>
                            <Badge
                              variant="outline"
                              className={`rounded-full text-xs ${
                                template.is_active
                                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                  : "border-border bg-muted text-muted-foreground"
                              }`}
                            >
                              {template.is_active ? "Ativo" : "Inativo"}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {etapasTemplate.length} etapa(s)
                            </span>
                          </div>
                        </div>
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 text-primary">
                          <Workflow className="size-4" aria-hidden="true" />
                        </div>
                      </div>
                      {template.description && (
                        <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {template.description}
                        </p>
                      )}
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <ol className="space-y-1.5">
                        {etapasTemplate.slice(0, 5).map((etapa) => (
                          <li key={etapa.id} className="flex items-start gap-2 text-xs">
                            <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                              {etapa.sort_order + 1}
                            </span>
                            <span className="min-w-0 truncate text-foreground">{etapa.name}</span>
                          </li>
                        ))}
                        {etapasTemplate.length > 5 && (
                          <li className="pl-6 text-xs text-muted-foreground">
                            +{etapasTemplate.length - 5} etapa(s)
                          </li>
                        )}
                      </ol>
                      {podeGerenciar && (
                        <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3">
                          <Button size="sm" variant="outline" onClick={() => abrirEdicao(template)}>
                            <Pencil className="mr-1.5 size-3.5" aria-hidden="true" /> Editar
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void alternarAtivo(template)}
                          >
                            <Power className="mr-1.5 size-3.5" aria-hidden="true" />
                            {template.is_active ? "Inativar" : "Ativar"}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            disabled={emUso}
                            title={
                              emUso
                                ? "Este fluxo já possui acompanhamentos. Inative-o em vez de excluir."
                                : undefined
                            }
                            onClick={() => setExcluindo(template)}
                          >
                            <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" /> Excluir
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="acompanhamento" className="space-y-4">
          {!selecionado ? (
            <Alert>
              <AlertTitle>Selecione uma Secretaria</AlertTitle>
              <AlertDescription>
                Escolha uma Secretaria no seletor superior para acompanhar os fluxos.
              </AlertDescription>
            </Alert>
          ) : erro ? (
            <Alert variant="destructive">
              <AlertTitle>Não foi possível carregar os fluxos</AlertTitle>
              <AlertDescription>{erro}</AlertDescription>
            </Alert>
          ) : loading || !dadosAtuais ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-52 rounded-2xl" />
              ))}
            </div>
          ) : (
            <WorkflowInstancesPanel
              initialInstanceId={fluxoSolicitado}
              tenantId={selecionado.id}
              templates={templates}
              stepsByTemplate={etapasPorTemplate}
              instanceStepsByInstance={passosPorInstancia}
              instanceItemsByStep={itensPorPassoInstancia}
              instances={instancias}
              checks={checks}
              loading={false}
              canCreate={podeCriar}
              canOperate={podeOperar}
              onReload={carregar}
            />
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={dialogAberto} onOpenChange={(aberto) => !salvando && setDialogAberto(aberto)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editando ? "Editar fluxo" : "Novo fluxo"}</DialogTitle>
            <DialogDescription>
              Defina o tipo de vínculo e as etapas na ordem em que devem acontecer.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
              <div className="space-y-1.5">
                <Label htmlFor="fluxo-nome">Nome do fluxo</Label>
                <Input
                  id="fluxo-nome"
                  value={nome}
                  maxLength={120}
                  onChange={(event) => setNome(event.target.value)}
                  placeholder="Ex.: Fluxo de serviços internos"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fluxo-tipo">Tipo de vínculo</Label>
                <Select
                  value={tipoEntidade}
                  onValueChange={(valor) => setTipoEntidade(valor as WorkflowEntityType)}
                >
                  <SelectTrigger id="fluxo-tipo">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WORKFLOW_ENTITY_TYPES.map((tipo) => (
                      <SelectItem key={tipo.id} value={tipo.id}>
                        {tipo.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fluxo-descricao">Descrição (opcional)</Label>
              <Textarea
                id="fluxo-descricao"
                value={descricao}
                maxLength={2000}
                rows={2}
                onChange={(event) => setDescricao(event.target.value)}
                placeholder="Explique quando este fluxo deve ser usado."
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>Etapas</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setEtapas((atuais) => [...atuais, criarEtapaVazia()])}
                >
                  <Plus className="mr-1.5 size-3.5" aria-hidden="true" /> Adicionar etapa
                </Button>
              </div>

              {etapas.length === 0 ? (
                <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                  Nenhuma etapa adicionada. Use “Adicionar etapa” para começar.
                </p>
              ) : (
                <ol className="space-y-2">
                  {etapas.map((etapa, indice) => (
                    <li
                      key={etapa.key}
                      className="rounded-xl border border-border/70 bg-muted/20 p-3"
                    >
                      <div className="flex items-start gap-2">
                        <span className="mt-2 flex size-6 shrink-0 items-center justify-center rounded-full bg-card text-xs font-semibold text-muted-foreground">
                          {indice + 1}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <Input
                            value={etapa.name}
                            maxLength={160}
                            aria-label={`Nome da etapa ${indice + 1}`}
                            placeholder="Nome da etapa"
                            onChange={(event) =>
                              setEtapas((atuais) =>
                                atuais.map((item) =>
                                  item.key === etapa.key
                                    ? { ...item, name: event.target.value }
                                    : item,
                                ),
                              )
                            }
                          />
                          <Input
                            value={etapa.description}
                            maxLength={2000}
                            aria-label={`Descrição da etapa ${indice + 1}`}
                            placeholder="Descrição (opcional)"
                            onChange={(event) =>
                              setEtapas((atuais) =>
                                atuais.map((item) =>
                                  item.key === etapa.key
                                    ? { ...item, description: event.target.value }
                                    : item,
                                ),
                              )
                            }
                          />
                          <Textarea
                            value={etapa.checklist}
                            rows={2}
                            maxLength={6000}
                            aria-label={`Checklist da etapa ${indice + 1}`}
                            placeholder="Checklist da etapa (um item por linha)"
                            onChange={(event) =>
                              setEtapas((atuais) =>
                                atuais.map((item) =>
                                  item.key === etapa.key
                                    ? { ...item, checklist: event.target.value }
                                    : item,
                                ),
                              )
                            }
                          />
                        </div>
                        <div className="flex shrink-0 flex-col gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7"
                            aria-label={`Mover etapa ${indice + 1} para cima`}
                            disabled={indice === 0}
                            onClick={() => moverEtapa(indice, -1)}
                          >
                            <ArrowUp className="size-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7"
                            aria-label={`Mover etapa ${indice + 1} para baixo`}
                            disabled={indice === etapas.length - 1}
                            onClick={() => moverEtapa(indice, 1)}
                          >
                            <ArrowDown className="size-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7 text-destructive hover:text-destructive"
                            aria-label={`Remover etapa ${indice + 1}`}
                            onClick={() =>
                              setEtapas((atuais) => atuais.filter((item) => item.key !== etapa.key))
                            }
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDialogAberto(false)}
              disabled={salvando}
            >
              Cancelar
            </Button>
            <Button type="button" onClick={() => void salvar()} disabled={salvando}>
              {salvando && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              {editando ? "Salvar alterações" : "Criar fluxo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(excluindo)}
        onOpenChange={(aberto) => !aberto && !removendo && setExcluindo(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir fluxo personalizado</AlertDialogTitle>
            <AlertDialogDescription>
              O fluxo “{excluindo?.name}” e suas etapas serão removidos. Registros que já utilizam
              este fluxo em versões futuras não serão afetados retroativamente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removendo}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={removendo}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void excluir()}
            >
              {removendo && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-muted-foreground">
        <Layers className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        Os modelos definem as etapas. Cada execução fica registrada no acompanhamento, com
        responsável, prazo e histórico completo das movimentações.
      </p>
    </div>
  );
}
