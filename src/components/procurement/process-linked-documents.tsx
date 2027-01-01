import { ListPagination } from "@/components/list-pagination";
import { interpretarPassagensProcesso, nomeEtapa } from "@/lib/process-detail-workflow";
import { type AssigneeMember } from "@/components/assignee-select";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Loader2, Plus, FileText, ExternalLink, Eye } from "lucide-react";
import { carregarTodasAsPaginas, db, listTemplateGovernanceOptions } from "@/lib/db";
import { isMissingSchemaError } from "@/lib/schema-fallback";
import { TemplateGovernanceFields } from "@/lib/template-governance";
import { Tables } from "@/integrations/supabase/types";
import { DocumentViewerSheet } from "@/components/documents/document-viewer-sheet";
import {
  filterAndSortTemplatesForContext,
  ROTULOS_CATEGORIA_MODELO,
} from "@/lib/document-templates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const TIPOS_DOCUMENTO_PROCESSO = [
  { value: "dfd", label: "DFD" },
  { value: "etp", label: "ETP" },
  { value: "risk_analysis", label: "Análise de riscos" },
  { value: "risk_matrix", label: "Matriz contratual" },
  { value: "tr", label: "Termo de Referência" },
] as const;

const ROTULOS_TIPO_DOCUMENTO: Record<string, string> = {
  ...ROTULOS_CATEGORIA_MODELO,
  custom: "Documento personalizado",
};

const DOCUMENTOS_POR_PAGINA = 10;

type ModeloProcesso = Pick<
  Tables<"document_templates">,
  | "id"
  | "title"
  | "template_type"
  | "is_active"
  | "availability_scopes"
  | "process_stages"
  | "version"
> &
  TemplateGovernanceFields;

export function HistoricoPassagensProcesso(props: {
  tenantId: string;
  processId: string;
  members: AssigneeMember[] | null | undefined;
}) {
  const consulta = useQuery({
    queryKey: ["processo-passagens", props.tenantId, props.processId],
    queryFn: async () => {
      const { data, error } = await db
        .from("audit_events")
        .select("id,action,actor_id,created_at,details,entity,entity_id")
        .eq("tenant_id", props.tenantId)
        .eq("entity", "procurement_processes")
        .eq("entity_id", props.processId)
        .in("action", [
          "process.stage_advanced",
          "process.stage_returned",
          "process.stage_exception",
        ])
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return interpretarPassagensProcesso(data ?? []);
    },
  });
  const nomeAtor = (id: string | null) =>
    (id && props.members?.find((m) => m.user_id === id)?.profiles?.full_name) || "Usuário";
  return (
    <section aria-label="Histórico de passagem de etapa" className="space-y-2">
      <h3 className="text-sm font-semibold">Histórico de passagem</h3>
      {consulta.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando histórico…</p>
      ) : consulta.isError ? (
        <p className="text-sm text-destructive">
          Não foi possível carregar o histórico de passagem agora.
        </p>
      ) : (consulta.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma passagem registrada ainda. Avanços e devoluções com nota passam a aparecer aqui
          após a migration do histórico ser aplicada.
        </p>
      ) : (
        <ul className="space-y-2">
          {(consulta.data ?? []).map((evento) => (
            <li key={evento.id} className="rounded-md border p-3 text-sm">
              <b>{evento.devolucao ? "Devolução" : "Avanço"}:</b> {nomeEtapa(evento.de)} →{" "}
              {nomeEtapa(evento.para)} · {new Date(evento.created_at).toLocaleString("pt-BR")} ·{" "}
              {nomeAtor(evento.actor_id)}
              {evento.responsavelSeguinte && <> · passou para {evento.responsavelSeguinte}</>}
              {evento.etapasPuladas.length > 0 && (
                <span className="text-muted-foreground">
                  {" "}
                  · etapas não aplicáveis puladas:{" "}
                  {evento.etapasPuladas.map((id) => nomeEtapa(id)).join(", ")}
                </span>
              )}
              {evento.nota && <p className="mt-1 text-muted-foreground">“{evento.nota}”</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function DocumentosVinculados(props: {
  aberto: boolean;
  userId: string;
  tenantId: string;
  processId: string;
  processStage?: string | null;
}) {
  const [pagina, setPagina] = useState(1);
  const [visualizarId, setVisualizarId] = useState<string | null>(null);
  const { tenantId, userId, processId } = props;
  const enabled = props.aberto && Boolean(userId && tenantId && processId);
  const inicio = (pagina - 1) * DOCUMENTOS_POR_PAGINA;
  const lista = useQuery({
    queryKey: ["process-documents", userId, tenantId, processId, pagina],
    enabled,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error, count } = await db
        .from("generated_documents")
        .select("id,title,document_type,template_version,created_at,status", { count: "exact" })
        .eq("tenant_id", tenantId)
        .eq("process_id", processId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(inicio, inicio + DOCUMENTOS_POR_PAGINA - 1)
        .abortSignal(signal);
      if (error) throw error;
      return { rows: data, total: count ?? data.length };
    },
  });
  const modelos = useQuery({
    queryKey: ["process-template-options", userId, tenantId],
    enabled,
    staleTime: 30_000,
    gcTime: 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        return await carregarTodasAsPaginas<ModeloProcesso>((from, to) =>
          listTemplateGovernanceOptions({ tenantId, from, to, signal }),
        );
      } catch (error) {
        // Sem a migration da Fase 6, lista como antes (modelo ativo).
        if (!isMissingSchemaError(error, ["governance_status", "approved_version"])) throw error;
        return carregarTodasAsPaginas<ModeloProcesso>((from, to) =>
          db
            .from("document_templates")
            .select("id,title,template_type,is_active,availability_scopes,process_stages,version")
            .eq("tenant_id", tenantId)
            .eq("is_active", true)
            .order("title")
            .order("id")
            .range(from, to)
            .abortSignal(signal),
        );
      }
    },
  });
  const previa = useQuery({
    queryKey: ["process-document-preview", userId, tenantId, processId, visualizarId],
    enabled: enabled && !!visualizarId,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      if (!visualizarId) return null;
      const { data, error } = await db
        .from("generated_documents")
        .select(
          "id,title,document_type,created_at,status,content_snapshot,signed_name,signed_email,signed_at,signed_pdf_sha256",
        )
        .eq("tenant_id", tenantId)
        .eq("process_id", processId)
        .eq("id", visualizarId)
        .abortSignal(signal)
        .single();
      if (error) throw error;
      return data;
    },
  });
  const documentos = lista.data?.rows ?? [];
  const total = lista.data?.total ?? 0;
  const modelosDisponiveis = modelos.data ?? [];

  const statusLabel: Record<string, string> = {
    draft: "Rascunho",
    signed: "Assinado",
    cancelled: "Cancelado",
  };
  const modelosFiltrados = filterAndSortTemplatesForContext(modelosDisponiveis, {
    scope: "processos",
    processStage: props.processStage ?? null,
    status: "active",
    governanceEligibleOnly: true,
  });

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold">
            <FileText className="h-4 w-4 text-primary" aria-hidden />
            Documentos vinculados
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            DFD, ETP, Termo de Referência, pareceres e demais documentos deste processo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link to="/documentos">
              Abrir GED <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </Button>
        </div>
      </div>
      <div className="space-y-3 p-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Gerar documento deste processo
          </p>
          <div className="flex flex-wrap gap-2">
            {modelosFiltrados.length > 0
              ? modelosFiltrados.map((modelo) => (
                  <Button
                    key={modelo.id}
                    asChild
                    size="sm"
                    variant={modelo.recommendedForStage ? "secondary" : "outline"}
                    className="min-h-9"
                  >
                    <Link
                      to="/documentos"
                      search={{ processo: props.processId, modeloId: modelo.id } as never}
                      aria-label={`Gerar ${modelo.title} para este processo`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      {modelo.title}
                      {modelo.recommendedForStage && (
                        <Badge variant="outline" className="ml-1 text-xs">
                          Etapa atual
                        </Badge>
                      )}
                    </Link>
                  </Button>
                ))
              : TIPOS_DOCUMENTO_PROCESSO.map((tipo) => (
                  <Button key={tipo.value} asChild size="sm" variant="outline" className="min-h-9">
                    <Link
                      to="/documentos"
                      search={{ processo: props.processId, tipo: tipo.value } as never}
                      aria-label={`Gerar ${tipo.label} para este processo`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      {tipo.label}
                    </Link>
                  </Button>
                ))}
          </div>
          <p className="text-xs text-muted-foreground">
            A geração exige que o modelo correspondente esteja instalado na Biblioteca-base desta
            Secretaria e que seu perfil tenha permissão para criar documentos.
          </p>
        </div>
        {modelos.isError && (
          <Button size="sm" variant="outline" onClick={() => void modelos.refetch()}>
            Tentar carregar os modelos novamente
          </Button>
        )}
        <div className="border-t pt-3">
          {lista.isPending ? (
            <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Carregando documentos…
            </div>
          ) : lista.isError ? (
            <div role="alert" className="space-y-2 text-sm">
              <p>Não foi possível carregar os documentos deste processo.</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => (pagina === 1 ? void lista.refetch() : setPagina(1))}
              >
                {pagina === 1 ? "Tentar novamente" : "Voltar à primeira página"}
              </Button>
            </div>
          ) : documentos.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">
              Nenhum documento foi gerado ou vinculado a este processo. Use o GED para escolher um
              modelo e gerar o primeiro documento.
            </p>
          ) : (
            documentos.map((documento) => (
              <div
                key={documento.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{documento.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {ROTULOS_TIPO_DOCUMENTO[documento.document_type] ?? documento.document_type}
                    {documento.template_version ? ` · Modelo v${documento.template_version}` : ""}
                    {" · "}
                    {new Date(documento.created_at).toLocaleString("pt-BR")}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    disabled={previa.isFetching}
                    onClick={() => setVisualizarId(documento.id)}
                    aria-label={`Visualizar ${documento.title}`}
                    title="Visualização rápida"
                  >
                    <Eye className="h-3.5 w-3.5 mr-1" />
                    Visualizar
                  </Button>
                  <Badge variant={documento.status === "signed" ? "default" : "secondary"}>
                    {statusLabel[documento.status] ?? documento.status}
                  </Badge>
                </div>
              </div>
            ))
          )}
          {previa.isFetching && <p role="status">Carregando prévia…</p>}
          {previa.isError && (
            <div role="alert" className="flex items-center gap-2 text-sm">
              Não foi possível abrir o documento.
              <Button size="sm" variant="outline" onClick={() => void previa.refetch()}>
                Tentar novamente
              </Button>
            </div>
          )}
          {total > 0 && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              Exibindo {documentos.length} de {total} documento(s) vinculados a este processo.
            </p>
          )}
          <ListPagination
            label="Documentos vinculados"
            pagination={{
              page: pagina,
              totalPages: Math.ceil(total / DOCUMENTOS_POR_PAGINA),
              start: inicio + 1,
              end: inicio + documentos.length,
              setPage: (page) => {
                setVisualizarId(null);
                setPagina(page);
              },
            }}
          />
        </div>
      </div>

      <DocumentViewerSheet
        documento={previa.data ?? null}
        aberto={Boolean(previa.data)}
        onOpenChange={(aberto) => {
          if (!aberto) setVisualizarId(null);
        }}
        onImprimir={() => window.print()}
      />
    </Card>
  );
}
