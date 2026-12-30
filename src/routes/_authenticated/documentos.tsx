import { RecordAiAction } from "@/components/ai/record-ai-action";
import { CounterValue } from "@/components/counter-value";
import { TestDataVisibilityToggle } from "@/components/test-data-visibility";
import { useTestDataVisibility } from "@/hooks/use-test-data-visibility";
import {
  hasExplicitTestMarker,
  isTestContract,
  isTestGeneratedDocument,
  isTestProcess,
  isTestSupplier,
  isTestSupplierDocument,
  partitionTestData,
  testSupplierIdSet,
} from "@/lib/test-data-visibility";
import { ListPagination } from "@/components/list-pagination";
import { useServerPage } from "@/hooks/use-server-page";
import { useSupplierOptions } from "@/hooks/use-supplier-options";
import { usePageDetails } from "@/hooks/use-page-details";
import { SupplierSelect } from "@/components/supplier-select";
import { AnnualDemandSource } from "@/components/annual-demand-source";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FilePlus2,
  FileText,
  History,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ReportExportActions } from "@/components/reports/report-export-actions";
import { DocumentExpiryCockpit } from "@/components/documents/document-expiry-cockpit";
import { GuidedDocumentActions } from "@/components/documents/guided-document-actions";
import { OfficialDossierDetailSheet } from "@/components/documents/official-dossier-detail-sheet";
import { SupplierComplianceSheet } from "@/components/documents/supplier-compliance-sheet";
import { UnifiedDossiersTab } from "@/components/documents/unified-dossiers-tab";
import type { OfficialDossierItem } from "@/lib/unified-dossier-helper";
import {
  FUNDAMENTOS_LEGAIS_PADRAO,
  ROTULOS_STATUS_FISCALIZACAO,
  ROTULOS_TIPO_FISCALIZACAO,
  type SeveridadeFiscalizacao,
  type StatusFiscalizacao,
  type TipoRegistroFiscalizacao,
} from "@/lib/contract-inspections-helper";
import type { CsvColumn } from "@/lib/csv-export";
import { ETAPAS } from "@/lib/contratacao";
import { gerarRoteiroEstruturadoAgu } from "@/lib/agu-etp-tr-helper";
import {
  DEFAULT_OPTIONAL_INTEGRATIONS,
  type OptionalIntegrationsStatus,
} from "@/lib/optional-integrations-helper";
import {
  ETAPAS_FLUXO_CONTRATACAO,
  buildSamplePreviewContext,
  classificarEtapaFluxoModelo,
  contarModelosPorFluxo,
  defaultTemplateScopeConfig,
  extractTemplatePlaceholders,
  filterAndSortTemplatesForContext,
  renderTemplateSamplePreview,
  ROTULOS_CATEGORIA_MODELO,
  ROTULOS_ESCOPO_MODELO,
  ROTULOS_ETAPA_MODELO,
  sanitizeAvailabilityScopes,
  sanitizeProcessStages,
  TEMPLATE_AVAILABILITY_SCOPES,
  TEMPLATE_CATEGORY_OPTIONS,
  type EtapaFluxoContratacaoId,
  type TemplateAvailabilityScope,
} from "@/lib/document-templates";
import {
  carregarTodasAsPaginas,
  db,
  loadContractAmendments,
  setDocumentTemplateGovernance,
} from "@/lib/db";
import { amendmentSummary, isCancelledAmendment, isDraftAmendment } from "@/lib/amendment-draft";
import {
  AMENDMENT_LINK_UNAVAILABLE_MESSAGE,
  TEMPLATE_GOVERNANCE_UNAVAILABLE_MESSAGE,
  isMissingSchemaError,
} from "@/lib/schema-fallback";
import {
  governancaDisponivel,
  modeloEfetivoParaGeracao,
  pendenciasGovernanca,
  podeAprovarModelo,
  podeGerarComModelo,
  statusGovernanca,
  temRascunhoMaisNovoQueAprovada,
  ROTULOS_GOVERNANCA_MODELO,
  type TemplateGovernanceFields,
} from "@/lib/template-governance";
import { AssigneeSelect, useAssignees } from "@/components/assignee-select";
import {
  FINALIDADES_DOCUMENTO,
  finalidadeDoTipoModelo,
  lacunasObrigatorias,
  modelosAprovadosDaFinalidade,
  rotuloInstrumento,
  type FinalidadeDocumento,
} from "@/lib/direct-document";
import {
  deleteFileFromR2,
  downloadBlob,
  getSignedDownloadUrl,
  uploadDocumentTemplateSource,
  uploadFileToR2,
} from "@/lib/r2-storage-client";
import { useTenant } from "@/hooks/use-tenant";
import { useContractCapabilities } from "@/hooks/use-contract-capabilities";
import { useAuth } from "@/hooks/use-auth";
import { DocumentViewerSheet } from "@/components/documents/document-viewer-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Json, Tables } from "@/integrations/supabase/types";
import { getSanctionDisplayStatus } from "@/lib/supplier-sanctions";
import { diagnosticarConformidadeContratoPncp } from "@/lib/pncp-compliance-helper";
import { importarTextoDeModelo } from "@/lib/docx-import";
import {
  isMissingDocumentTemplateSourcesTable,
  valuesForUneditedSource,
} from "@/lib/document-source";
import { uploadAndLinkDocumentSource } from "@/lib/document-source-upload";
import {
  buildDocumentTemplateSchema,
  buildDocumentVariableValues,
  DOCUMENT_TEMPLATE_VARIABLES,
  extractPendingDocumentFields,
  renderDocumentTemplate,
  type DocumentVariableContext,
} from "@/lib/document-variables";
import {
  amendmentSnapshotDifferences,
  amendmentTemplateType,
  buildAmendmentOriginSnapshot,
} from "@/lib/amendment-document";
import {
  extractGoogleDriveFileId,
  normalizeExternalDocumentUrl,
} from "@/lib/external-document-url";

export const Route = createFileRoute("/_authenticated/documentos")({
  head: () => ({
    meta: [
      { title: "Documentos — Primus Gestão" },
      {
        name: "description",
        content:
          "Gestão de documentos oficiais e acompanhamento de vencimentos da Secretaria no Primus Gestão.",
      },
      { property: "og:title", content: "Documentos — Primus Gestão" },
      {
        property: "og:description",
        content:
          "Gestão de documentos oficiais e acompanhamento de vencimentos da Secretaria no Primus Gestão.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Documentos,
  validateSearch: (search: Record<string, unknown>): DocumentSearch => {
    const result: DocumentSearch = {};
    for (const key of DOCUMENT_SEARCH_KEYS) {
      const value = search[key];
      if (typeof value === "string" && value.trim()) result[key] = value;
    }
    if (search["novo"] === 1 || search["novo"] === "1") result.novo = "1";
    return result;
  },
});

const DOCUMENT_SEARCH_KEYS = [
  "documento",
  "fornecedor",
  "novo",
  "processo",
  "contrato",
  "aditivo",
  "tipo",
  "modelo",
  "modeloId",
  "voltar",
] as const;

type DocumentSearch = Partial<Record<(typeof DOCUMENT_SEARCH_KEYS)[number], string | undefined>>;

type Fornecedor = Pick<Tables<"suppliers">, "id" | "legal_name" | "trade_name" | "cnpj" | "city">;
type DocumentoFornecedor = Tables<"supplier_documents">;
// Governança (Fase 6) ainda não está nos tipos gerados; sem a migration os
// campos vêm ausentes e a tela mantém o comportamento anterior.
type Modelo = Tables<"document_templates"> & TemplateGovernanceFields;
type ModeloCatalogo = Tables<"document_template_catalog">;
type VersaoModelo = Tables<"document_template_versions"> & {
  owner_user_id?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
};

function isPrivateStoredProvider(provider: string | null | undefined): boolean {
  return provider === "supabase_storage" || provider === "r2";
}
type ProcessoContratacao = Pick<
  Tables<"procurement_processes">,
  | "id"
  | "number"
  | "title"
  | "description"
  | "modality"
  | "stage"
  | "status"
  | "priority"
  | "requesting_unit"
  | "responsible_name"
  | "estimated_value"
  | "due_date"
>;
type ContratoGeracao = Pick<
  Tables<"contracts">,
  | "id"
  | "number"
  | "object"
  | "process_id"
  | "supplier_id"
  | "status"
  | "instrument_type"
  | "modality"
  | "total_value"
  | "start_date"
  | "end_date"
  | "manager_name"
  | "inspector_name"
  | "ordinance"
  | "created_at"
  | "pncp_control_number"
  | "pncp_published_at"
  | "pncp_url"
>;
type CampoComplementar = {
  key: string;
  label: string;
  required?: boolean;
  source?: string;
};
// O índice alimenta filtros e contagens. Textos e assinaturas são lidos apenas na página ativa.
type DocumentoGerado = Omit<
  Tables<"generated_documents">,
  "process_snapshot" | "variables_snapshot"
> & {
  template_title_snapshot?: string | null;
  template_legal_basis?: string | null;
  template_approved_at?: string | null;
  template_approved_by?: string | null;
  template_owner_user_id?: string | null;
};
type ResumoGerado = Pick<
  DocumentoGerado,
  | "id"
  | "template_id"
  | "updated_at"
  | "amendment_id"
  | "status"
  | "title"
  | "supplier_id"
  | "contract_id"
  | "process_id"
>;
type AditivoGeracao = Pick<
  Tables<"contract_amendments">,
  "id" | "contract_id" | "number" | "kind" | "new_end_date" | "value_change" | "notes"
> & {
  // Fase 7: minuta pode nascer do rascunho ou do formalizado.
  signed_at: string | null;
  status: string;
  effects: unknown;
};
type FluxoDocumento = {
  document_id: string;
  status: string;
  submitted_by: string | null;
  submitted_at: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_comment: string | null;
  events: Json;
};

const LIMITE_ARQUIVO_PRIVADO = 20 * 1024 * 1024;
const TIPOS_ARQUIVO_PRIVADO: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

async function validarArquivoPrivado(file: File): Promise<{ mimeType: string; extension: string }> {
  if (file.size < 1 || file.size > LIMITE_ARQUIVO_PRIVADO) {
    throw new Error("O arquivo precisa ter entre 1 byte e 20 MB.");
  }

  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const mimeType = TIPOS_ARQUIVO_PRIVADO[extension];
  if (!mimeType) {
    throw new Error("Formato não permitido. Use PDF, DOC, DOCX, XLS, XLSX, JPG ou PNG.");
  }

  if (file.type && file.type !== "application/octet-stream" && file.type !== mimeType) {
    throw new Error("O tipo informado pelo navegador não corresponde à extensão do arquivo.");
  }

  const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const startsWith = (expected: number[]) =>
    expected.every((byte, index) => signature[index] === byte);

  const validSignature =
    (extension === "pdf" && new TextDecoder().decode(signature.slice(0, 5)) === "%PDF-") ||
    ((extension === "jpg" || extension === "jpeg") && startsWith([0xff, 0xd8, 0xff])) ||
    (extension === "png" && startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
    ((extension === "doc" || extension === "xls") &&
      startsWith([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) ||
    ((extension === "docx" || extension === "xlsx") &&
      signature[0] === 0x50 &&
      signature[1] === 0x4b &&
      (signature[2] === 0x03 || signature[2] === 0x05 || signature[2] === 0x07));

  if (!validSignature) {
    throw new Error("O conteúdo do arquivo não corresponde ao formato selecionado.");
  }

  return { mimeType, extension };
}

function nomeSeguroArquivo(name: string): string {
  return name
    .normalize("NFC")
    .replace(/[\\/]/g, "_")
    .replace(/\p{Cc}/gu, "_")
    .trim()
    .slice(0, 255);
}
type Capacidades = {
  can_view: boolean;
  can_create: boolean;
  can_update: boolean;
  can_sign: boolean;
  can_manage_templates: boolean;
};

const TIPOS = [
  ["contrato", "Contrato"],
  ["certidao_federal", "Certidão federal"],
  ["certidao_estadual", "Certidão estadual"],
  ["certidao_municipal", "Certidão municipal"],
  ["fgts", "Regularidade do FGTS"],
  ["trabalhista", "Certidão trabalhista"],
  ["sanitaria", "Licença sanitária"],
  ["alvara", "Alvará"],
  ["proposta", "Proposta"],
  ["outros", "Outros"],
] as const;

function dataLocal(data: string | null): string {
  if (!data) return "Sem vencimento";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(
    new Date(`${data}T12:00:00Z`),
  );
}

function situacaoVencimento(data: string | null): {
  label: string;
  variant: "destructive" | "secondary" | "outline";
} {
  if (!data) return { label: "Sem vencimento", variant: "outline" };
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const vencimento = new Date(`${data}T00:00:00`);
  const dias = Math.ceil((vencimento.getTime() - hoje.getTime()) / 86400000);
  if (dias < 0) return { label: "Vencido", variant: "destructive" };
  if (dias <= 30)
    return {
      label: dias === 0 ? "Vence hoje" : `Vence em ${dias} dia(s)`,
      variant: "secondary",
    };
  return { label: "Em dia", variant: "outline" };
}

function Documentos() {
  const { selecionado } = useTenant();
  const { capabilities: capacidadesContratos } = useContractCapabilities(selecionado?.id);
  const {
    documento: documentoParam,
    fornecedor: fornecedorAtalho,
    novo: novoDocumentoAtalho,
    processo: processoAtalho,
    contrato: contratoAtalho,
    aditivo: aditivoAtalho,
    tipo: tipoAtalho,
    modelo: modeloAtalho,
    modeloId: modeloIdAtalho,
  } = Route.useSearch();
  const navigateShortcut = Route.useNavigate();
  const documentoParamRef = useRef<string | null>(null);
  const tenantIdRef = useRef<string | null>(selecionado?.id ?? null);
  tenantIdRef.current = selecionado?.id ?? null;
  const tenantAnteriorRef = useRef<string | null>(selecionado?.id ?? null);
  const { session } = useAuth();
  const { loadOptions } = useSupplierOptions(session?.user.id);
  const [capacidades, setCapacidades] = useState<Capacidades>({
    can_view: false,
    can_create: false,
    can_update: false,
    can_sign: false,
    can_manage_templates: false,
  });
  // Geração de minuta/documento tem permissão própria (documents:generate);
  // enquanto as capacidades de contratos não carregam, vale o comportamento
  // anterior (documents:create). Exportação idem (reports:export).
  const podeGerarDocumento =
    capacidadesContratos === null ? capacidades.can_create : capacidadesContratos.documentsGenerate;
  const podeExportarRelatorio = capacidadesContratos === null || capacidadesContratos.reportsExport;
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [municipioSecretaria, setMunicipioSecretaria] = useState("");
  const [ufSecretaria, setUfSecretaria] = useState("");
  const [cnpjSecretaria, setCnpjSecretaria] = useState("");
  const [codigoIbgeSecretaria, setCodigoIbgeSecretaria] = useState("");
  const [documentos, setDocumentos] = useState<DocumentoFornecedor[]>([]);
  const [documentoArquivando, setDocumentoArquivando] = useState<DocumentoFornecedor | null>(null);
  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [catalogo, setCatalogo] = useState<ModeloCatalogo[]>([]);
  const [processos, setProcessos] = useState<ProcessoContratacao[]>([]);
  const [contratos, setContratos] = useState<ContratoGeracao[]>([]);
  const [aditivos, setAditivos] = useState<AditivoGeracao[]>([]);
  const [sancoesFornecedores, setSancoesFornecedores] = useState<Tables<"supplier_sanctions">[]>(
    [],
  );
  const [registrosFiscalizacao, setRegistrosFiscalizacao] = useState<
    Tables<"contract_inspection_records">[]
  >([]);
  const [gerados, setGerados] = useState<ResumoGerado[]>([]);
  const [podeEnviarAprovacao, setPodeEnviarAprovacao] = useState(false);
  const [podeAprovarDocumento, setPodeAprovarDocumento] = useState(false);
  const { showTestData, setShowTestData } = useTestDataVisibility();
  // Segregação de dados de teste: resumo, contadores, listas, dossiês e
  // exportações derivam das coleções visíveis; ligar a alternância volta tudo.
  // Modelos/biblioteca são catálogo de configuração, não registro operacional
  // de demonstração, e permanecem como estão.
  const idsFornecedoresTeste = useMemo(() => testSupplierIdSet(fornecedores), [fornecedores]);
  const particaoDocumentos = useMemo(
    () => partitionTestData(documentos, (doc) => isTestSupplierDocument(doc, idsFornecedoresTeste)),
    [documentos, idsFornecedoresTeste],
  );
  const particaoContratos = useMemo(
    () =>
      partitionTestData(contratos, (contrato) => isTestContract(contrato, idsFornecedoresTeste)),
    [contratos, idsFornecedoresTeste],
  );
  const particaoProcessos = useMemo(() => partitionTestData(processos, isTestProcess), [processos]);
  const idsContratosTeste = useMemo(
    () => new Set(particaoContratos.testRecords.map((contrato) => contrato.id)),
    [particaoContratos],
  );
  const idsProcessosTeste = useMemo(
    () => new Set(particaoProcessos.testRecords.map((processo) => processo.id)),
    [particaoProcessos],
  );
  const particaoGerados = useMemo(
    () =>
      partitionTestData(gerados, (doc) =>
        isTestGeneratedDocument(doc, {
          testSupplierIds: idsFornecedoresTeste,
          testContractIds: idsContratosTeste,
          testProcessIds: idsProcessosTeste,
        }),
      ),
    [gerados, idsFornecedoresTeste, idsContratosTeste, idsProcessosTeste],
  );
  const fornecedoresVisiveis = useMemo(
    () => (showTestData ? fornecedores : fornecedores.filter((f) => !isTestSupplier(f))),
    [showTestData, fornecedores],
  );
  const documentosFornecedorVisiveis = showTestData ? documentos : particaoDocumentos.visible;
  const contratosVisiveis = showTestData ? contratos : particaoContratos.visible;
  const processosVisiveis = showTestData ? processos : particaoProcessos.visible;
  const geradosVisiveis = showTestData ? gerados : particaoGerados.visible;
  const sancoesVisiveis = useMemo(
    () =>
      sancoesFornecedores.filter(
        (sancao) =>
          showTestData ||
          (!idsFornecedoresTeste.has(sancao.supplier_id) &&
            !hasExplicitTestMarker(sancao.reference_number)),
      ),
    [sancoesFornecedores, showTestData, idsFornecedoresTeste],
  );
  const registrosFiscalizacaoVisiveis = useMemo(
    () =>
      registrosFiscalizacao.filter(
        (registro) =>
          showTestData ||
          (!idsContratosTeste.has(registro.contract_id) &&
            !hasExplicitTestMarker(registro.record_number) &&
            !hasExplicitTestMarker(registro.title)),
      ),
    [registrosFiscalizacao, showTestData, idsContratosTeste],
  );
  const registrosTesteOcultos =
    particaoDocumentos.hiddenCount +
    particaoGerados.hiddenCount +
    particaoContratos.hiddenCount +
    particaoProcessos.hiddenCount;
  const itensDossies = useMemo<OfficialDossierItem[]>(() => {
    const hoje = new Date().toISOString().slice(0, 10);
    const items: OfficialDossierItem[] = [];

    for (const p of processosVisiveis) {
      const resp = p.responsible_name?.trim() || p.requesting_unit?.trim() || "";
      items.push({
        id: `proc-${p.id}`,
        type: "processo",
        title: p.title || p.number,
        referenceNumber: p.number,
        category: "Processos",
        date: (p.due_date || hoje).slice(0, 10),
        ...(resp ? { responsibleName: resp } : {}),
        badgeLabel: p.status || p.stage || "Processo",
        badgeVariant: "default",
        summary:
          p.description?.trim() || `Modalidade: ${p.modality || "Lei 14.133"} · Etapa: ${p.stage}`,
      });

      items.push({
        id: `preco-${p.id}`,
        type: "pesquisa_precos",
        title: `Pesquisa & Saneamento de Preços — ${p.title || p.number}`,
        referenceNumber: p.number,
        category: "Processos",
        date: (p.due_date || hoje).slice(0, 10),
        ...(resp ? { responsibleName: resp } : {}),
        badgeLabel: "Art. 23 / IN 65",
        badgeVariant: "secondary",
        summary: `Cesta de preços públicos, análise de dispersão (CV%) e saneamento estatístico IQR do processo ${p.number}.`,
      });
    }

    for (const c of contratosVisiveis) {
      const resp = c.manager_name?.trim() || c.inspector_name?.trim() || "";
      items.push({
        id: `cont-${c.id}`,
        type: "contrato",
        title: c.object || c.number,
        referenceNumber: c.number,
        category: "Contratos",
        date: (c.start_date || c.end_date || hoje).slice(0, 10),
        ...(resp ? { responsibleName: resp } : {}),
        badgeLabel: c.status || c.instrument_type || "Contrato",
        badgeVariant: c.status === "vigente" ? "secondary" : "outline",
        summary: `Vigência: ${c.start_date} a ${c.end_date} · ${c.instrument_type || "Contrato"}`,
      });

      const dataAssinatura = c.start_date || c.created_at.slice(0, 10);
      if (dataAssinatura || c.pncp_control_number) {
        const diagPncp = diagnosticarConformidadeContratoPncp({
          contratoId: c.id,
          contratoNumero: c.number,
          modalidade: c.modality || "contrato",
          instrumentoTipo: c.instrument_type,
          dataAssinatura,
          numeroControlePncp: c.pncp_control_number,
          dataPublicacaoPncp: c.pncp_published_at,
          dataReferenciaISO: hoje,
        });
        const badgeLabelPncp =
          diagPncp.status === "publicado"
            ? "Publicado no PNCP"
            : diagPncp.status === "em_prazo"
              ? "No Prazo Legal"
              : diagPncp.status === "atencao_prazo"
                ? "Atenção ao Prazo"
                : diagPncp.status === "atrasado_critico"
                  ? "Atraso Crítico (Art. 94)"
                  : "Aguardando Assinatura";

        items.push({
          id: `pncp-${c.id}`,
          type: "conformidade_pncp",
          title: `Conformidade PNCP — ${c.number || "Contrato"}`,
          referenceNumber: c.pncp_control_number || c.number,
          category: "Contratos",
          date: (c.pncp_published_at || c.start_date || hoje).slice(0, 10),
          ...(resp ? { responsibleName: resp } : {}),
          badgeLabel: badgeLabelPncp,
          badgeVariant: diagPncp.badgeVariant,
          summary: `Eficácia Art. 94: ${diagPncp.mensagem} · ${c.object ? c.object.slice(0, 100) : "Contrato administrativo"}`,
        });
      }
    }

    const docsPorFornecedor = new Map<string, DocumentoFornecedor[]>();
    for (const d of documentosFornecedorVisiveis) {
      if (!d.supplier_id) continue;
      const listaDocs = docsPorFornecedor.get(d.supplier_id) ?? [];
      listaDocs.push(d);
      docsPorFornecedor.set(d.supplier_id, listaDocs);
    }

    for (const f of fornecedoresVisiveis) {
      const docsForn = docsPorFornecedor.get(f.id) ?? [];
      if (docsForn.length === 0) continue;
      const latestDoc = docsForn.reduce(
        (maxDate, doc) =>
          doc.updated_at.slice(0, 10) > maxDate ? doc.updated_at.slice(0, 10) : maxDate,
        docsForn[0]!.updated_at.slice(0, 10),
      );
      const temVencido = docsForn.some((doc) => doc.expires_at && doc.expires_at < hoje);
      items.push({
        id: `hab-${f.id}`,
        type: "habilitacao_fiscal",
        title: `Habilitação Art. 68 — ${f.legal_name}`,
        referenceNumber: f.cnpj || f.id,
        category: "Fornecedores",
        date: latestDoc || hoje,
        badgeLabel: temVencido ? "Atenção / Vencido" : "Regular",
        badgeVariant: temVencido ? "destructive" : "default",
        summary: `${f.trade_name ? `${f.trade_name} · ` : ""}${docsForn.length} certidão(ões)/documento(s) no repositório da Secretaria.`,
      });
    }

    const fornecedorMap = new Map(fornecedoresVisiveis.map((f) => [f.id, f]));
    for (const s of sancoesVisiveis) {
      const fornecedor = fornecedorMap.get(s.supplier_id);
      const statusExibido = getSanctionDisplayStatus(s, hoje);
      items.push({
        id: `sancao-${s.id}`,
        type: "sancao_administrativa",
        title: `Despacho de Sanção — ${fornecedor?.legal_name || "Fornecedor"}`,
        referenceNumber: s.reference_number || `SAN-${s.id.slice(0, 8).toUpperCase()}`,
        category: "Fornecedores",
        date: s.start_date || s.created_at.slice(0, 10),
        ...(fornecedor?.legal_name ? { responsibleName: fornecedor.legal_name } : {}),
        badgeLabel: statusExibido === "vigente" ? "Sanção Vigente" : "Encerrada / Revogada",
        badgeVariant: statusExibido === "vigente" ? "destructive" : "outline",
        summary: `${s.measure}${s.legal_basis ? ` (${s.legal_basis})` : ""}`,
      });
    }

    const contratoMap = new Map(contratosVisiveis.map((c) => [c.id, c]));
    for (const r of registrosFiscalizacaoVisiveis) {
      const contratoVinculado = contratoMap.get(r.contract_id);
      const numContrato = contratoVinculado?.number ? `CT ${contratoVinculado.number}` : "Contrato";
      const tipoFiscalizacao = (
        r.record_type in ROTULOS_TIPO_FISCALIZACAO ? r.record_type : "vistoria"
      ) as TipoRegistroFiscalizacao;
      const rotuloTipo =
        r.record_type === "notificacao"
          ? "Notificação Formal"
          : r.record_type === "penalidade"
            ? "Apuração de Sanção"
            : r.record_type === "ocorrencia"
              ? "Ocorrência Contratual"
              : r.record_type === "medicao"
                ? "Medição de Fiscalização"
                : r.record_type === "atesto"
                  ? "Atesto de Execução"
                  : ROTULOS_TIPO_FISCALIZACAO[tipoFiscalizacao];

      const isResolvido = r.status === "regularizada" || r.status === "encerrada";
      const badgeLabel = isResolvido
        ? ROTULOS_STATUS_FISCALIZACAO[r.status as StatusFiscalizacao]
        : r.status === "encaminhada_sancao"
          ? "Encaminhada p/ Sanção"
          : r.severity === "critica"
            ? "Ocorrência Crítica"
            : r.severity === "atencao"
              ? "Atenção"
              : "Em Acompanhamento";

      const badgeVariant: OfficialDossierItem["badgeVariant"] =
        r.severity === "critica" || r.status === "encaminhada_sancao"
          ? "destructive"
          : isResolvido
            ? "secondary"
            : "outline";

      items.push({
        id: `fisc-${r.id}`,
        type: "fiscalizacao_contrato",
        title: `${rotuloTipo} — ${r.record_number}`,
        referenceNumber: r.record_number,
        category: "Contratos",
        date: (r.occurred_at || r.created_at).slice(0, 10),
        ...(r.inspector_name ? { responsibleName: r.inspector_name } : {}),
        badgeLabel,
        badgeVariant,
        summary: `${numContrato} · ${r.title ? `${r.title} — ` : ""}${r.description.slice(0, 100)}`,
      });
    }

    const mun = municipioSecretaria.trim() || "Município não informado";
    const uf = ufSecretaria.trim().toUpperCase();
    const ibge = codigoIbgeSecretaria.replace(/\D/g, "");
    items.push({
      id: "saude-fms-referencia",
      type: "parecer_saude",
      title: `Minuta de Parecer de Saúde / FMS (${mun}/${uf})`,
      referenceNumber: `SIOPS-${ibge}`,
      category: "Saúde & FMS",
      date: hoje,
      ...(selecionado?.nome ? { responsibleName: selecionado.nome } : {}),
      badgeLabel: "Rascunho",
      badgeVariant: "secondary",
      summary: "Parâmetros ilustrativos; exige conferência de fontes e homologação.",
    });

    items.push({
      id: "relatorio-executivo-geral",
      type: "relatorio_executivo",
      title: `Relatório Executivo Consolidado — ${selecionado?.nome ?? "Secretaria"}`,
      referenceNumber: `EXEC-${new Date().getFullYear()}`,
      category: "Executivo",
      date: hoje,
      ...(selecionado?.nome ? { responsibleName: selecionado.nome } : {}),
      badgeLabel: "Relatórios & BI",
      badgeVariant: "outline",
      summary: "Abra o módulo de relatórios para consultar e exportar os indicadores reais.",
    });

    return items;
  }, [
    processosVisiveis,
    contratosVisiveis,
    fornecedoresVisiveis,
    documentosFornecedorVisiveis,
    sancoesVisiveis,
    registrosFiscalizacaoVisiveis,
    municipioSecretaria,
    ufSecretaria,
    codigoIbgeSecretaria,
    selecionado?.nome,
  ]);
  const [dossieSelecionado, setDossieSelecionado] = useState<OfficialDossierItem | null>(null);
  const [gerandoPdfDossieId, setGerandoPdfDossieId] = useState<string | null>(null);

  async function renderizarEBaixarPdfDossie(params: {
    texto: string;
    titulo: string;
    arquivo: string;
    orientacao: "portrait" | "landscape";
  }) {
    const [{ carregarTimbradoSecretaria }, { buildDocxFromText, docxToModel, renderPdf }] =
      await Promise.all([import("@/lib/document-branding"), import("@/lib/docx-engine")]);

    const branding = await carregarTimbradoSecretaria(
      selecionado?.id ?? "",
      selecionado?.nome ?? "Secretaria Municipal de Saúde",
    );
    const docxBytes = await buildDocxFromText(params.texto, params.titulo, params.orientacao);
    const model = await docxToModel(docxBytes);
    const pdfBytes = await renderPdf(model, {
      branding,
      title: params.titulo,
      useTemplatePageSize: true,
    });

    const blob = new Blob([pdfBytes.slice().buffer as ArrayBuffer], {
      type: "application/pdf",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = params.arquivo;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleBaixarPdfDossie(item: OfficialDossierItem) {
    if (gerandoPdfDossieId) return;
    setGerandoPdfDossieId(item.id);
    try {
      const secretariaNome = selecionado?.nome ?? "Secretaria Municipal de Saúde";

      if (item.type === "parecer_saude") {
        const { buildParecerTecnicoSaudeDocumentText, obterDadosInteligenciaSaude } =
          await import("@/lib/public-health-intelligence");
        const mun = municipioSecretaria.trim() || "Município não informado";
        const uf = ufSecretaria.trim().toUpperCase();
        const ibge = codigoIbgeSecretaria.replace(/\D/g, "");
        const dadosSaude = obterDadosInteligenciaSaude({
          codIbge: ibge,
          municipio: mun,
          uf,
          exercicio: new Date().getFullYear(),
        });
        const texto = buildParecerTecnicoSaudeDocumentText(dadosSaude, { secretariaNome });
        await renderizarEBaixarPdfDossie({
          texto,
          titulo: `Minuta de Parecer Técnico de Saúde — ${dadosSaude.municipio}/${dadosSaude.uf}`,
          arquivo: `Minuta_Parecer_Tecnico_Saude_FMS_${dadosSaude.municipio}_${dadosSaude.exercicio}.pdf`,
          orientacao: "landscape",
        });
        toast.success("Minuta de parecer gerada para revisão, sem atestado de conformidade.");
        return;
      }

      if (item.type === "relatorio_executivo") {
        toast.info("Gere o relatório timbrado em Relatórios & BI, com os indicadores consultados.");
        setDossieSelecionado(null);
        await navigateShortcut({ to: "/relatorios" });
        return;
      }

      if (item.type === "habilitacao_fiscal") {
        const supId = item.id.replace(/^hab-/, "");
        const fornecedor = fornecedores.find((f) => f.id === supId);
        const docsForn = documentos.filter((d) => d.supplier_id === supId);
        const linhasDocs =
          docsForn.length > 0
            ? docsForn
                .map(
                  (d, idx) =>
                    `${idx + 1}. ${d.title} | Tipo: ${d.document_type} | Validade: ${d.expires_at || "Sem validade informada"} | Situação: ${d.status}`,
                )
                .join("\n")
            : "Nenhum documento anexado até o momento.";

        const texto = [
          "# ESPELHO DE HABILITAÇÃO FISCAL E DOCUMENTAL (ART. 68 — LEI 14.133/2021)",
          `ÓRGÃO: ${secretariaNome.toUpperCase()}`,
          `FORNECEDOR: ${fornecedor?.legal_name ?? item.title}`,
          `CNPJ: ${fornecedor?.cnpj || "Não informado"}`,
          "",
          "## DOCUMENTOS E CERTIDÕES REGISTRADAS",
          linhasDocs,
          "",
          "Nota: Para consulta automática em tempo real (CND Federal, CNDT, FGTS, Simples/MEI) e geração da capa com hash SHA-256 dos anexos, utilize a aba Regularidade na tela Fornecedores.",
        ].join("\n");

        await renderizarEBaixarPdfDossie({
          texto,
          titulo: `Habilitação Fiscal Art. 68 — ${fornecedor?.cnpj || fornecedor?.legal_name || item.title}`,
          arquivo: `Habilitacao_Fiscal_${(fornecedor?.cnpj || "").replace(/[^a-zA-Z0-9]/g, "") || fornecedor?.id || "fornecedor"}.pdf`,
          orientacao: "portrait",
        });
        toast.success("Espelho de Habilitação Art. 68 baixado em PDF timbrado!");
        return;
      }

      if (item.type === "termo_recebimento") {
        toast.info("Emita o termo a partir do recebimento registrado no contrato.");
        setDossieSelecionado(null);
        await navigateShortcut({ to: "/contratos" });
        return;
      }

      if (item.type === "sancao_administrativa") {
        const sancaoId = item.id.replace(/^sancao-/, "");
        const sancao = sancoesFornecedores.find((s) => s.id === sancaoId);
        const fornecedor = sancao
          ? fornecedores.find((f) => f.id === sancao.supplier_id)
          : undefined;
        const { baixarPdfDespachoSancao } =
          await import("@/lib/administrative-sanction-pdf-helper");
        await baixarPdfDespachoSancao(
          {
            fornecedorNome: fornecedor?.legal_name ?? item.responsibleName ?? item.title,
            fornecedorCnpj: fornecedor?.cnpj || "Não informado",
            atoNumero: sancao?.reference_number ?? item.referenceNumber,
            tipoSancao: sancao?.measure ?? item.summary,
            fundamentoLegal: sancao?.legal_basis || "Art. 156 da Lei Federal nº 14.133/2021",
            motivoDescricao: sancao?.reason ?? item.summary,
            dataInicio: sancao?.start_date ?? item.date,
            dataFim: sancao?.end_date,
            status: item.badgeLabel,
          },
          {
            tenantId: selecionado?.id,
            tenantName: secretariaNome,
          },
        );
        toast.success("Despacho de Sanção baixado em PDF timbrado!");
        return;
      }

      if (item.type === "fiscalizacao_contrato") {
        const registroId = item.id.replace(/^fisc-/, "");
        const registro = registrosFiscalizacao.find((r) => r.id === registroId);
        const contrato = registro
          ? contratos.find((c) => c.id === registro.contract_id)
          : undefined;
        const fornecedor = contrato?.supplier_id
          ? fornecedores.find((f) => f.id === contrato.supplier_id)
          : undefined;

        const tipoRegistro = (
          registro && registro.record_type in ROTULOS_TIPO_FISCALIZACAO
            ? registro.record_type
            : "vistoria"
        ) as TipoRegistroFiscalizacao;
        const statusRegistro = (
          registro && registro.status in ROTULOS_STATUS_FISCALIZACAO
            ? registro.status
            : "registrada"
        ) as StatusFiscalizacao;
        const severidadeRegistro: SeveridadeFiscalizacao =
          registro?.severity === "critica" ||
          registro?.severity === "atencao" ||
          registro?.severity === "informativa"
            ? registro.severity
            : "informativa";

        const { baixarPdfTermoFiscalizacao } =
          await import("@/lib/contract-inspections-pdf-helper");
        await baixarPdfTermoFiscalizacao(
          {
            registroNumero: registro?.record_number ?? item.referenceNumber,
            tipo: tipoRegistro,
            status: statusRegistro,
            severidade: severidadeRegistro,
            titulo: registro?.title ?? item.title,
            descricao: registro?.description ?? item.summary,
            dataOcorrencia: registro?.occurred_at ?? item.date,
            prazoDefesa: registro?.defense_deadline ?? null,
            fundamentoLegal: registro?.legal_basis || FUNDAMENTOS_LEGAIS_PADRAO[tipoRegistro],
            fiscalNome:
              registro?.inspector_name ||
              contrato?.inspector_name ||
              contrato?.manager_name ||
              item.responsibleName ||
              "Fiscal de Contrato",
            contratoNumero: contrato?.number ?? item.referenceNumber,
            contratoObjeto: contrato?.object ?? item.summary,
            fornecedorNome: fornecedor?.legal_name ?? "Contratado",
            fornecedorCnpj: fornecedor?.cnpj ?? null,
            manifestacaoFornecedor: registro?.supplier_response ?? null,
            observacaoResolucao: registro?.resolution_notes ?? null,
          },
          {
            tenantId: selecionado?.id,
            tenantName: secretariaNome,
          },
        );
        toast.success("Termo de fiscalização baixado em PDF timbrado!");
        return;
      }

      if (item.type === "pesquisa_precos") {
        const procId = item.id.replace(/^preco-/, "");
        const proc = processos.find((p) => p.id === procId);
        const [{ sanearCestaPrecos }, { baixarPdfCertidaoSaneamentoPrecos }] = await Promise.all([
          import("@/lib/price-statistical-cleansing-helper"),
          import("@/lib/price-statistical-cleansing-pdf-helper"),
        ]);
        await baixarPdfCertidaoSaneamentoPrecos(
          {
            processoNumero: proc?.number ?? item.referenceNumber,
            processoTitulo: proc?.title ?? item.title,
            itemNumero: 1,
            itemDescricao: `Consolidado da Pesquisa de Preços (${proc?.number ?? item.referenceNumber})`,
            itemQuantidade: 1,
            itemUnidade: "cesta",
            resultado: sanearCestaPrecos([]),
            responsavelNome: item.responsibleName ?? "Equipe de Planejamento / Compras",
            dataEmissao: item.date,
          },
          {
            tenantId: selecionado?.id,
            tenantName: secretariaNome,
          },
        );
        toast.success("Certidão Técnica de Pesquisa & Preços (Art. 23) baixada!");
        return;
      }

      if (item.type === "conformidade_pncp") {
        const contratoId = item.id.replace(/^pncp-/, "");
        const contrato = contratos.find((c) => c.id === contratoId);
        const hoje = new Date().toISOString().slice(0, 10);
        const diagPncp = diagnosticarConformidadeContratoPncp({
          contratoId: contrato?.id ?? contratoId,
          contratoNumero: contrato?.number ?? item.referenceNumber,
          modalidade: contrato?.modality ?? "contrato",
          instrumentoTipo: contrato?.instrument_type,
          dataAssinatura: contrato?.start_date || contrato?.created_at?.slice(0, 10) || item.date,
          numeroControlePncp: contrato?.pncp_control_number,
          dataPublicacaoPncp: contrato?.pncp_published_at,
          dataReferenciaISO: hoje,
        });
        const { baixarPdfCertidaoConformidadePncp } =
          await import("@/lib/pncp-compliance-pdf-helper");
        await baixarPdfCertidaoConformidadePncp(
          {
            tipo: "contrato",
            numero: contrato?.number ?? item.referenceNumber,
            objeto: contrato?.object ?? item.title,
            modalidade: contrato?.modality,
            instrumentoTipo: contrato?.instrument_type,
            dataAssinatura: contrato?.start_date || contrato?.created_at?.slice(0, 10) || item.date,
            pncpControlNumber: contrato?.pncp_control_number,
            pncpPublishedAt: contrato?.pncp_published_at,
            pncpUrl: contrato?.pncp_url,
            diagnostico: diagPncp,
            responsavelNome: item.responsibleName ?? contrato?.manager_name ?? undefined,
          },
          {
            tenantId: selecionado?.id,
            tenantName: secretariaNome,
          },
        );
        toast.success("Certidão de Conformidade PNCP baixada em PDF timbrado!");
        return;
      }

      if (item.type === "processo" || item.type === "contrato") {
        const texto = [
          `# ${item.type === "processo" ? "ESPELHO OFICIAL DO PROCESSO DE CONTRATAÇÃO" : "ESPELHO OFICIAL DO INSTRUMENTO CONTRATUAL"}`,
          `ÓRGÃO: ${secretariaNome.toUpperCase()}`,
          `REFERÊNCIA: ${item.referenceNumber}`,
          `TÍTULO / OBJETO: ${item.title}`,
          `SITUAÇÃO / BADGE: ${item.badgeLabel}`,
          `DATA DE REFERÊNCIA: ${item.date}`,
          `RESPONSÁVEL / GESTÃO: ${item.responsibleName ?? "Secretaria Municipal"}`,
          "",
          "## RESUMO EXECUTIVO",
          item.summary,
          "",
          `Nota: Os autos completos (${item.type === "processo" ? "pesquisa de preços, propostas e histórico TCE em /processos" : "itens contratados, consumo e aditivos em /contratos"}) podem ser emitidos na íntegra diretamente no módulo correspondente.`,
        ].join("\n");

        await renderizarEBaixarPdfDossie({
          texto,
          titulo: `${item.referenceNumber} — ${item.title}`,
          arquivo: `${item.type}_${item.referenceNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`,
          orientacao: "portrait",
        });
        toast.success("Espelho oficial em PDF timbrado baixado!", {
          description:
            item.type === "processo"
              ? "Para o Dossiê TCE completo dos autos, acesse Processos."
              : "Para itens, saldos e aditivos completos, acesse Contratos.",
        });
        return;
      }

      toast.info("Emissão da Ordem de Fornecimento (OF) disponível na tela Contratos.", {
        description: `Abra o contrato vinculado a ${item.referenceNumber} para selecionar os itens e quantidades.`,
      });
    } catch (err) {
      console.error("Erro ao gerar PDF do dossiê:", err);
      toast.error("Não foi possível gerar o PDF oficial desta peça.");
    } finally {
      setGerandoPdfDossieId(null);
    }
  }
  const [loading, setLoading] = useState(true);
  const [tenantCarregadoId, setTenantCarregadoId] = useState<string | null>(null);
  const requisicaoRef = useRef(0);
  const [erro, setErro] = useState<string | null>(null);
  const [vinculoAditivoIndisponivel, setVinculoAditivoIndisponivel] = useState(false);
  const [aba, setAba] = useState("vencimentos");
  const moduloModelosAtivo = selecionado?.enabled_modules["modelos"] === true;

  useEffect(() => {
    if (!moduloModelosAtivo && (aba === "modelos" || aba === "biblioteca")) {
      setAba("vencimentos");
    }
  }, [moduloModelosAtivo, aba]);

  const [dialogDocumento, setDialogDocumento] = useState(false);
  const [salvandoDocumento, setSalvandoDocumento] = useState(false);
  const [documentoEditando, setDocumentoEditando] = useState<DocumentoFornecedor | null>(null);
  const [supplierFilter, setSupplierFilter] = useState("");
  const [fornecedorId, setFornecedorId] = useState("");
  const [tituloDocumento, setTituloDocumento] = useState("");
  const [tipoDocumento, setTipoDocumento] = useState<string>("outros");
  const [emissao, setEmissao] = useState("");
  const [vencimento, setVencimento] = useState("");
  const [linkDocumento, setLinkDocumento] = useState("");
  const [observacaoDocumento, setObservacaoDocumento] = useState("");
  const [arquivoDocumento, setArquivoDocumento] = useState<File | null>(null);

  const [dialogModelo, setDialogModelo] = useState(false);
  const [modeloEditando, setModeloEditando] = useState<Modelo | null>(null);
  const [tituloModelo, setTituloModelo] = useState("");
  const [descricaoModelo, setDescricaoModelo] = useState("");
  const [conteudoModelo, setConteudoModelo] = useState("");
  const [arquivoOriginalModelo, setArquivoOriginalModelo] = useState<File | null>(null);
  const [avisosModeloDocx, setAvisosModeloDocx] = useState<{ code: string; message: string }[]>([]);
  const conteudoModeloRef = useRef<HTMLTextAreaElement | null>(null);
  const [tipoModelo, setTipoModelo] = useState("custom");
  const [baseLegalModelo, setBaseLegalModelo] = useState("");
  const [fonteModelo, setFonteModelo] = useState("");
  const [resumoModelo, setResumoModelo] = useState("");
  const [escoposModelo, setEscoposModelo] = useState<TemplateAvailabilityScope[]>([
    "processos",
    "contratos",
    "fornecedores",
    "avulso",
  ]);
  const [etapasModelo, setEtapasModelo] = useState<string[]>([]);
  const [modeloAtivo, setModeloAtivo] = useState(true);
  const [abaEditorModelo, setAbaEditorModelo] = useState<"edicao" | "previa">("edicao");
  const [salvandoModelo, setSalvandoModelo] = useState(false);
  const [carregandoOriginalModelo, setCarregandoOriginalModelo] = useState(false);
  const [donoModelo, setDonoModelo] = useState("");
  const [versoesAprovadasModelo, setVersoesAprovadasModelo] = useState<
    Record<string, VersaoModelo>
  >({});
  const [processandoGovernancaId, setProcessandoGovernancaId] = useState<string | null>(null);
  // Nomes de membros só para quem gerencia modelos (dono/aprovador).
  const membrosSecretaria = useAssignees(
    capacidades.can_manage_templates ? selecionado?.id : undefined,
  );
  const nomeMembro = useCallback(
    (userId: string | null | undefined): string | null => {
      if (!userId) return null;
      return (
        membrosSecretaria?.find((membro) => membro.user_id === userId)?.profiles?.full_name ?? null
      );
    },
    [membrosSecretaria],
  );
  // Conteúdo que gera a minuta: snapshot da versão aprovada quando a cabeça
  // é rascunho mais novo; null quando não há aprovada utilizável.
  const modeloEfetivo = useCallback(
    (modelo: Modelo): Modelo | null =>
      modeloEfetivoParaGeracao(modelo, versoesAprovadasModelo[modelo.id] ?? null),
    [versoesAprovadasModelo],
  );
  const [dialogHistoricoModelo, setDialogHistoricoModelo] = useState(false);
  const [modeloHistorico, setModeloHistorico] = useState<Modelo | null>(null);
  const [versoesModelo, setVersoesModelo] = useState<VersaoModelo[]>([]);
  const [carregandoVersoes, setCarregandoVersoes] = useState(false);

  const [buscaVencimento, setBuscaVencimento] = useState("");
  const [situacaoVencimentoFiltro, setSituacaoVencimentoFiltro] = useState<
    "todos" | "vencidos" | "30dias" | "em_dia" | "sem_vencimento"
  >("todos");
  const [tipoVencimentoFiltro, setTipoVencimentoFiltro] = useState("todos");

  const [buscaModelo, setBuscaModelo] = useState("");
  const [categoriaModeloFiltro, setCategoriaModeloFiltro] = useState("todas");
  const [escopoModeloFiltro, setEscopoModeloFiltro] = useState<TemplateAvailabilityScope | "todos">(
    "todos",
  );
  const [statusModeloFiltro, setStatusModeloFiltro] = useState<"active" | "inactive" | "all">(
    "active",
  );
  const [fluxoModeloFiltro, setFluxoModeloFiltro] = useState<"todos" | EtapaFluxoContratacaoId>(
    "todos",
  );

  const [modeloPrevia, setModeloPrevia] = useState<Modelo | null>(null);
  const [previaModo, setPreviaModo] = useState<"exemplo" | "real">("exemplo");
  const [previaProcessoId, setPreviaProcessoId] = useState("");
  const [previaContratoId, setPreviaContratoId] = useState("");
  const [previaFornecedorId, setPreviaFornecedorId] = useState("");

  const [modeloExcluindo, setModeloExcluindo] = useState<Modelo | null>(null);
  const [processandoExclusaoModelo, setProcessandoExclusaoModelo] = useState(false);
  const [processandoToggleModeloId, setProcessandoToggleModeloId] = useState<string | null>(null);

  const [buscaGerado, setBuscaGerado] = useState("");
  const [statusGeradoFiltro, setStatusGeradoFiltro] = useState("todos");
  const [contractFilter, setContractFilter] = useState("");
  const [mostrarTodosModelosGerador, setMostrarTodosModelosGerador] = useState(false);

  const [dialogGerar, setDialogGerar] = useState(false);
  const [guiadoGeracao, setGuiadoGeracao] = useState(false);
  const [passoGeracao, setPassoGeracao] = useState<1 | 2 | 3>(1);
  const [finalidadeGeracao, setFinalidadeGeracao] =
    useState<FinalidadeDocumento>("oficio-notificacao");
  const [erroGeracao, setErroGeracao] = useState<string | null>(null);
  const atalhoNovoDocumentoConsumidoRef = useRef(false);
  // No guiado, gerar exige clique explícito em "Gerar documento" (passo 3).
  // Qualquer outro envio do formulário (Enter, ativação residual do clique
  // em "Continuar") nunca gera.
  const intencaoGerarGuiadoRef = useRef(false);
  const [modeloSelecionado, setModeloSelecionado] = useState("");
  const [processoGeracao, setProcessoGeracao] = useState("");
  const [contratoGeracao, setContratoGeracao] = useState("");
  const [aditivoGeracao, setAditivoGeracao] = useState("");
  const [camposComplementares, setCamposComplementares] = useState<Record<string, string>>({});
  const [instalandoModelo, setInstalandoModelo] = useState<string | null>(null);
  const [fornecedorGeracao, setFornecedorGeracao] = useState("nenhum");
  const [tituloGerado, setTituloGerado] = useState("");
  const [conteudoGerado, setConteudoGerado] = useState("");
  const [salvandoGerado, setSalvandoGerado] = useState(false);
  const [documentoImpressao, setDocumentoImpressao] = useState<DocumentoGerado | null>(null);
  const [documentoVisualizando, setDocumentoVisualizando] = useState<DocumentoGerado | null>(null);
  const [baixandoRascunhoId, setBaixandoRascunhoId] = useState<string | null>(null);
  const [documentoGeradoEditando, setDocumentoGeradoEditando] = useState<DocumentoGerado | null>(
    null,
  );
  const [tituloEdicaoGerado, setTituloEdicaoGerado] = useState("");
  const [conteudoEdicaoGerado, setConteudoEdicaoGerado] = useState("");
  const [salvandoEdicaoGerado, setSalvandoEdicaoGerado] = useState(false);
  const [optIntegrations, setOptIntegrations] = useState<OptionalIntegrationsStatus>(
    DEFAULT_OPTIONAL_INTEGRATIONS,
  );

  useEffect(() => {
    if (!db || !selecionado?.id) {
      setOptIntegrations(DEFAULT_OPTIONAL_INTEGRATIONS);
      return;
    }
    let cancelled = false;
    db.rpc("get_tenant_optional_integrations", { p_tenant_id: selecionado.id })
      .then(({ data }) => {
        if (cancelled) return;
        const first = Array.isArray(data) ? data[0] : data;
        if (first && typeof first === "object") {
          setOptIntegrations(first as OptionalIntegrationsStatus);
        } else {
          setOptIntegrations(DEFAULT_OPTIONAL_INTEGRATIONS);
        }
      })
      .then(undefined, () => {
        if (!cancelled) setOptIntegrations(DEFAULT_OPTIONAL_INTEGRATIONS);
      });
    return () => {
      cancelled = true;
    };
  }, [selecionado?.id]);

  useEffect(() => {
    const tenantId = selecionado?.id ?? null;
    if (tenantAnteriorRef.current === tenantId) return;
    tenantAnteriorRef.current = tenantId;
    setContractFilter("");
    setDialogDocumento(false);
    setDocumentoEditando(null);
    setArquivoDocumento(null);
    setDialogModelo(false);
    setModeloEditando(null);
    setArquivoOriginalModelo(null);
    setAvisosModeloDocx([]);
    setCarregandoOriginalModelo(false);
    setDialogHistoricoModelo(false);
    setModeloHistorico(null);
    setVersoesModelo([]);
    setCarregandoVersoes(false);
    setDialogGerar(false);
    setDocumentoGeradoEditando(null);
    setDocumentoImpressao(null);
    setDocumentoVisualizando(null);
    setModeloPrevia(null);
    setModeloExcluindo(null);
    setSalvandoDocumento(false);
    setSalvandoModelo(false);
    setSalvandoGerado(false);
    setSalvandoEdicaoGerado(false);
    setInstalandoModelo(null);
    setBaixandoRascunhoId(null);
  }, [selecionado?.id]);

  const carregar = useCallback(async () => {
    const tenantId = selecionado?.id;
    if (tenantId !== tenantIdRef.current) return;
    const requisicaoAtual = ++requisicaoRef.current;
    setTenantCarregadoId(null);
    setCapacidades({
      can_view: false,
      can_create: false,
      can_update: false,
      can_sign: false,
      can_manage_templates: false,
    });
    setFornecedores([]);
    setDocumentos([]);
    setModelos([]);
    setCatalogo([]);
    setProcessos([]);
    setContratos([]);
    setAditivos([]);
    setSancoesFornecedores([]);
    setRegistrosFiscalizacao([]);
    setGerados([]);
    setPodeEnviarAprovacao(false);
    setPodeAprovarDocumento(false);
    setMunicipioSecretaria("");
    setUfSecretaria("");
    setCnpjSecretaria("");
    setCodigoIbgeSecretaria("");
    if (!tenantId) {
      setCapacidades({
        can_view: false,
        can_create: false,
        can_update: false,
        can_sign: false,
        can_manage_templates: false,
      });
      setFornecedores([]);
      setDocumentos([]);
      setModelos([]);
      setCatalogo([]);
      setProcessos([]);
      setContratos([]);
      setAditivos([]);
      setSancoesFornecedores([]);
      setGerados([]);
      setPodeEnviarAprovacao(false);
      setPodeAprovarDocumento(false);
      setMunicipioSecretaria("");
      setUfSecretaria("");
      setCnpjSecretaria("");
      setCodigoIbgeSecretaria("");
      setLoading(false);
      return;
    }
    setLoading(true);
    setErro(null);
    setVinculoAditivoIndisponivel(false);
    try {
      const [
        cap,
        suppliers,
        supplierDocs,
        templates,
        generated,
        tenantData,
        catalogTemplates,
        processRecords,
        contractRecords,
        amendmentRecords,
        workflowCapabilities,
        sanctionRecords,
        inspectionRecords,
      ] = await Promise.all([
        db.rpc("get_document_capabilities", { p_tenant_id: selecionado.id }),
        loadOptions(tenantId),
        carregarTodasAsPaginas<DocumentoFornecedor>((inicio, fim) =>
          db
            .from("supplier_documents")
            .select("*")
            .eq("tenant_id", selecionado.id)
            .eq("status", "active")
            .order("expires_at", { ascending: true, nullsFirst: false })
            .order("id")
            .range(inicio, fim),
        ),
        carregarTodasAsPaginas<Modelo>((inicio, fim) =>
          db
            .from("document_templates")
            .select("*")
            .eq("tenant_id", selecionado.id)
            .order("title")
            .order("id")
            .range(inicio, fim),
        ),
        carregarTodasAsPaginas<ResumoGerado>((inicio, fim) =>
          db
            .from("generated_documents")
            .select(
              "id,template_id,updated_at,amendment_id,status,title,supplier_id,contract_id,process_id",
            )
            .eq("tenant_id", selecionado.id)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(inicio, fim),
        ).catch(async (error) => {
          if (!isMissingSchemaError(error, ["amendment_id"])) throw error;
          setVinculoAditivoIndisponivel(true);
          const rows = await carregarTodasAsPaginas<Omit<ResumoGerado, "amendment_id">>(
            (inicio, fim) =>
              db
                .from("generated_documents")
                .select("id,template_id,updated_at,status,title,supplier_id,contract_id,process_id")
                .eq("tenant_id", selecionado.id)
                .order("created_at", { ascending: false })
                .order("id", { ascending: false })
                .range(inicio, fim),
          );
          return rows.map((row) => ({ ...row, amendment_id: null }));
        }),
        db
          .from("tenants")
          .select("municipality,state,cnpj,ibge_code")
          .eq("id", selecionado.id)
          .maybeSingle(),
        carregarTodasAsPaginas<ModeloCatalogo>((inicio, fim) =>
          db
            .from("document_template_catalog")
            .select("*")
            .eq("is_active", true)
            .order("template_type")
            .order("id")
            .range(inicio, fim),
        ),
        selecionado.enabled_modules["processos"] === true
          ? carregarTodasAsPaginas<ProcessoContratacao>((inicio, fim) =>
              db
                .from("procurement_processes")
                .select(
                  "id,number,title,description,modality,stage,status,priority,requesting_unit,responsible_name,estimated_value,due_date",
                )
                .eq("tenant_id", selecionado.id)
                .neq("status", "arquivado")
                .order("created_at", { ascending: false })
                .order("id", { ascending: false })
                .range(inicio, fim),
            )
          : Promise.resolve([] as ProcessoContratacao[]),
        selecionado.enabled_modules["contratos"] === true
          ? carregarTodasAsPaginas<ContratoGeracao>((inicio, fim) =>
              db
                .from("contracts")
                .select(
                  "id,number,object,process_id,supplier_id,status,instrument_type,modality,total_value,start_date,end_date,manager_name,inspector_name,ordinance,created_at,pncp_control_number,pncp_published_at,pncp_url",
                )
                .eq("tenant_id", selecionado.id)
                .order("number")
                .order("id")
                .range(inicio, fim),
            )
          : Promise.resolve([] as ContratoGeracao[]),
        selecionado.enabled_modules["contratos"] === true
          ? loadContractAmendments({ tenantId: selecionado.id }).then((resultado) => resultado.data)
          : Promise.resolve([] as AditivoGeracao[]),
        db.rpc("get_document_workflow_capabilities", {
          p_tenant_id: selecionado.id,
        }),
        carregarTodasAsPaginas<Tables<"supplier_sanctions">>((inicio, fim) =>
          db
            .from("supplier_sanctions")
            .select("*")
            .eq("tenant_id", selecionado.id)
            .order("start_date", { ascending: false })
            .order("id", { ascending: false })
            .range(inicio, fim),
        ).catch(() => [] as Tables<"supplier_sanctions">[]),
        selecionado.enabled_modules["contratos"] === true
          ? carregarTodasAsPaginas<Tables<"contract_inspection_records">>((inicio, fim) =>
              db
                .from("contract_inspection_records")
                .select("*")
                .eq("tenant_id", selecionado.id)
                .order("occurred_at", { ascending: false })
                .order("id", { ascending: false })
                .range(inicio, fim),
            ).catch(() => [] as Tables<"contract_inspection_records">[])
          : Promise.resolve([] as Tables<"contract_inspection_records">[]),
      ]);
      if (requisicaoAtual !== requisicaoRef.current || tenantIdRef.current !== tenantId) return;
      for (const result of [cap, tenantData, workflowCapabilities])
        if (result.error) throw result.error;
      const documentCapabilities = cap.data?.[0] ?? {
        can_view: false,
        can_create: false,
        can_update: false,
        can_sign: false,
        can_manage_templates: false,
      };
      setCapacidades({
        ...documentCapabilities,
        can_manage_templates:
          documentCapabilities.can_manage_templates &&
          selecionado.enabled_modules["modelos"] === true,
      });
      setFornecedores(suppliers);
      setDocumentos(supplierDocs);
      setModelos(templates);
      // Snapshot da versão aprovada quando a cabeça é rascunho mais novo:
      // é esse conteúdo que gera a minuta oficial (Fase 6).
      const comAprovadaAnterior = templates.filter(
        (modelo) => modelo.approved_version != null && modelo.approved_version !== modelo.version,
      );
      if (comAprovadaAnterior.length > 0) {
        try {
          const { data: versoes, error: versoesError } = await db
            .from("document_template_versions")
            .select("*")
            .eq("tenant_id", tenantId)
            .in(
              "template_id",
              comAprovadaAnterior.map((modelo) => modelo.id),
            );
          if (requisicaoAtual !== requisicaoRef.current || tenantIdRef.current !== tenantId) return;
          if (versoesError) throw versoesError;
          const mapa: Record<string, VersaoModelo> = {};
          for (const modelo of comAprovadaAnterior) {
            const versao = (versoes ?? []).find(
              (item) => item.template_id === modelo.id && item.version === modelo.approved_version,
            );
            if (versao) mapa[modelo.id] = versao;
          }
          setVersoesAprovadasModelo(mapa);
        } catch {
          // Sem o snapshot, esses modelos não geram a partir do rascunho.
          setVersoesAprovadasModelo({});
        }
      } else {
        setVersoesAprovadasModelo({});
      }
      setCatalogo(catalogTemplates);
      setProcessos(processRecords);
      setContratos(contractRecords);
      setAditivos(amendmentRecords);
      setSancoesFornecedores(sanctionRecords);
      setRegistrosFiscalizacao(inspectionRecords);
      setGerados(generated);
      setPodeEnviarAprovacao(Boolean(workflowCapabilities.data?.[0]?.can_submit));
      setPodeAprovarDocumento(Boolean(workflowCapabilities.data?.[0]?.can_approve));
      setMunicipioSecretaria(tenantData.data?.municipality ?? "");
      setUfSecretaria(tenantData.data?.state ?? "");
      setCnpjSecretaria(tenantData.data?.cnpj ?? "");
      setCodigoIbgeSecretaria(tenantData.data?.ibge_code ?? "");
      setTenantCarregadoId(tenantId);
    } catch (e) {
      if (requisicaoAtual !== requisicaoRef.current || tenantIdRef.current !== tenantId) return;
      setErro(e instanceof Error ? e.message : String(e));
      setDocumentos([]);
      setModelos([]);
      setCatalogo([]);
      setProcessos([]);
      setContratos([]);
      setAditivos([]);
      setSancoesFornecedores([]);
      setGerados([]);
      setPodeEnviarAprovacao(false);
      setPodeAprovarDocumento(false);
      setMunicipioSecretaria("");
      setUfSecretaria("");
      setCnpjSecretaria("");
      setCodigoIbgeSecretaria("");
      setTenantCarregadoId(tenantId);
    } finally {
      if (requisicaoAtual === requisicaoRef.current && tenantIdRef.current === tenantId)
        setLoading(false);
    }
  }, [selecionado?.id, selecionado?.enabled_modules, loadOptions]);

  useEffect(() => {
    void carregar();
    return () => {
      requisicaoRef.current += 1;
    };
  }, [carregar]);

  useEffect(() => {
    setSupplierFilter("");
  }, [selecionado?.id]);
  const fornecedorPorId = useMemo(
    () => new Map(fornecedoresVisiveis.map((f) => [f.id, f])),
    [fornecedoresVisiveis],
  );
  const contratoPorId = useMemo(
    () => new Map(contratosVisiveis.map((contrato) => [contrato.id, contrato])),
    [contratosVisiveis],
  );
  const contratoEmFoco = contratoPorId.get(contractFilter);
  const processoPorId = useMemo(
    () => new Map(processosVisiveis.map((processo) => [processo.id, processo])),
    [processosVisiveis],
  );
  const visibleDocuments = useMemo(() => {
    const q = buscaVencimento.trim().toLocaleLowerCase("pt-BR");
    return documentosFornecedorVisiveis.filter((row) => {
      if (supplierFilter && row.supplier_id !== supplierFilter) return false;
      if (tipoVencimentoFiltro !== "todos" && row.document_type !== tipoVencimentoFiltro)
        return false;
      if (situacaoVencimentoFiltro !== "todos") {
        const sit = situacaoVencimento(row.expires_at);
        if (situacaoVencimentoFiltro === "vencidos" && sit.label !== "Vencido") return false;
        if (situacaoVencimentoFiltro === "30dias" && sit.variant !== "secondary") return false;
        if (situacaoVencimentoFiltro === "em_dia" && sit.label !== "Em dia") return false;
        if (situacaoVencimentoFiltro === "sem_vencimento" && row.expires_at !== null) return false;
      }
      if (q) {
        const supplier = fornecedorPorId.get(row.supplier_id);
        const texto = [
          row.title,
          row.document_type,
          row.notes ?? "",
          row.file_name ?? "",
          supplier?.legal_name ?? "",
          supplier?.trade_name ?? "",
        ]
          .join(" ")
          .toLocaleLowerCase("pt-BR");
        if (!texto.includes(q)) return false;
      }
      return true;
    });
  }, [
    documentosFornecedorVisiveis,
    buscaVencimento,
    supplierFilter,
    tipoVencimentoFiltro,
    situacaoVencimentoFiltro,
    fornecedorPorId,
  ]);
  const colunasVencimentos: CsvColumn<DocumentoFornecedor>[] = [
    { header: "Documento", value: (d) => d.title },
    {
      header: "Tipo",
      value: (d) => TIPOS.find(([v]) => v === d.document_type)?.[1] ?? d.document_type,
    },
    {
      header: "Fornecedor",
      value: (d) =>
        fornecedorPorId.get(d.supplier_id)?.trade_name ||
        fornecedorPorId.get(d.supplier_id)?.legal_name ||
        "—",
    },
    { header: "Emissão", value: (d) => dataLocal(d.issue_date) },
    { header: "Vencimento", value: (d) => dataLocal(d.expires_at) },
    { header: "Situação", value: (d) => situacaoVencimento(d.expires_at).label },
  ];
  const vencidos = documentosFornecedorVisiveis.filter(
    (d) => d.expires_at && situacaoVencimento(d.expires_at).label === "Vencido",
  ).length;
  const proximos = documentosFornecedorVisiveis.filter(
    (d) => d.expires_at && situacaoVencimento(d.expires_at).variant === "secondary",
  ).length;

  const abrirNovoDocumento = useCallback((supplierId: string) => {
    setDocumentoEditando(null);
    setFornecedorId(supplierId);
    setTituloDocumento("");
    setTipoDocumento("outros");
    setEmissao("");
    setVencimento("");
    setLinkDocumento("");
    setObservacaoDocumento("");
    setArquivoDocumento(null);
    setDialogDocumento(true);
  }, []);

  useEffect(() => {
    if (loading || !selecionado?.id || tenantCarregadoId !== selecionado.id) return;
    if (!fornecedorAtalho) return;
    if (idsFornecedoresTeste.has(fornecedorAtalho)) setShowTestData(true);
    if (!fornecedores.some((row) => row.id === fornecedorAtalho)) {
      toast.error("Fornecedor indisponível nesta Secretaria.");
    } else {
      setSupplierFilter(fornecedorAtalho);
      setAba("vencimentos");
      if (novoDocumentoAtalho === "1") {
        if (capacidades.can_create) abrirNovoDocumento(fornecedorAtalho);
        else toast.error("Seu perfil não possui permissão para registrar documentos.");
      }
    }
    void navigateShortcut({
      search: (previous) => ({ ...previous, fornecedor: undefined, novo: undefined }),
      replace: true,
    });
  }, [
    loading,
    tenantCarregadoId,
    selecionado?.id,
    fornecedores,
    fornecedorAtalho,
    novoDocumentoAtalho,
    capacidades.can_create,
    abrirNovoDocumento,
    navigateShortcut,
    idsFornecedoresTeste,
    setShowTestData,
  ]);

  function abrirEdicaoDocumento(d: DocumentoFornecedor) {
    setDocumentoEditando(d);
    setFornecedorId(d.supplier_id);
    setTituloDocumento(d.title);
    setTipoDocumento(d.document_type);
    setEmissao(d.issue_date ?? "");
    setVencimento(d.expires_at ?? "");
    setLinkDocumento(d.external_url ?? "");
    setObservacaoDocumento(d.notes ?? "");
    setArquivoDocumento(null);
    setDialogDocumento(true);
  }
  async function selecionarArquivoPrivado(file?: File) {
    const tenantId = selecionado?.id;
    setArquivoDocumento(null);
    if (!file || !tenantId) return;
    if (documentoEditando) {
      toast.error("Para substituir um arquivo, cadastre um novo documento e arquive o anterior.");
      return;
    }
    try {
      await validarArquivoPrivado(file);
      if (tenantIdRef.current !== tenantId) return;
      setArquivoDocumento(file);
      setLinkDocumento("");
      toast.success("Arquivo validado e pronto para envio privado.");
    } catch (error) {
      if (tenantIdRef.current !== tenantId) return;
      toast.error(error instanceof Error ? error.message : "Arquivo inválido.");
    }
  }

  async function abrirArquivoPrivado(documento: DocumentoFornecedor) {
    const tenantId = selecionado?.id;
    if (!tenantId || documento.tenant_id !== tenantId) return;
    if (
      !isPrivateStoredProvider(documento.storage_provider) ||
      !documento.storage_path ||
      documento.status !== "active"
    ) {
      toast.error("Este arquivo não está disponível para visualização.");
      return;
    }

    try {
      const signedUrl = await getSignedDownloadUrl({
        storagePath: documento.storage_path,
        tenantId,
        storageProvider: documento.storage_provider,
        ...(documento.file_name ? { downloadFileName: documento.file_name } : {}),
      });
      if (tenantIdRef.current !== tenantId) return;
      const opened = window.open(signedUrl, "_blank", "noopener,noreferrer");
      if (!opened) window.location.assign(signedUrl);
    } catch (err) {
      if (tenantIdRef.current !== tenantId) return;
      toast.error(err instanceof Error ? err.message : "Não foi possível gerar o link temporário.");
    }
  }

  async function importarModelo(file?: File) {
    const tenantId = selecionado?.id;
    if (!file || !tenantId) return;
    try {
      const text = await importarTextoDeModelo(file);
      if (tenantIdRef.current !== tenantId) return;
      let avisos: { code: string; message: string }[] = [];
      if (file.name.toLowerCase().endsWith(".docx")) {
        const { analyzeDocx } = await import("@/lib/docx-engine");
        const analysis = await analyzeDocx(await file.arrayBuffer());
        avisos = analysis.warnings;
      }
      setConteudoModelo(text);
      setArquivoOriginalModelo(file.name.toLowerCase().endsWith(".docx") ? file : null);
      setAvisosModeloDocx(avisos);
      if (!tituloModelo.trim())
        setTituloModelo(file.name.replace(/\.(txt|md|docx)$/i, "").slice(0, 180));
      toast.success(
        file.name.toLowerCase().endsWith(".docx")
          ? "Word analisado. A estrutura original será preservada na exportação Word; recursos não compatíveis com PDF serão sinalizados."
          : "Texto do modelo importado.",
      );
    } catch (error) {
      if (tenantIdRef.current !== tenantId) return;
      setArquivoOriginalModelo(null);
      setAvisosModeloDocx([]);
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível importar o arquivo. Tente novamente ou cole o texto.",
      );
    }
  }

  async function salvarDocumento(e: FormEvent) {
    e.preventDefault();
    if (!selecionado || !fornecedorId) return;
    const tenantId = selecionado.id;
    if (tenantIdRef.current !== tenantId) return;
    if (emissao && vencimento && vencimento < emissao) {
      toast.error("A data de vencimento não pode ser anterior à emissão.");
      return;
    }
    const linkInformado = linkDocumento.trim();
    const externalUrl = linkInformado ? normalizeExternalDocumentUrl(linkInformado) : null;
    if (linkInformado && !externalUrl) {
      toast.error(
        "Informe um link HTTP ou HTTPS válido, sem credenciais e com até 2.048 caracteres.",
      );
      return;
    }
    setSalvandoDocumento(true);

    const metadata = {
      title: tituloDocumento.trim(),
      document_type: tipoDocumento,
      issue_date: emissao || null,
      expires_at: vencimento || null,
      notes: observacaoDocumento.trim() || null,
    };

    if (documentoEditando) {
      const payload = isPrivateStoredProvider(documentoEditando.storage_provider)
        ? metadata
        : {
            ...metadata,
            external_url: externalUrl,
            storage_provider: extractGoogleDriveFileId(externalUrl ?? "")
              ? "google_drive"
              : "external_link",
            drive_file_id: extractGoogleDriveFileId(externalUrl ?? ""),
          };
      const { error: updateError } = await db
        .from("supplier_documents")
        .update(payload)
        .eq("id", documentoEditando.id)
        .eq("tenant_id", tenantId);
      if (tenantIdRef.current !== tenantId) return;
      setSalvandoDocumento(false);
      if (updateError) {
        toast.error(updateError.message);
        return;
      }
      toast.success("Documento atualizado. O arquivo original foi preservado.");
    } else if (arquivoDocumento) {
      let validated: { mimeType: string; extension: string };
      try {
        validated = await validarArquivoPrivado(arquivoDocumento);
      } catch (error) {
        if (tenantIdRef.current !== tenantId) return;
        setSalvandoDocumento(false);
        toast.error(error instanceof Error ? error.message : "Arquivo inválido.");
        return;
      }

      const documentId = crypto.randomUUID();
      const objectId = crypto.randomUUID();
      const safeFileName =
        nomeSeguroArquivo(arquivoDocumento.name) || `documento.${validated.extension}`;
      const storagePath = [
        tenantId,
        "supplier-documents",
        fornecedorId,
        documentId,
        `${objectId}.${validated.extension}`,
      ].join("/");
      const validatedFile = new File([arquivoDocumento], safeFileName, {
        type: validated.mimeType,
      });
      try {
        await uploadFileToR2({
          file: validatedFile,
          fileName: safeFileName,
          category: "supplier-documents",
          tenantId,
          objectPath: storagePath,
        });
      } catch (uploadError) {
        if (tenantIdRef.current !== tenantId) {
          await deleteFileFromR2({
            storagePath,
            tenantId,
            storageProvider: "r2",
          }).catch(() => undefined);
          return;
        }
        setSalvandoDocumento(false);
        toast.error(
          `Não foi possível enviar o arquivo: ${
            uploadError instanceof Error ? uploadError.message : String(uploadError)
          }`,
        );
        return;
      }

      if (tenantIdRef.current !== tenantId) {
        await deleteFileFromR2({
          storagePath,
          tenantId,
          storageProvider: "r2",
        }).catch(() => undefined);
        return;
      }

      const { error: insertError } = await db.from("supplier_documents").insert({
        id: documentId,
        tenant_id: tenantId,
        supplier_id: fornecedorId,
        ...metadata,
        storage_provider: "r2",
        storage_path: storagePath,
        file_name: safeFileName,
        mime_type: validated.mimeType,
        file_size: arquivoDocumento.size,
        external_url: null,
        drive_file_id: null,
        status: "active",
      });

      if (insertError) {
        let cleanupErrorMsg: string | null = null;
        try {
          await deleteFileFromR2({
            storagePath,
            tenantId,
            storageProvider: "r2",
          });
        } catch (cleanupErr) {
          cleanupErrorMsg = cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr);
        }
        setSalvandoDocumento(false);
        if (tenantIdRef.current !== tenantId) return;
        toast.error(
          cleanupErrorMsg
            ? `O registro não foi salvo (${insertError.message}). O arquivo permanece privado e sem vínculo; solicite a limpeza ao suporte.`
            : `O cadastro não foi salvo e o arquivo enviado foi removido: ${insertError.message}`,
        );
        return;
      }
      if (tenantIdRef.current !== tenantId) return;
      setSalvandoDocumento(false);
      toast.success("Documento e arquivo privado registrados com sucesso.");
    } else {
      const driveFileId = extractGoogleDriveFileId(externalUrl ?? "");
      const { error: insertError } = await db.from("supplier_documents").insert({
        tenant_id: selecionado.id,
        supplier_id: fornecedorId,
        ...metadata,
        external_url: externalUrl,
        storage_provider: driveFileId ? "google_drive" : "external_link",
        drive_file_id: driveFileId,
        status: "active",
      });
      if (tenantIdRef.current !== tenantId) return;
      setSalvandoDocumento(false);
      if (insertError) {
        toast.error(
          insertError.code === "23505"
            ? "Este aditivo já possui uma minuta ativa vinculada."
            : insertError.message,
        );
        return;
      }
      toast.success("Documento registrado.");
    }

    if (tenantIdRef.current !== tenantId) return;
    setArquivoDocumento(null);
    setDialogDocumento(false);
    await carregar();
  }

  async function arquivarDocumento(d: DocumentoFornecedor) {
    const tenantId = selecionado?.id;
    if (!tenantId || d.tenant_id !== tenantId) return;
    const { error: updateError } = await db
      .from("supplier_documents")
      .update({ status: "archived" })
      .eq("id", d.id)
      .eq("tenant_id", tenantId);
    if (tenantIdRef.current !== tenantId) return;
    if (updateError) {
      toast.error(updateError.message);
      return;
    }
    toast.success("Documento arquivado.");
    await carregar();
  }

  function iniciarNovoModelo() {
    setCarregandoOriginalModelo(false);
    setModeloEditando(null);
    setTituloModelo("");
    setDescricaoModelo("");
    setConteudoModelo("");
    setArquivoOriginalModelo(null);
    setAvisosModeloDocx([]);
    setTipoModelo("custom");
    const defaults = defaultTemplateScopeConfig("custom");
    setEscoposModelo(defaults.availability_scopes);
    setEtapasModelo(defaults.process_stages);
    setModeloAtivo(true);
    setAbaEditorModelo("edicao");
    setBaseLegalModelo("");
    setFonteModelo("");
    setResumoModelo("");
    setDonoModelo(session?.user.id ?? "");
    setDialogModelo(true);
  }

  function duplicarModelo(modelo: Modelo) {
    setCarregandoOriginalModelo(false);
    setModeloEditando(null);
    setTituloModelo(`${modelo.title} (Cópia)`.slice(0, 180));
    setDescricaoModelo(modelo.description ?? "");
    setConteudoModelo(modelo.content);
    setArquivoOriginalModelo(null);
    setAvisosModeloDocx([]);
    setTipoModelo(modelo.template_type);
    setEscoposModelo(sanitizeAvailabilityScopes(modelo.availability_scopes, modelo.template_type));
    setEtapasModelo(sanitizeProcessStages(modelo.process_stages));
    setModeloAtivo(true);
    setAbaEditorModelo("edicao");
    setBaseLegalModelo(modelo.legal_basis ?? "");
    setFonteModelo(modelo.source_reference ?? "");
    setResumoModelo(`Duplicado a partir de "${modelo.title}" (v${modelo.version}).`);
    setDonoModelo(modelo.owner_user_id ?? session?.user.id ?? "");
    setDialogModelo(true);
  }

  async function alternarAtivoModelo(modelo: Modelo, nextActive: boolean) {
    if (!selecionado || !capacidades.can_manage_templates || processandoToggleModeloId) return;
    const tenantId = selecionado.id;
    setProcessandoToggleModeloId(modelo.id);
    const { error: toggleError } = await db.rpc("set_document_template_active", {
      p_tenant_id: tenantId,
      p_template_id: modelo.id,
      p_is_active: nextActive,
    });
    if (tenantIdRef.current !== tenantId) return;
    setProcessandoToggleModeloId(null);
    if (toggleError) {
      toast.error(toggleError.message);
      return;
    }
    toast.success(
      nextActive
        ? `Modelo "${modelo.title}" reativado e disponível nos fluxos configurados.`
        : `Modelo "${modelo.title}" inativado. Documentos já emitidos continuam preservados.`,
    );
    await carregar();
  }

  async function aplicarGovernancaModelo(
    modelo: Modelo,
    action: "approve" | "archive" | "unarchive",
  ) {
    if (!selecionado || !capacidades.can_manage_templates || processandoGovernancaId) return;
    if (
      action === "archive" &&
      !window.confirm(
        `Arquivar o modelo "${modelo.title}"? Ele deixa de gerar minutas, mas as versões e os documentos já gerados ficam preservados.`,
      )
    ) {
      return;
    }
    const tenantId = selecionado.id;
    setProcessandoGovernancaId(modelo.id);
    const { error: governanceError } = await setDocumentTemplateGovernance({
      p_tenant_id: tenantId,
      p_template_id: modelo.id,
      p_action: action,
    });
    if (tenantIdRef.current !== tenantId) return;
    setProcessandoGovernancaId(null);
    if (governanceError) {
      toast.error(
        isMissingSchemaError(governanceError, ["set_document_template_governance"])
          ? TEMPLATE_GOVERNANCE_UNAVAILABLE_MESSAGE
          : governanceError.message,
      );
      return;
    }
    toast.success(
      action === "approve"
        ? `Modelo "${modelo.title}" aprovado na versão ${modelo.version}. Já pode gerar minutas oficiais.`
        : action === "archive"
          ? `Modelo "${modelo.title}" arquivado. Versões e minutas já geradas continuam preservadas.`
          : `Modelo "${modelo.title}" desarquivado e reativado.`,
    );
    await carregar();
  }

  async function confirmarExcluirModelo() {
    if (
      !selecionado ||
      !modeloExcluindo ||
      !capacidades.can_manage_templates ||
      processandoExclusaoModelo
    )
      return;
    const tenantId = selecionado.id;
    const target = modeloExcluindo;
    setProcessandoExclusaoModelo(true);
    const { data: storagePaths, error: deleteError } = await db.rpc("delete_document_template", {
      p_tenant_id: tenantId,
      p_template_id: target.id,
    });
    if (tenantIdRef.current !== tenantId) return;
    if (deleteError) {
      setProcessandoExclusaoModelo(false);
      toast.error(deleteError.message);
      return;
    }
    if (Array.isArray(storagePaths) && storagePaths.length > 0) {
      await Promise.allSettled([
        ...storagePaths.map((storagePath) =>
          deleteFileFromR2({
            storagePath,
            tenantId,
            storageProvider: "r2",
          }),
        ),
        db.storage.from("gfs-private-documents").remove(storagePaths),
      ]);
    }
    if (tenantIdRef.current !== tenantId) return;
    setProcessandoExclusaoModelo(false);
    setModeloExcluindo(null);
    toast.success(`Modelo "${target.title}" excluído definitivamente.`);
    await carregar();
  }

  function abrirPreviaModelo(modelo: Modelo) {
    setPreviaModo("exemplo");
    setPreviaProcessoId("");
    setPreviaContratoId("");
    setPreviaFornecedorId("");
    setModeloPrevia(modelo);
  }

  function alternarEscopoModelo(scope: TemplateAvailabilityScope) {
    setEscoposModelo((atual) => {
      const existe = atual.includes(scope);
      if (existe && atual.length === 1) {
        toast.warning("Selecione pelo menos um local onde o modelo ficará disponível.");
        return atual;
      }
      const next = existe ? atual.filter((item) => item !== scope) : [...atual, scope];
      if (scope === "processos" && existe) {
        setEtapasModelo([]);
      }
      return next;
    });
  }

  function alternarEtapaModelo(stageId: string) {
    setEtapasModelo((atual) =>
      atual.includes(stageId) ? atual.filter((item) => item !== stageId) : [...atual, stageId],
    );
  }

  function usarModeloNoGerador(modelo: Modelo) {
    const efetivo = modeloEfetivo(modelo);
    if (!efetivo) {
      toast.error(
        "Este modelo não tem versão aprovada utilizável. Aprove o modelo antes de gerar a minuta oficial.",
      );
      return;
    }
    setModeloPrevia(null);
    setModeloSelecionado(modelo.id);
    setCamposComplementares({});
    setTituloGerado(efetivo.title);
    setConteudoGerado(efetivo.content);
    setProcessoGeracao("");
    setContratoGeracao("");
    setFornecedorGeracao("nenhum");
    setMostrarTodosModelosGerador(true);
    setDialogGerar(true);
  }

  async function iniciarEdicaoModelo(modelo: Modelo) {
    if (!selecionado) return;
    const tenantId = selecionado.id;
    setModeloEditando(modelo);
    setTituloModelo(modelo.title);
    setDescricaoModelo(modelo.description ?? "");
    setConteudoModelo(modelo.content);
    setArquivoOriginalModelo(null);
    setAvisosModeloDocx([]);
    setTipoModelo(modelo.template_type);
    setEscoposModelo(sanitizeAvailabilityScopes(modelo.availability_scopes, modelo.template_type));
    setEtapasModelo(sanitizeProcessStages(modelo.process_stages));
    setModeloAtivo(modelo.is_active);
    setAbaEditorModelo("edicao");
    setBaseLegalModelo(modelo.legal_basis ?? "");
    setFonteModelo(modelo.source_reference ?? "");
    setResumoModelo("");
    setDonoModelo(modelo.owner_user_id ?? "");
    setDialogModelo(true);
    setCarregandoOriginalModelo(true);

    try {
      const { data: source, error: sourceError } = await db
        .from("document_template_sources")
        .select("storage_path, file_name")
        .eq("tenant_id", tenantId)
        .eq("template_id", modelo.id)
        .eq("version", modelo.version)
        .maybeSingle();
      if (tenantIdRef.current !== tenantId) return;
      if (sourceError && !isMissingDocumentTemplateSourcesTable(sourceError)) {
        throw sourceError;
      }
      if (source) {
        const original = await downloadBlob({
          storagePath: source.storage_path,
          tenantId,
          storageProvider: "supabase_storage",
        });
        if (tenantIdRef.current !== tenantId) return;
        const file = new File([original], source.file_name, {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });
        const { analyzeDocx } = await import("@/lib/docx-engine");
        const analysis = await analyzeDocx(await file.arrayBuffer());
        if (tenantIdRef.current !== tenantId) return;
        setArquivoOriginalModelo(file);
        setAvisosModeloDocx(analysis.warnings);
      }
    } catch (error) {
      if (tenantIdRef.current !== tenantId) return;
      setDialogModelo(false);
      setModeloEditando(null);
      setArquivoOriginalModelo(null);
      setAvisosModeloDocx([]);
      toast.error(
        error instanceof Error ? error.message : "Não foi possível carregar o Word original.",
      );
    } finally {
      if (tenantIdRef.current === tenantId) setCarregandoOriginalModelo(false);
    }
  }

  function inserirCampoModelo(key: string) {
    const textarea = conteudoModeloRef.current;
    const token = "{{" + key + "}}";
    const start = textarea?.selectionStart ?? conteudoModelo.length;
    const end = textarea?.selectionEnd ?? start;
    const updated = conteudoModelo.slice(0, start) + token + conteudoModelo.slice(end);
    setConteudoModelo(updated);
    if (arquivoOriginalModelo) {
      toast.warning(
        "Inserir um campo altera o texto e desvincula o Word original desta nova versão.",
      );
    }
    setArquivoOriginalModelo(null);
    setAvisosModeloDocx([]);
    requestAnimationFrame(() => {
      textarea?.focus();
      const cursor = start + token.length;
      textarea?.setSelectionRange(cursor, cursor);
    });
  }

  async function abrirHistoricoModelo(modelo: Modelo) {
    if (!selecionado) return;
    const tenantId = selecionado.id;
    setModeloHistorico(modelo);
    setVersoesModelo([]);
    setDialogHistoricoModelo(true);
    setCarregandoVersoes(true);
    const { data, error: historyError } = await db
      .from("document_template_versions")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("template_id", modelo.id)
      .order("version", { ascending: false });
    if (tenantIdRef.current !== tenantId) return;
    setCarregandoVersoes(false);
    if (historyError) {
      toast.error(historyError.message);
      return;
    }
    setVersoesModelo(data ?? []);
  }

  async function restaurarVersaoModelo(versao: VersaoModelo) {
    if (!selecionado || !capacidades.can_manage_templates || !modeloHistorico) return;
    const tenantId = selecionado.id;
    const confirmou = window.confirm(
      `Restaurar a versão ${versao.version} de "${modeloHistorico.title}"? O conteúdo atual será preservado no histórico e a restauração criará uma nova versão.`,
    );
    if (!confirmou) return;

    setCarregandoVersoes(true);
    try {
      let arquivoOriginal: File | null = null;
      const { data: source, error: sourceError } = await db
        .from("document_template_sources")
        .select("storage_path, file_name")
        .eq("tenant_id", tenantId)
        .eq("template_id", modeloHistorico.id)
        .eq("version", versao.version)
        .maybeSingle();
      if (tenantIdRef.current !== tenantId) return;
      if (sourceError && !isMissingDocumentTemplateSourcesTable(sourceError)) {
        throw sourceError;
      }
      if (source) {
        const original = await downloadBlob({
          storagePath: source.storage_path,
          tenantId,
          storageProvider: "supabase_storage",
        });
        if (tenantIdRef.current !== tenantId) return;
        arquivoOriginal = new File([original], source.file_name, {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });
      }

      const { data: restored, error: restoreError } = await db
        .from("document_templates")
        .update({
          title: versao.title,
          description: versao.description,
          content: versao.content,
          template_type: versao.template_type,
          template_code: versao.template_code,
          legal_basis: versao.legal_basis,
          source_reference: versao.source_reference,
          variables_schema: versao.variables_schema,
          change_summary: `Restauração da versão histórica ${versao.version}.`,
        })
        .eq("id", modeloHistorico.id)
        .eq("tenant_id", tenantId)
        .select("version")
        .single();
      if (restoreError || !restored) {
        throw restoreError ?? new Error("Não foi possível registrar a nova versão restaurada.");
      }
      if (tenantIdRef.current !== tenantId) return;

      let avisoOrigem: string | null = null;
      if (arquivoOriginal) {
        const path = `${tenantId}/template-sources/${modeloHistorico.id}/v${restored.version}/${crypto.randomUUID()}.docx`;
        const docxName = nomeSeguroArquivo(arquivoOriginal.name) || "modelo.docx";
        const docxFile = new File([arquivoOriginal], docxName, {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });
        const sourceResult = await uploadAndLinkDocumentSource({
          upload: () => uploadDocumentTemplateSource(path, docxFile),
          insertMetadata: async () =>
            await db.from("document_template_sources").insert({
              tenant_id: tenantId,
              template_id: modeloHistorico.id,
              version: restored.version,
              storage_path: path,
              file_name: docxName,
              file_size: arquivoOriginal.size,
            }),
          remove: async () => {
            try {
              await deleteFileFromR2({
                storagePath: path,
                tenantId,
                storageProvider: "supabase_storage",
              });
              return { error: null };
            } catch (err) {
              return { error: { message: err instanceof Error ? err.message : String(err) } };
            }
          },
          isTenantCurrent: () => tenantIdRef.current === tenantId,
        });
        if (sourceResult.status === "tenant_changed") {
          if (sourceResult.cleanupError) {
            toast.error(
              "A troca de Secretaria interrompeu a restauração, e a limpeza do arquivo temporário falhou. Solicite uma verificação administrativa.",
            );
          }
          return;
        }
        if (sourceResult.status === "upload_failed") {
          avisoOrigem = sourceResult.cleanupError
            ? `Versão restaurada, mas o Word original não foi reanexado (${sourceResult.error.message}) e a limpeza do arquivo temporário falhou (${sourceResult.cleanupError.message}).`
            : `Versão restaurada, mas o Word original não foi reanexado: ${sourceResult.error.message}`;
        } else if (sourceResult.status === "metadata_failed") {
          avisoOrigem = sourceResult.cleanupError
            ? `Versão restaurada, mas o Word original não foi vinculado (${sourceResult.error.message}) e a limpeza do arquivo órfão falhou (${sourceResult.cleanupError.message}).`
            : `Versão restaurada, mas o Word original não foi vinculado: ${sourceResult.error.message}`;
        }
      }

      if (tenantIdRef.current !== tenantId) return;
      if (avisoOrigem) {
        toast.warning(avisoOrigem);
      } else {
        toast.success(
          governancaDisponivel(modeloHistorico)
            ? "Versão restaurada como nova versão em rascunho. A geração segue na versão aprovada anterior até a nova aprovação."
            : arquivoOriginal
              ? "Versão restaurada com o Word original preservado."
              : "Versão restaurada. Uma nova versão foi registrada no histórico.",
        );
      }
      setDialogHistoricoModelo(false);
      setModeloHistorico(null);
      await carregar();
    } catch (error) {
      if (tenantIdRef.current !== tenantId) return;
      toast.error(
        error instanceof Error ? error.message : "Não foi possível restaurar esta versão.",
      );
    } finally {
      if (tenantIdRef.current === tenantId) setCarregandoVersoes(false);
    }
  }

  async function salvarModelo(e: FormEvent) {
    e.preventDefault();
    if (!selecionado) return;
    const tenantId = selecionado.id;
    const arquivoOriginal = arquivoOriginalModelo;
    const modeloAtual = modeloEditando;
    setSalvandoModelo(true);
    if (arquivoOriginal) {
      const { error: sourceTableError } = await db
        .from("document_template_sources")
        .select("template_id")
        .limit(1);
      if (tenantIdRef.current !== tenantId) return;
      if (sourceTableError) {
        setSalvandoModelo(false);
        toast.error(
          isMissingDocumentTemplateSourcesTable(sourceTableError)
            ? "O vínculo do Word original ainda não está habilitado no banco. Nenhuma versão foi salva; tente novamente após a implantação segura da migration."
            : `Não foi possível verificar o armazenamento do Word original: ${sourceTableError.message}`,
        );
        return;
      }
    }
    const escoposSanitizados = sanitizeAvailabilityScopes(escoposModelo, tipoModelo);
    const etapasSanitizadas = escoposSanitizados.includes("processos")
      ? sanitizeProcessStages(etapasModelo)
      : [];
    const payload = {
      title: tituloModelo.trim(),
      description: descricaoModelo.trim() || null,
      content: conteudoModelo.trim(),
      template_type: tipoModelo,
      legal_basis: baseLegalModelo.trim() || null,
      source_reference: fonteModelo.trim() || null,
      availability_scopes: escoposSanitizados,
      process_stages: etapasSanitizadas,
      is_active: modeloAtivo,
      variables_schema: buildDocumentTemplateSchema(
        conteudoModelo.trim(),
        modeloAtual?.variables_schema,
      ) as NonNullable<Json>,
      change_summary:
        resumoModelo.trim() ||
        (modeloAtual ? "Modelo editado pela Secretaria." : "Modelo criado pela Secretaria."),
    };
    const result = modeloAtual
      ? await db
          .from("document_templates")
          .update(payload)
          .eq("id", modeloAtual.id)
          .eq("tenant_id", tenantId)
          .select("*")
          .single()
      : await db
          .from("document_templates")
          .insert({
            tenant_id: tenantId,
            ...payload,
          })
          .select("*")
          .single();
    if (result.error) {
      if (tenantIdRef.current !== tenantId) return;
      setSalvandoModelo(false);
      toast.error(result.error.message);
      return;
    }
    // Dono muda só pela RPC de governança (Fase 6). Modelo novo já nasce
    // com o criador como dono; só chama quando o escolhido é outro/limpo.
    const salvoGovernanca = result.data as Modelo | null;
    const donoAnterior = modeloAtual?.owner_user_id ?? session?.user.id ?? "";
    if (
      result.data &&
      salvoGovernanca &&
      governancaDisponivel(salvoGovernanca) &&
      donoModelo !== donoAnterior
    ) {
      const { error: ownerError } = await setDocumentTemplateGovernance({
        p_tenant_id: tenantId,
        p_template_id: result.data.id,
        p_action: "set_owner",
        p_owner_user_id: donoModelo || null,
      });
      if (tenantIdRef.current !== tenantId) return;
      if (ownerError) {
        toast.warning(
          isMissingSchemaError(ownerError, ["set_document_template_governance"])
            ? TEMPLATE_GOVERNANCE_UNAVAILABLE_MESSAGE
            : `Modelo salvo, mas o dono não foi atualizado: ${ownerError.message}`,
        );
      }
    }
    if (arquivoOriginal && result.data) {
      const { data: existingSource, error: sourceError } = await db
        .from("document_template_sources")
        .select("storage_path")
        .eq("tenant_id", tenantId)
        .eq("template_id", result.data.id)
        .eq("version", result.data.version)
        .maybeSingle();
      if (sourceError || existingSource) {
        if (tenantIdRef.current !== tenantId) return;
        setSalvandoModelo(false);
        setModeloEditando(result.data);
        toast.error(
          sourceError?.message ??
            "O texto foi salvo, mas esta versão já tem um Word original. Altere o texto para criar uma nova versão.",
        );
        return;
      }
      if (tenantIdRef.current !== tenantId) return;
      const path = `${tenantId}/template-sources/${result.data.id}/v${result.data.version}/${crypto.randomUUID()}.docx`;
      const docxName = nomeSeguroArquivo(arquivoOriginal.name) || "modelo.docx";
      const docxFile = new File([arquivoOriginal], docxName, {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });
      const sourceResult = await uploadAndLinkDocumentSource({
        upload: () => uploadDocumentTemplateSource(path, docxFile),
        insertMetadata: async () =>
          await db.from("document_template_sources").insert({
            tenant_id: tenantId,
            template_id: result.data.id,
            version: result.data.version,
            storage_path: path,
            file_name: docxName,
            file_size: arquivoOriginal.size,
          }),
        remove: async () => {
          try {
            await deleteFileFromR2({
              storagePath: path,
              tenantId,
              storageProvider: "supabase_storage",
            });
            return { error: null };
          } catch (err) {
            return { error: { message: err instanceof Error ? err.message : String(err) } };
          }
        },
        isTenantCurrent: () => tenantIdRef.current === tenantId,
      });
      if (sourceResult.status === "tenant_changed") {
        if (sourceResult.cleanupError) {
          toast.error(
            "A troca de Secretaria interrompeu o salvamento, e a limpeza do arquivo temporário falhou. Solicite uma verificação administrativa.",
          );
        }
        return;
      }
      if (sourceResult.status === "upload_failed" || sourceResult.status === "metadata_failed") {
        if (tenantIdRef.current !== tenantId) return;
        setSalvandoModelo(false);
        setModeloEditando(result.data);
        const isUploadFailure = sourceResult.status === "upload_failed";
        const stageMessage = isUploadFailure ? "não foi enviado" : "não foi vinculado";
        const cleanupMessage = sourceResult.cleanupError
          ? ` e a limpeza do arquivo órfão falhou (${sourceResult.cleanupError.message})`
          : "";
        toast.error(
          `Texto salvo, mas o Word original ${stageMessage}: ${sourceResult.error.message}${cleanupMessage}`,
        );
        return;
      }
    }
    if (tenantIdRef.current !== tenantId) return;
    setSalvandoModelo(false);
    toast.success(
      modeloAtual
        ? salvoGovernanca && governancaDisponivel(salvoGovernanca)
          ? statusGovernanca(salvoGovernanca) === "draft" &&
            salvoGovernanca.approved_version != null
            ? "Modelo atualizado em rascunho. A geração segue na versão aprovada anterior até a nova aprovação."
            : statusGovernanca(salvoGovernanca) === "draft"
              ? "Modelo atualizado em rascunho. Aprove para gerar minutas oficiais."
              : "Modelo atualizado. Uma nova versão foi registrada."
          : "Modelo atualizado. Uma nova versão foi registrada."
        : salvoGovernanca && governancaDisponivel(salvoGovernanca)
          ? "Modelo salvo em rascunho. Aprove para gerar minutas oficiais."
          : "Modelo salvo nesta Secretaria.",
    );
    setDialogModelo(false);
    setModeloEditando(null);
    setTituloModelo("");
    setDescricaoModelo("");
    setConteudoModelo("");
    setArquivoOriginalModelo(null);
    setAvisosModeloDocx([]);
    setTipoModelo("custom");
    setBaseLegalModelo("");
    setFonteModelo("");
    setResumoModelo("");
    await carregar();
  }

  function iniciarGeracao(
    processoId = "",
    supplierId = "nenhum",
    opcoes: { guiado?: boolean; finalidade?: FinalidadeDocumento } = {},
  ) {
    setModeloSelecionado("");
    setProcessoGeracao(processoId);
    setContratoGeracao("");
    setAditivoGeracao("");
    setCamposComplementares({});
    setFornecedorGeracao(supplierId);
    setTituloGerado("");
    setConteudoGerado("");
    setMostrarTodosModelosGerador(false);
    setGuiadoGeracao(Boolean(opcoes.guiado));
    setPassoGeracao(1);
    setFinalidadeGeracao(opcoes.finalidade ?? "oficio-notificacao");
    setErroGeracao(null);
    setDialogGerar(true);
  }

  // Atalho direto da entrada básica/busca (?novo=1 sem vínculo): abre o
  // documento guiado, sem passar pela lista de Documentos.
  useEffect(() => {
    if (novoDocumentoAtalho !== "1" || atalhoNovoDocumentoConsumidoRef.current) return;
    if (fornecedorAtalho || processoAtalho || contratoAtalho || aditivoAtalho) return;
    if (loading || !selecionado?.id || tenantCarregadoId !== selecionado.id) return;
    atalhoNovoDocumentoConsumidoRef.current = true;
    if (podeGerarDocumento) iniciarGeracao("", "nenhum", { guiado: true });
    else toast.error("Seu perfil não possui permissão para gerar documentos.");
    void navigateShortcut({
      search: (previous) => ({ ...previous, novo: undefined }),
      replace: true,
    });
  }, [
    novoDocumentoAtalho,
    fornecedorAtalho,
    processoAtalho,
    contratoAtalho,
    aditivoAtalho,
    loading,
    selecionado?.id,
    tenantCarregadoId,
    podeGerarDocumento,
    navigateShortcut,
  ]);

  useEffect(() => {
    if (loading || !selecionado?.id || tenantCarregadoId !== selecionado.id) return;
    const processoId = processoAtalho;
    const contratoId = contratoAtalho;
    const tipoSolicitado = tipoAtalho;
    const codigoModelo = modeloAtalho;
    const modeloIdSolicitado = modeloIdAtalho;
    const aditivoId = aditivoAtalho;
    if (aditivoId) {
      const limparAditivo = () =>
        void navigateShortcut({
          search: (previous) => ({ ...previous, aditivo: undefined, contrato: undefined }),
          replace: true,
        });
      const aditivo = aditivos.find((item) => item.id === aditivoId);
      const contrato = aditivo
        ? contratos.find((item) => item.id === aditivo.contract_id)
        : undefined;
      if (vinculoAditivoIndisponivel) {
        toast.error(AMENDMENT_LINK_UNAVAILABLE_MESSAGE);
        limparAditivo();
        return;
      }
      if (!aditivo || !contrato) {
        toast.error("O aditivo solicitado não está disponível nesta Secretaria.");
        limparAditivo();
        return;
      }
      if (isCancelledAmendment(aditivo)) {
        toast.error("Aditivo cancelado/descartado não gera minuta nova.");
        limparAditivo();
        return;
      }
      const existente = gerados.find(
        (item) => item.amendment_id === aditivo.id && item.status !== "cancelled",
      );
      if (existente) {
        setAba("gerados");
        toast.info("Este aditivo já possui minuta vinculada; nenhuma duplicata foi criada.");
        limparAditivo();
        return;
      }
      if (!capacidades.can_create) {
        toast.error("Seu perfil não possui permissão para gerar documentos.");
        limparAditivo();
        return;
      }
      iniciarGeracao(contrato.process_id ?? "");
      setContratoGeracao(contrato.id);
      setAditivoGeracao(aditivo.id);
      setFornecedorGeracao(contrato.supplier_id ?? "nenhum");
      const tipoModelo = amendmentTemplateType(aditivo.kind, aditivo.effects);
      const modelo = tipoModelo
        ? modelos.find((item) => podeGerarComModelo(item) && item.template_type === tipoModelo)
        : modelos.find(
            (item) =>
              podeGerarComModelo(item) &&
              item.availability_scopes.includes("contratos") &&
              item.template_type === "custom",
          );
      const efetivoAditivo = modelo ? modeloEfetivo(modelo) : null;
      if (modelo && efetivoAditivo) {
        setModeloSelecionado(modelo.id);
        setTituloGerado(`Minuta do aditivo ${aditivo.number} — Contrato ${contrato.number}`);
        setConteudoGerado(efetivoAditivo.content);
      } else {
        setTituloGerado(`Minuta do aditivo ${aditivo.number} — Contrato ${contrato.number}`);
        toast.info(
          "Não há modelo aprovado disponível para este tipo de aditivo. Selecione o melhor modelo de contratos aprovado ou aprove o modelo instalado; nenhum modelo jurídico novo foi inventado.",
        );
      }
      limparAditivo();
      return;
    }
    if (!processoId && !contratoId) return;
    const contextoContrato =
      !!contratoId && !processoId && !tipoSolicitado && !codigoModelo && !modeloIdSolicitado;
    if (!contextoContrato && !tipoSolicitado && !codigoModelo && !modeloIdSolicitado) return;

    const limparParametros = () => {
      void navigateShortcut({
        search: (previous) => ({
          ...previous,
          processo: undefined,
          contrato: undefined,
          tipo: undefined,
          modelo: undefined,
          modeloId: undefined,
        }),
        replace: true,
      });
    };

    if (contextoContrato) {
      const contrato = contratos.find((item) => item.id === contratoId);
      if (!contrato) {
        toast.error("O contrato solicitado não está disponível nesta Secretaria.");
      } else {
        setContractFilter(contrato.id);
        setBuscaGerado("");
        setStatusGeradoFiltro("todos");
        setAba("gerados");
      }
      limparParametros();
      return;
    }

    if (!capacidades.can_create) {
      toast.error("Seu perfil não possui permissão para gerar documentos.");
      limparParametros();
      return;
    }

    const processo = processoId ? processos.find((item) => item.id === processoId) : null;
    if (processoId && !processo) {
      toast.error("O processo solicitado não está disponível nesta Secretaria.");
      limparParametros();
      return;
    }

    const contrato = contratoId ? contratos.find((item) => item.id === contratoId) : null;
    if (
      contratoId &&
      (!contrato || contrato.instrument_type !== "contrato" || contrato.status !== "vigente")
    ) {
      toast.error("O contrato solicitado não está disponível para preparar esta minuta.");
      limparParametros();
      return;
    }
    if (contrato && contrato.end_date < new Date().toLocaleDateString("sv-SE")) {
      toast.error(
        "A vigência deste contrato já terminou. Encaminhe a situação para análise jurídica.",
      );
      limparParametros();
      return;
    }
    if (processoId && contrato && contrato.process_id !== processoId) {
      toast.error("O contrato selecionado não pertence ao processo informado.");
      limparParametros();
      return;
    }

    const modelo = modelos.find(
      (item) =>
        item.is_active &&
        (modeloIdSolicitado
          ? item.id === modeloIdSolicitado
          : codigoModelo
            ? item.template_code === codigoModelo
            : item.template_type === tipoSolicitado),
    );
    if (contratoId && codigoModelo && !modelo) {
      if (moduloModelosAtivo && capacidades.can_manage_templates) {
        setAba("biblioteca");
        toast.info("Instale o modelo-base de prorrogação na Biblioteca-base para continuar.");
        return;
      }
      toast.info(
        "O modelo-base ainda não está instalado nesta Secretaria. Solicite a instalação a um administrador.",
      );
      limparParametros();
      return;
    }

    const processoVinculado =
      contrato?.process_id && processos.some((item) => item.id === contrato.process_id)
        ? contrato.process_id
        : "";
    iniciarGeracao(processoId || processoVinculado);
    if (contrato) {
      setContratoGeracao(contrato.id);
      setFornecedorGeracao(contrato.supplier_id ?? "nenhum");
    }
    const efetivoAtalho = modelo ? modeloEfetivo(modelo) : null;
    if (modelo && efetivoAtalho) {
      setModeloSelecionado(modelo.id);
      setTituloGerado(efetivoAtalho.title);
      setConteudoGerado(efetivoAtalho.content);
    } else if (modelo) {
      toast.info(
        "O modelo correspondente ainda não tem versão aprovada utilizável. Aprove o modelo em Documentos > Modelos para gerar a minuta oficial.",
      );
    } else {
      toast.info("Instale o modelo correspondente na Biblioteca-base para gerar este documento.");
    }

    limparParametros();
  }, [
    loading,
    selecionado?.id,
    processos,
    modelos,
    contratos,
    capacidades.can_create,
    capacidades.can_manage_templates,
    moduloModelosAtivo,
    tenantCarregadoId,
    processoAtalho,
    contratoAtalho,
    aditivoAtalho,
    vinculoAditivoIndisponivel,
    aditivos,
    gerados,
    tipoAtalho,
    modeloAtalho,
    modeloIdAtalho,
    navigateShortcut,
    modeloEfetivo,
  ]);

  function selecionarModelo(id: string) {
    setErroGeracao(null);
    setModeloSelecionado(id);
    setCamposComplementares({});
    const modelo = modelos.find((m) => m.id === id);
    const efetivo = modelo ? modeloEfetivo(modelo) : null;
    if (efetivo) {
      setTituloGerado(efetivo.title);
      setConteudoGerado(efetivo.content);
    }
  }
  async function gerarDocumento(e: FormEvent) {
    e.preventDefault();
    if (!selecionado) return;
    // No fluxo guiado, enviar o formulário antes do passo 3 (Enter num
    // campo, por exemplo) só avança de passo: gerar é ato explícito do
    // botão "Gerar documento" na conferência, nunca do "Continuar".
    if (guiadoGeracao && passoGeracao < 3) {
      if (passoGeracao === 1 && !modeloDoGerador) {
        setErroGeracao(
          "Escolha um modelo aprovado para continuar. Modelo em rascunho ou arquivado não gera documento oficial.",
        );
        return;
      }
      if (passoGeracao === 2 && lacunasGuiadas.length > 0) {
        setErroGeracao(`Falta preencher: ${lacunasGuiadas.join(", ")}. O restante foi mantido.`);
        return;
      }
      setErroGeracao(null);
      setPassoGeracao((passo) => (passo === 1 ? 2 : 3));
      return;
    }
    if (guiadoGeracao && !intencaoGerarGuiadoRef.current) {
      // Envio sem clique explícito em "Gerar documento": não gera.
      return;
    }
    intencaoGerarGuiadoRef.current = false;
    if (guiadoGeracao && !modeloDoGerador) {
      setErroGeracao(
        "Escolha um modelo aprovado para gerar o documento oficial. Modelo em rascunho ou arquivado não gera.",
      );
      setPassoGeracao(1);
      return;
    }
    if (modeloSelecionado && !modeloDoGerador) {
      toast.error(
        "Este modelo não tem versão aprovada utilizável. Aprove o modelo antes de gerar a minuta oficial.",
      );
      return;
    }
    if (
      modeloSelecionado &&
      camposDoModelo.some((campo) => campo.required && !camposComplementares[campo.key]?.trim())
    ) {
      const faltam = lacunasObrigatorias(camposDoModelo, camposComplementares);
      setErroGeracao(`Falta preencher: ${faltam.join(", ")}. O restante foi mantido.`);
      if (guiadoGeracao) setPassoGeracao(2);
      toast.error("Preencha todos os campos obrigatórios do modelo antes de gerar a minuta.");
      return;
    }
    if (modeloDoGerador?.template_type === "term_addendum_renewal" && !contratoGeracao) {
      toast.error("A minuta de prorrogação exige um contrato vinculado.");
      return;
    }
    setSalvandoGerado(true);
    if (
      processoGeracao &&
      !aditivoGeracao &&
      modeloDoGerador?.template_type !== "term_addendum_renewal"
    ) {
      if (!modeloSelecionado) {
        setSalvandoGerado(false);
        toast.error("Selecione um modelo instalado nesta Secretaria.");
        return;
      }
      const contratoSelecionado = contratos.find((item) => item.id === contratoGeracao);
      if (contratoGeracao && contratoSelecionado?.process_id !== processoGeracao) {
        setSalvandoGerado(false);
        toast.error("O contrato selecionado não pertence ao processo escolhido.");
        return;
      }
      const declaredKeys = new Set(
        (modeloDoGerador?.variables_schema as unknown as CampoComplementar[] | undefined)?.map(
          (field) => field.key,
        ) ?? [],
      );
      const overrides = {
        ...Object.fromEntries(
          Object.entries(camposComplementares).filter(
            ([key]) => declaredKeys.has(key) && !valoresAutomaticosGeracao[key]?.trim(),
          ),
        ),
        ...(contratoGeracao ? { contract_id: contratoGeracao } : {}),
      };
      const { error: rpcError } = await db.rpc("generate_document_from_process", {
        p_process_id: processoGeracao,
        p_template_id: modeloSelecionado,
        p_overrides: overrides as Json,
      });
      setSalvandoGerado(false);
      if (rpcError) {
        setErroGeracao(`${rpcError.message} Confira e tente novamente; nada foi apagado.`);
        toast.error(rpcError.message);
        return;
      }
      toast.success("Documento vinculado ao processo e salvo como rascunho.");
    } else {
      const snapshot = previaGeracao.content;
      const contratoSelecionado = contratos.find((item) => item.id === contratoGeracao);
      const aditivoSelecionado = aditivos.find((item) => item.id === aditivoGeracao);
      if (aditivoGeracao && (!aditivoSelecionado || !contratoSelecionado)) {
        setSalvandoGerado(false);
        toast.error("O aditivo selecionado não está mais disponível.");
        return;
      }
      if (aditivoSelecionado && vinculoAditivoIndisponivel) {
        setSalvandoGerado(false);
        toast.error(AMENDMENT_LINK_UNAVAILABLE_MESSAGE);
        return;
      }
      if (aditivoSelecionado && isCancelledAmendment(aditivoSelecionado)) {
        setSalvandoGerado(false);
        toast.error("Aditivo cancelado/descartado não gera minuta nova.");
        return;
      }
      const fornecedorSelecionado = fornecedores.find(
        (item) => item.id === contratoSelecionado?.supplier_id,
      );
      const payloadGerado = {
        tenant_id: selecionado.id,
        process_id: contratoSelecionado?.process_id ?? null,
        contract_id: contratoSelecionado?.id ?? null,
        supplier_id:
          contratoSelecionado?.supplier_id ??
          (fornecedorGeracao === "nenhum" ? null : fornecedorGeracao),
        template_id: modeloSelecionado || null,
        title: tituloGerado.trim(),
        content_snapshot: snapshot,
        status: "draft",
        document_type: modeloDoGerador?.template_type ?? "custom",
        template_version: modeloDoGerador?.version ?? null,
        variables_snapshot: valoresCompletosGeracao as unknown as NonNullable<Json>,
        ...(vinculoAditivoIndisponivel
          ? {}
          : {
              amendment_id: aditivoSelecionado?.id ?? null,
              amendment_snapshot: (aditivoSelecionado && contratoSelecionado
                ? buildAmendmentOriginSnapshot({
                    amendment: aditivoSelecionado,
                    contract: {
                      id: contratoSelecionado.id,
                      number: contratoSelecionado.number,
                      object: contratoSelecionado.object,
                      total_value: contratoSelecionado.total_value,
                      end_date: contratoSelecionado.end_date,
                      manager_name: contratoSelecionado.manager_name,
                      inspector_name: contratoSelecionado.inspector_name,
                      ordinance: contratoSelecionado.ordinance,
                    },
                    supplier: {
                      id: fornecedorSelecionado?.id ?? contratoSelecionado.supplier_id,
                      legal_name: fornecedorSelecionado?.legal_name ?? null,
                      cnpj: fornecedorSelecionado?.cnpj ?? null,
                    },
                    template: {
                      id: modeloDoGerador?.id ?? null,
                      version: modeloDoGerador?.version ?? null,
                    },
                  })
                : {}) as unknown as NonNullable<Json>,
            }),
      };
      let { error: insertError } = await db.from("generated_documents").insert(payloadGerado);
      if (
        insertError &&
        !aditivoSelecionado &&
        isMissingSchemaError(insertError, ["amendment_id", "amendment_snapshot"])
      ) {
        setVinculoAditivoIndisponivel(true);
        const {
          amendment_id: _amendmentId,
          amendment_snapshot: _amendmentSnapshot,
          ...semVinculo
        } = payloadGerado;
        ({ error: insertError } = await db.from("generated_documents").insert(semVinculo));
      }
      setSalvandoGerado(false);
      if (insertError) {
        setErroGeracao(`${insertError.message} Confira e tente novamente; nada foi apagado.`);
        toast.error(
          aditivoSelecionado &&
            isMissingSchemaError(insertError, ["amendment_id", "amendment_snapshot"])
            ? AMENDMENT_LINK_UNAVAILABLE_MESSAGE
            : insertError.message,
        );
        return;
      }
      toast.success("Documento gerado como rascunho.");
    }
    setDialogGerar(false);
    setAba("gerados");
    await carregar();
  }

  async function instalarModeloBase(m: ModeloCatalogo) {
    if (!selecionado || !capacidades.can_manage_templates) return;
    setInstalandoModelo(m.id);
    const { error: installError } = await db.rpc("install_document_template", {
      p_tenant_id: selecionado.id,
      p_catalog_template_id: m.id,
    });
    setInstalandoModelo(null);
    if (installError) {
      toast.error(installError.message);
      return;
    }
    toast.success(
      "Modelo-base instalado em rascunho. Revise, defina dono e base legal e aprove para gerar minutas oficiais.",
    );
    await carregar();
  }

  const contratoDoGerador = contratos.find((contrato) => contrato.id === contratoGeracao) ?? null;
  const aditivoDoGerador = aditivos.find((aditivo) => aditivo.id === aditivoGeracao) ?? null;
  const fornecedorIdDoGerador =
    contratoDoGerador?.supplier_id ?? (fornecedorGeracao === "nenhum" ? null : fornecedorGeracao);
  const fornecedorDoGerador = fornecedores.find(
    (fornecedor) => fornecedor.id === fornecedorIdDoGerador,
  );
  const processoIdDoGerador = contratoDoGerador?.process_id ?? processoGeracao;
  const processoDoGerador =
    processos.find((processo) => processo.id === processoIdDoGerador) ?? null;
  const contextoVariaveisGeracao: DocumentVariableContext = {
    organization: {
      name: selecionado?.nome ?? null,
      municipality: municipioSecretaria || null,
      state: ufSecretaria || null,
      cnpj: cnpjSecretaria || null,
      ibgeCode: codigoIbgeSecretaria || null,
    },
    user: { name: null, email: session?.user.email ?? null },
    supplier: fornecedorDoGerador
      ? {
          legalName: fornecedorDoGerador.legal_name,
          tradeName: fornecedorDoGerador.trade_name,
          cnpj: fornecedorDoGerador.cnpj,
          email: null,
          phone: null,
        }
      : null,
    process: processoDoGerador
      ? {
          number: processoDoGerador.number,
          title: processoDoGerador.title,
          description: processoDoGerador.description,
          modality: processoDoGerador.modality,
          stage: processoDoGerador.stage,
          status: processoDoGerador.status,
          priority: processoDoGerador.priority,
          requestingUnit: processoDoGerador.requesting_unit,
          responsibleName: processoDoGerador.responsible_name,
          estimatedValue: processoDoGerador.estimated_value,
          dueDate: processoDoGerador.due_date,
        }
      : null,
    amendment: aditivoDoGerador
      ? (() => {
          const resumo = amendmentSummary(aditivoDoGerador);
          return {
            number: aditivoDoGerador.number,
            kindLabel: resumo.kindLabel,
            signedAt: aditivoDoGerador.signed_at,
            newEndDate: resumo.newEndDate,
            valueChange: resumo.valueChange,
            notes: aditivoDoGerador.notes,
          };
        })()
      : null,
    contract: contratoDoGerador
      ? {
          number: contratoDoGerador.number,
          object: contratoDoGerador.object,
          modality: contratoDoGerador.modality,
          totalValue: contratoDoGerador.total_value,
          startDate: contratoDoGerador.start_date,
          endDate: contratoDoGerador.end_date,
          managerName: contratoDoGerador.manager_name,
          inspectorName: contratoDoGerador.inspector_name,
          ordinance: contratoDoGerador.ordinance,
        }
      : null,
  };
  const valoresAutomaticosGeracao = buildDocumentVariableValues(contextoVariaveisGeracao);
  const modeloBrutoDoGerador = modelos.find((m) => m.id === modeloSelecionado);
  const modeloDoGerador = modeloBrutoDoGerador ? modeloEfetivo(modeloBrutoDoGerador) : null;
  const schemaCamposGeracao =
    (modeloDoGerador?.variables_schema as unknown as CampoComplementar[] | undefined) ?? [];
  const camposDoModelo = schemaCamposGeracao.filter(
    (campo) =>
      (!processoGeracao || !campo.source?.startsWith("process.")) &&
      !valoresAutomaticosGeracao[campo.key]?.trim(),
  );
  const chavesDeclaradasGeracao = new Set(schemaCamposGeracao.map((campo) => campo.key));
  const overridesGeracao = Object.fromEntries(
    Object.entries(camposComplementares).filter(
      ([key]) => chavesDeclaradasGeracao.has(key) && !valoresAutomaticosGeracao[key]?.trim(),
    ),
  );
  const valoresCompletosGeracao = {
    ...valoresAutomaticosGeracao,
    ...overridesGeracao,
  };
  const previaGeracao = renderDocumentTemplate(conteudoGerado, valoresCompletosGeracao);
  const modelosInstalados = new Set(
    modelos.filter((m) => m.catalog_template_id).map((m) => m.catalog_template_id as string),
  );
  const modelosAtivosCount = useMemo(() => modelos.filter((m) => m.is_active).length, [modelos]);
  const geradosPorModeloCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of geradosVisiveis) {
      if (item.template_id) {
        counts.set(item.template_id, (counts.get(item.template_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [geradosVisiveis]);
  const contagemFluxoModelos = useMemo(() => contarModelosPorFluxo(modelos), [modelos]);
  const modelosFiltradosNaAba = useMemo(
    () =>
      filterAndSortTemplatesForContext(modelos, {
        search: buscaModelo,
        category: categoriaModeloFiltro,
        scope: escopoModeloFiltro,
        status: statusModeloFiltro,
        includeOutOfScope: escopoModeloFiltro === "todos",
      }).filter(
        (m) =>
          fluxoModeloFiltro === "todos" || classificarEtapaFluxoModelo(m) === fluxoModeloFiltro,
      ),
    [
      modelos,
      buscaModelo,
      categoriaModeloFiltro,
      escopoModeloFiltro,
      statusModeloFiltro,
      fluxoModeloFiltro,
    ],
  );
  const escopoGerador: TemplateAvailabilityScope = contratoGeracao
    ? "contratos"
    : processoGeracao
      ? "processos"
      : fornecedorGeracao !== "nenhum"
        ? "fornecedores"
        : "avulso";
  const modelosDisponiveisGerador = useMemo(
    () =>
      filterAndSortTemplatesForContext(modelos, {
        scope: escopoGerador,
        processStage: processoDoGerador?.stage ?? null,
        status: "active",
        includeOutOfScope: mostrarTodosModelosGerador,
        governanceEligibleOnly: true,
      }),
    [modelos, escopoGerador, processoDoGerador?.stage, mostrarTodosModelosGerador],
  );
  const modelosGuiados = modelosAprovadosDaFinalidade(modelos, finalidadeGeracao).filter(
    (modelo) => modeloEfetivo(modelo) !== null,
  );
  const contagemGuiada = Object.fromEntries(
    FINALIDADES_DOCUMENTO.map((finalidade) => [
      finalidade.id,
      modelosAprovadosDaFinalidade(modelos, finalidade.id).filter(
        (modelo) => modeloEfetivo(modelo) !== null,
      ).length,
    ]),
  ) as Record<FinalidadeDocumento, number>;
  const lacunasGuiadas = lacunasObrigatorias(camposDoModelo, camposComplementares);
  const dadosConhecidosGuiados = Object.values(valoresAutomaticosGeracao).filter((valor) =>
    valor?.trim(),
  ).length;
  const paginaDocumentos = useServerPage(
    geradosVisiveis,
    aba === "gerados" && tenantCarregadoId === selecionado?.id ? selecionado?.id : undefined,
    session?.user.id,
    buscaGerado,
    {
      table: "generated_documents",
      status: statusGeradoFiltro,
      processes: selecionado?.enabled_modules["processos"] === true,
      contracts: selecionado?.enabled_modules["contratos"] === true,
      contract: contractFilter,
      excludeIds: showTestData ? [] : particaoGerados.testRecords.map((item) => item.id),
    },
  );

  type DocumentoComFluxo = DocumentoGerado & { fluxo: FluxoDocumento | undefined };
  const detalhesGerados = usePageDetails<DocumentoComFluxo>({
    resource: "generated-documents",
    tenantId: tenantCarregadoId === selecionado?.id ? selecionado?.id : undefined,
    userId: session?.user.id,
    rows: aba === "gerados" ? paginaDocumentos.rows : [],
    selected: documentoParam ? gerados.find((row) => row.id === documentoParam) : undefined,
    read: async (tenant, ids, signal) => {
      const [documents, workflows] = await Promise.all([
        db
          .from("generated_documents")
          .select(
            "id,tenant_id,title,document_type,status,content_snapshot,contract_id,process_id,supplier_id,template_id,template_version,template_title_snapshot,template_legal_basis,template_approved_at,template_approved_by,template_owner_user_id,created_at,created_by,updated_at,updated_by,signed_at,signed_by,signed_name,signed_email,signature_statement,signed_content_sha256,signed_pdf_storage_path,signed_pdf_sha256,signed_pdf_size,signed_pdf_mime_type,govbr_certificate_serial,govbr_signature_status,govbr_signed_at,govbr_signer_cpf_masked,amendment_id,amendment_snapshot" as never,
          )
          .eq("tenant_id", tenant)
          .in("id", ids)
          .abortSignal(signal),
        db
          .rpc("list_generated_document_workflows", { p_tenant_id: tenant })
          .in("document_id", ids)
          .abortSignal(signal),
      ]);
      let documentRows = documents.data as unknown as DocumentoGerado[] | null;
      if (documents.error) {
        if (
          !isMissingSchemaError(documents.error, [
            "amendment_id",
            "amendment_snapshot",
            "template_title_snapshot",
          ])
        )
          throw documents.error;
        // Degrada por partes: sem o snapshot da Fase 6, mantém o vínculo
        // de aditivo; sem o vínculo, mantém o restante da leitura.
        const semSnapshot = await db
          .from("generated_documents")
          .select(
            "id,tenant_id,title,document_type,status,content_snapshot,contract_id,process_id,supplier_id,template_id,template_version,created_at,created_by,updated_at,updated_by,signed_at,signed_by,signed_name,signed_email,signature_statement,signed_content_sha256,signed_pdf_storage_path,signed_pdf_sha256,signed_pdf_size,signed_pdf_mime_type,govbr_certificate_serial,govbr_signature_status,govbr_signed_at,govbr_signer_cpf_masked,amendment_id,amendment_snapshot",
          )
          .eq("tenant_id", tenant)
          .in("id", ids)
          .abortSignal(signal);
        if (!semSnapshot.error) {
          documentRows = semSnapshot.data.map((row): DocumentoGerado => ({
            ...row,
            template_title_snapshot: null,
            template_legal_basis: null,
            template_approved_at: null,
            template_approved_by: null,
            template_owner_user_id: null,
          }));
        } else {
          if (!isMissingSchemaError(semSnapshot.error, ["amendment_id", "amendment_snapshot"]))
            throw semSnapshot.error;
          setVinculoAditivoIndisponivel(true);
          const retry = await db
            .from("generated_documents")
            .select(
              "id,tenant_id,title,document_type,status,content_snapshot,contract_id,process_id,supplier_id,template_id,template_version,created_at,created_by,updated_at,updated_by,signed_at,signed_by,signed_name,signed_email,signature_statement,signed_content_sha256,signed_pdf_storage_path,signed_pdf_sha256,signed_pdf_size,signed_pdf_mime_type,govbr_certificate_serial,govbr_signature_status,govbr_signed_at,govbr_signer_cpf_masked",
            )
            .eq("tenant_id", tenant)
            .in("id", ids)
            .abortSignal(signal);
          if (retry.error) throw retry.error;
          documentRows = retry.data.map((row): DocumentoGerado => ({
            ...row,
            amendment_id: null,
            amendment_snapshot: {},
            template_title_snapshot: null,
            template_legal_basis: null,
            template_approved_at: null,
            template_approved_by: null,
            template_owner_user_id: null,
          }));
        }
      }
      if (workflows.error) throw workflows.error;
      const byId = new Map(workflows.data.map((row) => [row.document_id, row]));
      return {
        data: (documentRows ?? []).map((row) => ({ ...row, fluxo: byId.get(row.id) })),
        error: null,
      };
    },
  });
  const documentosVisiveis = paginaDocumentos.rows.flatMap(({ id }) => {
    const registro = detalhesGerados.data?.get(id);
    return registro ? [registro] : [];
  });

  const previaEditorResultado = useMemo(() => {
    if (!dialogModelo) return null;
    const context = buildSamplePreviewContext({
      tenantName: selecionado?.nome ?? null,
      municipality: municipioSecretaria || null,
      state: ufSecretaria || null,
      cnpj: cnpjSecretaria || null,
      ibgeCode: codigoIbgeSecretaria || null,
      userEmail: session?.user.email ?? null,
    });
    return renderTemplateSamplePreview({ content: conteudoModelo || "", context });
  }, [
    dialogModelo,
    conteudoModelo,
    selecionado?.nome,
    municipioSecretaria,
    ufSecretaria,
    cnpjSecretaria,
    codigoIbgeSecretaria,
    session?.user.email,
  ]);

  const previaModalResultado = useMemo(() => {
    if (!modeloPrevia) return null;
    const proc =
      previaModo === "real" && previaProcessoId
        ? (processos.find((item) => item.id === previaProcessoId) ?? null)
        : null;
    const cont =
      previaModo === "real" && previaContratoId
        ? (contratos.find((item) => item.id === previaContratoId) ?? null)
        : null;
    const fornId = cont?.supplier_id ?? (previaModo === "real" ? previaFornecedorId : "");
    const forn = fornId ? (fornecedorPorId.get(fornId) ?? null) : null;

    const context = buildSamplePreviewContext({
      tenantName: selecionado?.nome ?? null,
      municipality: municipioSecretaria || null,
      state: ufSecretaria || null,
      cnpj: cnpjSecretaria || null,
      ibgeCode: codigoIbgeSecretaria || null,
      userEmail: session?.user.email ?? null,
      ...(previaModo === "real"
        ? {
            overrideContext: {
              process: proc
                ? {
                    number: proc.number,
                    title: proc.title,
                    description: proc.description,
                    modality: proc.modality,
                    stage: proc.stage,
                    status: proc.status,
                    priority: proc.priority,
                    requestingUnit: proc.requesting_unit,
                    responsibleName: proc.responsible_name,
                    estimatedValue: proc.estimated_value,
                    dueDate: proc.due_date,
                  }
                : null,
              contract: cont
                ? {
                    number: cont.number,
                    object: cont.object,
                    modality: cont.modality,
                    totalValue: cont.total_value,
                    startDate: cont.start_date,
                    endDate: cont.end_date,
                    managerName: cont.manager_name,
                    inspectorName: cont.inspector_name,
                    ordinance: cont.ordinance,
                  }
                : null,
              supplier: forn
                ? {
                    legalName: forn.legal_name,
                    tradeName: forn.trade_name,
                    cnpj: forn.cnpj,
                    email: null,
                    phone: null,
                  }
                : null,
            },
          }
        : {}),
    });

    return renderTemplateSamplePreview({ content: modeloPrevia.content, context });
  }, [
    modeloPrevia,
    previaModo,
    previaProcessoId,
    previaContratoId,
    previaFornecedorId,
    processos,
    contratos,
    fornecedorPorId,
    selecionado?.nome,
    municipioSecretaria,
    ufSecretaria,
    cnpjSecretaria,
    codigoIbgeSecretaria,
    session?.user.email,
  ]);

  function abrirEdicaoGerado(documento: DocumentoGerado) {
    setDocumentoGeradoEditando(documento);
    setTituloEdicaoGerado(documento.title);
    setConteudoEdicaoGerado(documento.content_snapshot);
  }

  async function baixarRascunho(
    documento: DocumentoGerado,
    formato: "docx" | "pdf",
    retornarBytes = false,
  ): Promise<Uint8Array | null> {
    if (
      !selecionado ||
      documento.tenant_id !== selecionado.id ||
      !["draft", "signed"].includes(documento.status) ||
      baixandoRascunhoId
    )
      return null;
    const tenantId = selecionado.id;
    setBaixandoRascunhoId(documento.id);
    try {
      if (documento.status === "signed") {
        if (
          formato !== "pdf" ||
          !documento.signed_pdf_storage_path ||
          !documento.signed_pdf_sha256
        ) {
          toast.error(
            "Este documento não possui PDF final imutável associado à assinatura. Não é possível apresentar uma cópia regenerada como arquivo assinado.",
          );
          return null;
        }
        const signedPdf = await downloadBlob({
          storagePath: documento.signed_pdf_storage_path,
          tenantId: selecionado.id,
          fallbackToLegacyOnMissing: true,
        });
        if (tenantIdRef.current !== tenantId) return null;
        const bytes = new Uint8Array(await signedPdf.arrayBuffer());
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        const actualHash = [...new Uint8Array(digest)]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("");
        if (actualHash !== documento.signed_pdf_sha256) {
          toast.error(
            "Falha na verificação de integridade: o SHA-256 do PDF não corresponde ao registro de assinatura. O download foi bloqueado.",
          );
          return null;
        }
        const url = URL.createObjectURL(signedPdf);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${documento.title.replace(/[^a-zA-Z0-9._-]+/gu, "-")}-assinado.pdf`;
        link.hidden = true;
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
        toast.success("Integridade do PDF assinado confirmada por SHA-256.");
        return null;
      }
      const { data: snapshots, error: snapshotError } = await db
        .from("generated_documents")
        .select("process_snapshot,variables_snapshot,updated_at,status")
        .eq("tenant_id", tenantId)
        .eq("id", documento.id)
        .maybeSingle();
      if (tenantIdRef.current !== tenantId) return null;
      if (snapshotError) throw snapshotError;
      if (
        !snapshots ||
        snapshots.updated_at !== documento.updated_at ||
        snapshots.status !== documento.status
      ) {
        toast.error("O documento foi alterado. Atualize a lista antes de exportar.");
        await carregar();
        return null;
      }
      const { assertPdfCompatible, buildDocxFromText, docxToModel, generateDocx, renderPdf } =
        await import("@/lib/docx-engine");
      const { carregarTimbradoSecretaria } = await import("@/lib/document-branding");
      const branding = await carregarTimbradoSecretaria(selecionado.id, selecionado.nome);
      if (!branding.footerText.trim()) {
        branding.footerText =
          documento.status === "signed"
            ? "Documento assinado eletronicamente"
            : "Rascunho para revisão";
      }
      let template: ArrayBuffer | Uint8Array = await buildDocxFromText(
        documento.status === "signed"
          ? documento.content_snapshot +
              "\n\nASSINATURA ELETRÔNICA SIMPLES\n" +
              [
                documento.signed_name,
                documento.signed_email,
                documento.signed_at,
                documento.signature_statement,
                "Documento: " + documento.id,
              ]
                .filter(Boolean)
                .join("\n")
          : documento.content_snapshot,
        documento.title,
        snapshots.process_snapshot &&
          typeof snapshots.process_snapshot === "object" &&
          !Array.isArray(snapshots.process_snapshot) &&
          snapshots.process_snapshot["document_kind"] === "price_map"
          ? "landscape"
          : "portrait",
      );
      let values: Record<string, string> = {};
      let originalUsado = false;
      if (documento.template_id && documento.template_version) {
        const [{ data: source, error: sourceError }, { data: version, error: versionError }] =
          await Promise.all([
            db
              .from("document_template_sources")
              .select("storage_path")
              .eq("tenant_id", selecionado.id)
              .eq("template_id", documento.template_id)
              .eq("version", documento.template_version)
              .maybeSingle(),
            db
              .from("document_template_versions")
              .select("content")
              .eq("tenant_id", selecionado.id)
              .eq("template_id", documento.template_id)
              .eq("version", documento.template_version)
              .maybeSingle(),
          ]);
        if (versionError) throw versionError;
        if (sourceError && !isMissingDocumentTemplateSourcesTable(sourceError)) {
          throw sourceError;
        }
        if (!sourceError && source && version) {
          const snapshotValues = valuesForUneditedSource(
            version.content,
            documento.content_snapshot,
            snapshots.variables_snapshot,
          );
          if (snapshotValues) {
            const original = await downloadBlob({
              storagePath: source.storage_path,
              tenantId: selecionado.id,
              storageProvider: "supabase_storage",
            });
            template = await original.arrayBuffer();
            values = snapshotValues;
            originalUsado = true;
          }
        }
      }
      const generated = await generateDocx({
        template,
        values,
        items: [],
        branding,
      });
      const bytes =
        formato === "docx"
          ? generated.bytes
          : await (async () => {
              assertPdfCompatible(generated.warnings);
              const preservarConfiguracaoOriginal = !generated.brandingApplied;
              const pdfBranding = preservarConfiguracaoOriginal
                ? {
                    ...branding,
                    headerTitle: "",
                    headerSubtitle: "",
                    logoBase64: null,
                    logoMime: null,
                    footerText: "",
                  }
                : branding;
              return renderPdf(await docxToModel(generated.bytes), {
                branding: pdfBranding,
                title: documento.title,
                useTemplatePageSetup: preservarConfiguracaoOriginal,
                useTemplatePageSize: true,
              });
            })();
      if (tenantIdRef.current !== tenantId) return null;
      if (retornarBytes) return new Uint8Array(bytes);
      const mimeType =
        formato === "docx"
          ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          : "application/pdf";
      const fileName =
        documento.title
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/gu, "")
          .replace(/[^a-zA-Z0-9._-]+/gu, "-")
          .replace(/^-+|-+$/gu, "")
          .slice(0, 80) || "documento";
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeType }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${fileName}-${documento.status === "signed" ? "assinado" : "rascunho"}.${formato}`;
      link.hidden = true;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      if (generated.pending.length) {
        toast.warning("O rascunho contém campos pendentes. Revise o arquivo antes de usá-lo.");
      }
      if (documento.template_id && !originalUsado) {
        toast.info(
          (formato === "docx" ? "Word" : "PDF") +
            " criado a partir do texto revisado; a formatação do DOCX original não está vinculada a este rascunho.",
        );
      }
      return null;
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível exportar o documento.",
      );
      return null;
    } finally {
      if (tenantIdRef.current === tenantId) setBaixandoRascunhoId(null);
    }
  }

  async function salvarEdicaoGerado(event: FormEvent) {
    event.preventDefault();
    if (!selecionado || !documentoGeradoEditando || !capacidades.can_update || salvandoEdicaoGerado)
      return;
    if (tituloEdicaoGerado.trim().length < 2 || !conteudoEdicaoGerado.trim()) {
      toast.error("Informe título e conteúdo do documento.");
      return;
    }
    setSalvandoEdicaoGerado(true);
    const { error } = await db
      .from("generated_documents")
      .update({
        title: tituloEdicaoGerado.trim(),
        content_snapshot: conteudoEdicaoGerado,
      })
      .eq("id", documentoGeradoEditando.id)
      .eq("tenant_id", selecionado.id);
    setSalvandoEdicaoGerado(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setDocumentoGeradoEditando(null);
    toast.success("Rascunho atualizado. O histórico de aprovação anterior foi preservado.");
    await carregar();
  }

  async function tramitarDocumento(d: DocumentoGerado, action: "submit" | "approve" | "reject") {
    if (!selecionado) return;
    const comment =
      action === "reject" ? window.prompt("Informe o motivo da devolução para correção:") : null;
    if (action === "reject" && (!comment || comment.trim().length < 5)) {
      if (comment !== null) toast.error("Informe um motivo com pelo menos 5 caracteres.");
      return;
    }
    const { data, error } = await db.rpc("transition_generated_document_workflow", {
      p_tenant_id: selecionado.id,
      p_document_id: d.id,
      p_action: action,
      ...(comment?.trim() ? { p_comment: comment.trim() } : {}),
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    const labels: Record<string, string> = {
      pending_approval: "Documento enviado para aprovação.",
      approved: "Documento aprovado.",
      rejected: "Documento devolvido para correção.",
    };
    toast.success(labels[String(data)] ?? "Tramitação registrada.");
    await carregar();
  }

  async function assinarDocumento(d: DocumentoGerado) {
    if (
      !selecionado ||
      !session?.user?.id ||
      !capacidades.can_sign ||
      detalhesGerados.data?.get(d.id)?.fluxo?.status !== "approved" ||
      d.status !== "draft" ||
      baixandoRascunhoId
    )
      return;
    const confirmou = window.confirm(
      "Confirma a assinatura eletrônica simples? O Primus vai gerar o PDF final com uma folha de identificação do assinante, arquivá-lo sem sobrescrita, conferir o arquivo no servidor e registrar o SHA-256 vinculado à sua conta. Esta assinatura não é qualificada ICP-Brasil.",
    );
    if (!confirmou) return;

    let storagePath: string | null = null;
    let uploaded = false;
    try {
      const pdfBytes = await baixarRascunho(d, "pdf", true);
      if (!pdfBytes) return;

      const [{ data: signerProfile }, { PDFDocument, StandardFonts, rgb }] = await Promise.all([
        db.from("profiles").select("full_name").eq("id", session.user.id).maybeSingle(),
        import("pdf-lib"),
      ]);
      const signerName = signerProfile?.full_name?.trim() || "Usuário autenticado";
      const signerEmail = session.user.email ?? "Não informado";

      // Append an audit page without changing the source document's original
      // pages or template layout. The server hashes this complete final PDF.
      const finalPdf = await PDFDocument.load(pdfBytes);
      finalPdf.setTitle(d.title);
      finalPdf.setAuthor(signerName);
      finalPdf.setSubject("Registro de assinatura eletrônica simples");
      finalPdf.setCreator("Primus — Gestão de Documentos");
      const page = finalPdf.addPage([595.28, 841.89]);
      const regular = await finalPdf.embedFont(StandardFonts.Helvetica);
      const bold = await finalPdf.embedFont(StandardFonts.HelveticaBold);
      const ink = rgb(0.12, 0.17, 0.25);
      const muted = rgb(0.32, 0.38, 0.46);
      const left = 48;
      const contentWidth = 499;
      let y = 770;

      page.drawText("REGISTRO DE ASSINATURA ELETRÔNICA SIMPLES", {
        x: left,
        y,
        size: 13,
        font: bold,
        color: ink,
      });
      y -= 26;
      page.drawLine({
        start: { x: left, y },
        end: { x: left + contentWidth, y },
        thickness: 1,
        color: muted,
      });
      y -= 32;

      const paragraphs = [
        `Documento: ${d.title}`,
        `Identificador do documento: ${d.id}`,
        `Secretaria: ${selecionado.nome}`,
        `Assinante: ${signerName}`,
        `Conta autenticada: ${signerEmail}`,
        "Declaração: o usuário identificado acima confirmou a assinatura eletrônica simples deste documento no sistema.",
        "Integridade: o arquivo PDF completo, incluindo esta folha, é identificado por um hash SHA-256 calculado no servidor e vinculado ao registro imutável de assinatura.",
        "Data e hora oficiais, identificação da conta, hash do arquivo e histórico de aprovação ficam registrados na trilha de auditoria do sistema.",
        "Natureza da assinatura: modalidade eletrônica simples. Este registro não equivale a uma assinatura eletrônica qualificada ICP-Brasil nem representa, por si só, certificação digital.",
      ];

      for (const paragraph of paragraphs) {
        const words = paragraph.split(/\s+/);
        let line = "";
        for (const word of words) {
          const candidate = line ? `${line} ${word}` : word;
          if (regular.widthOfTextAtSize(candidate, 10) > contentWidth && line) {
            page.drawText(line, { x: left, y, size: 10, font: regular, color: ink });
            y -= 16;
            line = word;
          } else {
            line = candidate;
          }
        }
        if (line) {
          page.drawText(line, { x: left, y, size: 10, font: regular, color: ink });
          y -= 16;
        }
        y -= 12;
      }

      page.drawLine({
        start: { x: left, y: 84 },
        end: { x: left + contentWidth, y: 84 },
        thickness: 0.5,
        color: muted,
      });
      page.drawText("Primus · Registro eletrônico e trilha de auditoria", {
        x: left,
        y: 64,
        size: 8,
        font: regular,
        color: muted,
      });

      const finalPdfBytes = await finalPdf.save();
      storagePath = `${selecionado.id}/generated-documents/${d.id}/${crypto.randomUUID()}.pdf`;
      const pdfBuffer = new ArrayBuffer(finalPdfBytes.byteLength);
      new Uint8Array(pdfBuffer).set(finalPdfBytes);
      const pdfBlob = new Blob([pdfBuffer], { type: "application/pdf" });
      const { error: uploadError } = await db.storage
        .from("gfs-private-documents")
        .upload(storagePath, pdfBlob, { contentType: "application/pdf", upsert: false });
      if (uploadError) throw uploadError;
      uploaded = true;

      const { data, error } = await db.functions.invoke("sign-generated-document", {
        body: {
          tenantId: selecionado.id,
          documentId: d.id,
          storagePath,
        },
      });
      if (error || !data?.success) {
        await db.storage.from("gfs-private-documents").remove([storagePath]);
        uploaded = false;
        throw new Error(
          error?.message ?? data?.error ?? "Não foi possível validar e registrar a assinatura.",
        );
      }

      uploaded = false;
      toast.success(`Assinatura registrada. SHA-256 do PDF: ${String(data.sha256).slice(0, 16)}…`);
      await carregar();
    } catch (error) {
      if (uploaded && storagePath) {
        await db.storage.from("gfs-private-documents").remove([storagePath]);
      }
      const { data: latestDocument } = await db
        .from("generated_documents")
        .select("status,signed_pdf_sha256")
        .eq("id", d.id)
        .eq("tenant_id", selecionado.id)
        .maybeSingle();
      if (latestDocument?.status === "signed" && latestDocument.signed_pdf_sha256) {
        toast.success("A assinatura foi concluída e o PDF final está arquivado.");
        await carregar();
        return;
      }
      toast.error(
        error instanceof Error ? error.message : "Não foi possível concluir a assinatura.",
      );
    }
  }
  async function cancelarGerado(d: DocumentoGerado) {
    if (!selecionado || d.status === "signed" || d.status === "cancelled") return;
    const confirmou = window.confirm(
      "Confirma o cancelamento deste documento? O conteúdo e o histórico de aprovação serão preservados.",
    );
    if (!confirmou) return;
    const { error } = await db.rpc("cancel_generated_document_workflow", {
      p_tenant_id: selecionado.id,
      p_document_id: d.id,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Documento cancelado e fluxo encerrado.");
    await carregar();
  }

  useEffect(() => {
    if (loading || !selecionado?.id || tenantCarregadoId !== selecionado.id) return;
    if (!documentoParam) {
      documentoParamRef.current = null;
      return;
    }
    const documentoId = documentoParam;
    if (documentoParamRef.current === documentoId) return;
    const gerado = gerados.some((item) => item.id === documentoId);
    if (
      particaoGerados.testRecords.some((item) => item.id === documentoId) ||
      particaoDocumentos.testRecords.some((item) => item.id === documentoId)
    ) {
      setShowTestData(true);
    }
    if (!gerado && !documentos.some((item) => item.id === documentoId)) {
      toast.error("O documento solicitado não está disponível nesta Secretaria.");
    } else {
      setAba(gerado ? "gerados" : "vencimentos");
      if (gerado) {
        const registro = detalhesGerados.data?.get(documentoId);
        if (!registro) return;
        setDocumentoVisualizando(registro);
      }
      window.requestAnimationFrame(() => {
        document
          .getElementById(`${gerado ? "gerado" : "documento"}-${documentoId}`)
          ?.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
      });
    }
    documentoParamRef.current = documentoId;
    void navigateShortcut({
      search: (previous) => ({ ...previous, documento: undefined }),
      replace: true,
    });
  }, [
    loading,
    selecionado?.id,
    tenantCarregadoId,
    documentos,
    gerados,
    documentoParam,
    detalhesGerados.data,
    navigateShortcut,
    particaoDocumentos.testRecords,
    particaoGerados.testRecords,
    setShowTestData,
  ]);

  if (!selecionado)
    return (
      <Alert>
        <AlertTitle>Selecione uma Secretaria</AlertTitle>
        <AlertDescription>
          Documentos, modelos e alertas pertencem à Secretaria selecionada.
        </AlertDescription>
      </Alert>
    );
  if (loading || tenantCarregadoId !== selecionado.id)
    return (
      <div className="flex h-40 items-center justify-center" role="status" aria-live="polite">
        <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
        <span className="sr-only">Carregando documentos da Secretaria selecionada…</span>
      </div>
    );

  if (erro)
    return (
      <Alert variant="destructive">
        <AlertTitle>Erro ao carregar documentos</AlertTitle>
        <AlertDescription>{erro}</AlertDescription>
      </Alert>
    );

  if (!capacidades.can_view)
    return (
      <Alert>
        <ShieldCheck className="h-4 w-4" />
        <AlertTitle>Acesso não autorizado</AlertTitle>
        <AlertDescription>
          Seu perfil não possui permissão para consultar documentos nesta Secretaria.
        </AlertDescription>
      </Alert>
    );

  return (
    <div className="space-y-6">
      <div className="print:hidden flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="primus-module-title">Documentos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Certidões, contratos, modelos e documentos gerados — {selecionado.nome}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {moduloModelosAtivo && capacidades.can_manage_templates && (
            <Button variant="outline" onClick={iniciarNovoModelo}>
              <Plus className="h-4 w-4" /> Novo modelo
            </Button>
          )}
          {capacidades.can_create && (
            <Button variant="outline" onClick={() => abrirNovoDocumento(supplierFilter)}>
              <FilePlus2 className="h-4 w-4" /> Registrar documento
            </Button>
          )}
          {podeGerarDocumento && (
            <Button onClick={() => iniciarGeracao()}>
              <FileText className="h-4 w-4" /> Gerar documento
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <div
          className="space-y-6"
          aria-busy="true"
          aria-label="Carregando documentos da Secretaria"
        >
          <div className="grid gap-4 sm:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-28 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-11 w-full max-w-md rounded-xl" />
          <Skeleton className="h-72 w-full rounded-2xl" />
        </div>
      ) : (
        <>
          <TestDataVisibilityToggle
            showTestData={showTestData}
            onShowTestDataChange={setShowTestData}
            hiddenCount={registrosTesteOcultos}
            className="print:hidden"
          />
          <Tabs value={aba} onValueChange={setAba} className="print:hidden">
            <TabsList className="h-auto flex-wrap">
              <TabsTrigger value="vencimentos">
                Vencimentos (
                <CounterValue
                  value={documentosFornecedorVisiveis.length}
                  loading={loading}
                  error={!!erro}
                />
                )
              </TabsTrigger>
              {moduloModelosAtivo && (
                <TabsTrigger value="modelos">
                  Modelos (
                  <CounterValue value={modelosAtivosCount} loading={loading} error={!!erro} />
                  {!loading && modelos.length > modelosAtivosCount ? ` / ${modelos.length}` : ""})
                </TabsTrigger>
              )}
              <TabsTrigger value="gerados">
                Gerados (
                <CounterValue value={geradosVisiveis.length} loading={loading} error={!!erro} />)
              </TabsTrigger>
              <TabsTrigger value="dossies">
                Dossiês &amp; Peças (
                <CounterValue value={itensDossies.length} loading={loading} error={!!erro} />)
              </TabsTrigger>
              {moduloModelosAtivo && capacidades.can_manage_templates && (
                <TabsTrigger value="biblioteca">
                  Biblioteca-base (
                  <CounterValue value={catalogo.length} loading={loading} error={!!erro} />)
                </TabsTrigger>
              )}
            </TabsList>
            <TabsContent value="vencimentos" className="mt-4 space-y-4">
              <DocumentExpiryCockpit
                documentosFornecedor={documentosFornecedorVisiveis}
                contratos={contratosVisiveis}
                fornecedores={fornecedoresVisiveis}
                busca={buscaVencimento}
                onFocarDocumento={(docId) => {
                  const el = document.getElementById(`documento-${docId}`);
                  el?.scrollIntoView({ behavior: "smooth", block: "center" });
                }}
              />
              <SupplierComplianceSheet
                fornecedores={fornecedoresVisiveis}
                documentosFornecedor={documentosFornecedorVisiveis}
                busca={buscaVencimento}
                onFiltrarFornecedor={(supId) => setSupplierFilter(supId)}
              />
              {supplierFilter && (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium">
                    Documentos de {fornecedorPorId.get(supplierFilter)?.legal_name}
                  </p>
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/fornecedores" search={{ fornecedor: supplierFilter, ficha: 1 }}>
                      Voltar à ficha do fornecedor
                    </Link>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setSupplierFilter("")}>
                    Ver todos os fornecedores
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-9"
                      data-page-search=""
                      aria-keyshortcuts="Control+/ Meta+/"
                      aria-label="Pesquisar documentos e fornecedores"
                      placeholder="Buscar documento, fornecedor ou arquivo"
                      value={buscaVencimento}
                      onChange={(e) => setBuscaVencimento(e.target.value)}
                    />
                  </div>
                  <Select
                    value={situacaoVencimentoFiltro}
                    onValueChange={(value) =>
                      setSituacaoVencimentoFiltro(value as typeof situacaoVencimentoFiltro)
                    }
                  >
                    <SelectTrigger className="w-[185px]" aria-label="Filtrar por situação">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todas as situações</SelectItem>
                      <SelectItem value="vencidos">Vencidos ({vencidos})</SelectItem>
                      <SelectItem value="30dias">Vencem em até 30d ({proximos})</SelectItem>
                      <SelectItem value="em_dia">Em dia</SelectItem>
                      <SelectItem value="sem_vencimento">Sem vencimento</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={tipoVencimentoFiltro} onValueChange={setTipoVencimentoFiltro}>
                    <SelectTrigger className="w-[180px]" aria-label="Filtrar por tipo documental">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos os tipos</SelectItem>
                      {TIPOS.map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {podeExportarRelatorio && (
                  <ReportExportActions
                    title="Documentos e Controle de Vencimentos"
                    filename={`documentos-vencimentos-${new Date().toISOString().slice(0, 10)}`}
                    columns={colunasVencimentos}
                    rows={visibleDocuments}
                  />
                )}
              </div>
              <div className="overflow-hidden rounded-lg border bg-card">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 text-left">
                      <tr>
                        <th className="p-3 font-medium">Documento</th>
                        <th className="p-3 font-medium">Fornecedor</th>
                        <th className="p-3 font-medium">Emissão</th>
                        <th className="p-3 font-medium">Vencimento</th>
                        <th className="p-3 font-medium">Situação</th>
                        <th className="p-3 text-right font-medium">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleDocuments.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-8">
                            <EmptyState
                              icon={FileText}
                              title="Nenhum documento encontrado"
                              description="Nenhum documento de fornecedor registrado ou compatível com os filtros atuais."
                            />
                          </td>
                        </tr>
                      ) : (
                        visibleDocuments.map((d) => {
                          const f = fornecedorPorId.get(d.supplier_id);
                          const status = situacaoVencimento(d.expires_at);
                          const safeExternalUrl = d.external_url
                            ? normalizeExternalDocumentUrl(d.external_url)
                            : null;
                          return (
                            <tr key={d.id} id={`documento-${d.id}`} className="border-t">
                              <td className="p-3">
                                <p className="font-medium">{d.title}</p>
                                <p className="text-xs text-muted-foreground">
                                  {TIPOS.find(([v]) => v === d.document_type)?.[1] ??
                                    d.document_type}
                                  {isPrivateStoredProvider(d.storage_provider) && d.file_name
                                    ? ` · Arquivo privado: ${d.file_name}`
                                    : ""}
                                </p>
                              </td>
                              <td className="p-3">
                                {f?.trade_name || f?.legal_name || "Fornecedor"}
                              </td>
                              <td className="p-3">{dataLocal(d.issue_date)}</td>
                              <td className="p-3">{dataLocal(d.expires_at)}</td>
                              <td className="p-3">
                                <Badge variant={status.variant}>{status.label}</Badge>
                              </td>
                              <td className="p-3">
                                <div className="flex justify-end gap-1">
                                  <RecordAiAction
                                    feature="supplier_documents"
                                    id={d.supplier_id}
                                    name={d.title}
                                  />
                                  {isPrivateStoredProvider(d.storage_provider) &&
                                    d.storage_path && (
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        onClick={() => void abrirArquivoPrivado(d)}
                                        aria-label="Baixar arquivo privado"
                                      >
                                        <Download className="h-4 w-4" />
                                      </Button>
                                    )}
                                  {safeExternalUrl && (
                                    <Button size="icon" variant="ghost" asChild>
                                      <a
                                        href={safeExternalUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        aria-label="Abrir documento"
                                      >
                                        <ExternalLink className="h-4 w-4" />
                                      </a>
                                    </Button>
                                  )}
                                  {podeGerarDocumento &&
                                    (status.label === "Vencido" ||
                                      status.variant === "secondary") && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => {
                                          iniciarGeracao("", d.supplier_id);
                                          const notifModel = modelos.find(
                                            (mod) =>
                                              podeGerarComModelo(mod) &&
                                              mod.template_type === "notificacao",
                                          );
                                          const notifEfetivo = notifModel
                                            ? modeloEfetivo(notifModel)
                                            : null;
                                          if (notifModel && notifEfetivo) {
                                            setModeloSelecionado(notifModel.id);
                                            setTituloGerado(
                                              `Notificação de vencimento — ${d.title}`.slice(
                                                0,
                                                180,
                                              ),
                                            );
                                            setConteudoGerado(notifEfetivo.content);
                                          } else {
                                            setTituloGerado(
                                              `Solicitação de renovação — ${d.title}`.slice(0, 180),
                                            );
                                            setConteudoGerado(
                                              `Prezado fornecedor {{fornecedor}} (CNPJ {{cnpj}}),\n\nSolicitamos o envio atualizado do documento "${d.title}" (${TIPOS.find(([v]) => v === d.document_type)?.[1] ?? d.document_type}), com vencimento registrado em ${dataLocal(d.expires_at)}, visando manter a regularidade fiscal e cadastral junto à {{secretaria}}.\n\nAtenciosamente,\n{{usuario}}\n{{secretaria}}`,
                                            );
                                          }
                                        }}
                                        title="Gerar notificação de renovação para este fornecedor"
                                      >
                                        <Sparkles className="h-3.5 w-3.5" /> Cobrar renovação
                                      </Button>
                                    )}
                                  {capacidades.can_update && (
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      onClick={() => abrirEdicaoDocumento(d)}
                                      aria-label="Editar documento"
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                  )}
                                  {capacidades.can_update && (
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      onClick={() => setDocumentoArquivando(d)}
                                      aria-label="Arquivar documento"
                                    >
                                      <X className="h-4 w-4" />
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Os avisos de vencimento são calculados pelo prazo informado. As listas consultam
                todas as páginas disponíveis; os arquivos permanecem no endereço externo informado
                até a integração OAuth e sincronização automática com o Drive.
              </p>
            </TabsContent>
            {moduloModelosAtivo && (
              <TabsContent value="modelos" className="mt-4 space-y-4">
                <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Central de Minutas pelo Fluxo da Contratação (Lei nº 14.133/2021)
                    </p>
                    {fluxoModeloFiltro !== "todos" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-xs"
                        onClick={() => setFluxoModeloFiltro("todos")}
                      >
                        Ver todas as fases
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={fluxoModeloFiltro === "todos" ? "default" : "outline"}
                      className="h-7 px-2.5 text-xs"
                      onClick={() => setFluxoModeloFiltro("todos")}
                    >
                      Todas as etapas ({modelosAtivosCount})
                    </Button>
                    {ETAPAS_FLUXO_CONTRATACAO.map((etapa) => (
                      <Button
                        key={etapa.id}
                        type="button"
                        size="sm"
                        variant={fluxoModeloFiltro === etapa.id ? "default" : "outline"}
                        className="h-7 px-2.5 text-xs"
                        title={etapa.descricao}
                        onClick={() =>
                          setFluxoModeloFiltro((curr) => (curr === etapa.id ? "todos" : etapa.id))
                        }
                      >
                        {etapa.rotulo} ({contagemFluxoModelos[etapa.id]})
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-9"
                      data-page-search=""
                      aria-keyshortcuts="Control+/ Meta+/"
                      aria-label="Pesquisar modelos de documentos"
                      placeholder="Buscar por nome, descrição ou base normativa"
                      value={buscaModelo}
                      onChange={(e) => setBuscaModelo(e.target.value)}
                    />
                  </div>
                  <Select value={categoriaModeloFiltro} onValueChange={setCategoriaModeloFiltro}>
                    <SelectTrigger className="w-[190px]" aria-label="Filtrar por categoria">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todas">Todas as categorias</SelectItem>
                      {TEMPLATE_CATEGORY_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={escopoModeloFiltro}
                    onValueChange={(value) =>
                      setEscopoModeloFiltro(value as TemplateAvailabilityScope | "todos")
                    }
                  >
                    <SelectTrigger className="w-[205px]" aria-label="Filtrar por onde usar">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos os fluxos de uso</SelectItem>
                      {TEMPLATE_AVAILABILITY_SCOPES.map((scope) => (
                        <SelectItem key={scope.id} value={scope.id}>
                          {scope.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={statusModeloFiltro}
                    onValueChange={(value) =>
                      setStatusModeloFiltro(value as "active" | "inactive" | "all")
                    }
                  >
                    <SelectTrigger className="w-[140px]" aria-label="Filtrar por status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Somente ativos</SelectItem>
                      <SelectItem value="inactive">Inativos</SelectItem>
                      <SelectItem value="all">Todos</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  {modelosFiltradosNaAba.map((m) => {
                    const docsCount = geradosPorModeloCount.get(m.id) ?? 0;
                    const placeholders = extractTemplatePlaceholders(m.content);
                    const etapasResumo = sanitizeProcessStages(m.process_stages);
                    const governanca = statusGovernanca(m);
                    const pendencias = pendenciasGovernanca(m);
                    const donoNome = nomeMembro(m.owner_user_id);
                    const aprovadorNome = nomeMembro(m.approved_by);
                    return (
                      <Card key={m.id} className={!m.is_active ? "opacity-75" : undefined}>
                        <CardHeader className="pb-2">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <CardTitle className="text-base">{m.title}</CardTitle>
                              {m.description && (
                                <p className="mt-1 text-sm text-muted-foreground">
                                  {m.description}
                                </p>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {governanca && (
                                <Badge
                                  variant={
                                    governanca === "approved"
                                      ? "secondary"
                                      : governanca === "draft"
                                        ? "default"
                                        : "outline"
                                  }
                                >
                                  {ROTULOS_GOVERNANCA_MODELO[governanca]}
                                  {m.governance_legacy ? " (legado)" : ""}
                                </Badge>
                              )}
                              <Badge variant={m.is_active ? "secondary" : "outline"}>
                                {m.is_active ? "Ativo" : "Inativo"}
                              </Badge>
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent>
                          <p className="line-clamp-4 whitespace-pre-wrap rounded bg-muted/30 p-2.5 text-sm text-muted-foreground">
                            {m.content}
                          </p>
                          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <Badge variant="outline">Versão {m.version}</Badge>
                            <Badge variant="outline">
                              {ROTULOS_CATEGORIA_MODELO[m.template_type] ?? m.template_type}
                            </Badge>
                            {m.legal_basis && <span className="truncate">{m.legal_basis}</span>}
                          </div>
                          <div className="mt-2.5 space-y-1 text-xs">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="font-medium text-foreground">Disponível em:</span>
                              {m.scopesResolved.map((scope) => (
                                <Badge key={scope} variant="outline" className="text-xs">
                                  {ROTULOS_ESCOPO_MODELO[scope] ?? scope}
                                </Badge>
                              ))}
                            </div>
                            {m.scopesResolved.includes("processos") && etapasResumo.length > 0 && (
                              <p className="text-muted-foreground">
                                <strong>Etapas do processo:</strong>{" "}
                                {etapasResumo.map((e) => ROTULOS_ETAPA_MODELO[e] ?? e).join(" · ")}
                              </p>
                            )}
                            <p className="text-muted-foreground">
                              Campos: {placeholders.automatic.length} automático(s) ·{" "}
                              {placeholders.manualOrCustom.length} complementar(es)
                              {docsCount > 0 ? ` · ${docsCount} documento(s) gerado(s)` : ""}
                            </p>
                            {governanca && (
                              <p className="text-muted-foreground">
                                <strong>Dono:</strong>{" "}
                                {donoNome ??
                                  (m.owner_user_id ? "membro da Secretaria" : "não definido")}
                                {m.approved_version != null
                                  ? ` · Versão aprovada: v${m.approved_version}`
                                  : " · Sem versão aprovada"}
                                {m.approved_at
                                  ? ` · Aprovado em ${new Date(m.approved_at).toLocaleDateString("pt-BR")}${aprovadorNome ? ` por ${aprovadorNome}` : ""}`
                                  : ""}
                                {temRascunhoMaisNovoQueAprovada(m)
                                  ? ` · Rascunho v${m.version} aguardando aprovação; a geração segue na v${m.approved_version}`
                                  : ""}
                              </p>
                            )}
                            {pendencias.length > 0 && (
                              <p className="font-medium text-amber-700 dark:text-amber-300">
                                Governança pendente: {pendencias.join(" · ")}.
                              </p>
                            )}
                            {governanca === "draft" && m.approved_version == null && (
                              <p className="text-muted-foreground">
                                Rascunho ainda não gera minuta oficial. Defina dono e base legal e
                                aprove o modelo.
                              </p>
                            )}
                          </div>
                          <div className="mt-4 flex flex-wrap gap-1.5">
                            {podeGerarDocumento && podeGerarComModelo(m) && (
                              <Button size="sm" onClick={() => usarModeloNoGerador(m)}>
                                <FilePlus2 className="h-4 w-4" /> Usar modelo
                              </Button>
                            )}
                            {capacidades.can_manage_templates && podeAprovarModelo(m) && (
                              <Button
                                size="sm"
                                disabled={processandoGovernancaId === m.id}
                                onClick={() => void aplicarGovernancaModelo(m, "approve")}
                              >
                                <CheckCircle2 className="h-4 w-4" /> Aprovar v{m.version}
                              </Button>
                            )}
                            {capacidades.can_manage_templates &&
                              governanca &&
                              governanca !== "archived" && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={processandoGovernancaId === m.id}
                                  onClick={() => void aplicarGovernancaModelo(m, "archive")}
                                >
                                  <Archive className="h-4 w-4" /> Arquivar
                                </Button>
                              )}
                            {capacidades.can_manage_templates && governanca === "archived" && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={processandoGovernancaId === m.id}
                                onClick={() => void aplicarGovernancaModelo(m, "unarchive")}
                              >
                                <RotateCcw className="h-4 w-4" /> Desarquivar
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => abrirPreviaModelo(m)}
                            >
                              <Eye className="h-4 w-4" /> Prévia
                            </Button>
                            {capacidades.can_manage_templates && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void iniciarEdicaoModelo(m)}
                              >
                                <Pencil className="h-4 w-4" /> Editar
                              </Button>
                            )}
                            {capacidades.can_manage_templates && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => duplicarModelo(m)}
                                title="Criar uma cópia editável deste modelo"
                              >
                                <Copy className="h-4 w-4" /> Duplicar
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void abrirHistoricoModelo(m)}
                            >
                              <History className="h-4 w-4" /> Histórico
                            </Button>
                            {capacidades.can_manage_templates && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={processandoToggleModeloId === m.id}
                                onClick={() => void alternarAtivoModelo(m, !m.is_active)}
                              >
                                {m.is_active ? (
                                  <>
                                    <Archive className="h-4 w-4" /> Inativar
                                  </>
                                ) : (
                                  <>
                                    <RotateCcw className="h-4 w-4" /> Reativar
                                  </>
                                )}
                              </Button>
                            )}
                            {capacidades.can_manage_templates && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                onClick={() => setModeloExcluindo(m)}
                              >
                                <Trash2 className="h-4 w-4" /> Excluir
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                  {modelosFiltradosNaAba.length === 0 && (
                    <div className="md:col-span-2">
                      <EmptyState
                        icon={Layers}
                        title={
                          modelos.length === 0
                            ? "Nenhum modelo cadastrado"
                            : "Nenhum modelo encontrado"
                        }
                        description={
                          modelos.length === 0
                            ? "Use o botão “Novo modelo” para cadastrar ou importar modelos oficiais da Secretaria."
                            : "Nenhum modelo corresponde aos termos pesquisados."
                        }
                      />
                    </div>
                  )}
                </div>
              </TabsContent>
            )}
            {moduloModelosAtivo && capacidades.can_manage_templates && (
              <TabsContent value="biblioteca" className="mt-4">
                <div className="mb-3 rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
                  Modelos-base orientativos da plataforma. A instalação cria uma cópia independente
                  nesta Secretaria. Revise e adapte o conteúdo à regulamentação municipal e ao
                  objeto antes de utilizar.
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {catalogo.length === 0 && (
                    <div className="rounded-lg border p-8 text-center text-sm text-muted-foreground md:col-span-2">
                      Nenhum modelo-base está disponível para instalação.
                    </div>
                  )}
                  {catalogo.map((m) => {
                    const instalado = modelosInstalados.has(m.id);
                    return (
                      <Card key={m.id}>
                        <CardHeader className="pb-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <CardTitle className="text-base">{m.title}</CardTitle>
                            <Badge variant="outline">v{m.version}</Badge>
                          </div>
                          <p className="text-sm text-muted-foreground">{m.description}</p>
                        </CardHeader>
                        <CardContent className="space-y-3">
                          <p className="text-xs text-muted-foreground">
                            <strong>Base legal:</strong> {m.legal_basis}
                          </p>
                          {(() => {
                            const hrefSeguro = normalizeExternalDocumentUrl(
                              m.source_reference.split(" | ")[0] ?? "",
                            );
                            return hrefSeguro ? (
                              <a
                                href={hrefSeguro}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-primary underline underline-offset-4"
                              >
                                Consultar referência normativa
                              </a>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                Referência normativa: {m.source_reference}
                              </span>
                            );
                          })()}
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-muted-foreground">{m.template_code}</span>
                            {instalado ? (
                              <Badge variant="secondary">Já instalado</Badge>
                            ) : (
                              <Button
                                size="sm"
                                onClick={() => void instalarModeloBase(m)}
                                disabled={instalandoModelo !== null}
                              >
                                {instalandoModelo === m.id && (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                )}
                                Instalar nesta Secretaria
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </TabsContent>
            )}
            <TabsContent value="gerados" className="mt-4 space-y-3">
              {contratoEmFoco && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border p-3">
                  <span className="text-sm font-medium">
                    Documentos do instrumento {contratoEmFoco.number}
                  </span>
                  {podeGerarDocumento && contratoEmFoco.status !== "arquivado" && (
                    <Button
                      size="sm"
                      onClick={() => {
                        const vinculo = contratoEmFoco.process_id;
                        const processoId =
                          vinculo && processos.some((item) => item.id === vinculo) ? vinculo : "";
                        iniciarGeracao(processoId, contratoEmFoco.supplier_id ?? "nenhum");
                        setContratoGeracao(contratoEmFoco.id);
                      }}
                    >
                      <FilePlus2 className="h-4 w-4" /> Gerar documento vinculado
                    </Button>
                  )}
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/contratos" search={{ contrato: contractFilter }}>
                      Voltar ao instrumento
                    </Link>
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setContractFilter("")}>
                    Ver todos os documentos
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    data-page-search=""
                    aria-keyshortcuts="Control+/ Meta+/"
                    aria-label="Pesquisar documentos gerados"
                    placeholder="Buscar título, processo, contrato ou fornecedor"
                    value={buscaGerado}
                    onChange={(e) => setBuscaGerado(e.target.value)}
                  />
                </div>
                <Select value={statusGeradoFiltro} onValueChange={setStatusGeradoFiltro}>
                  <SelectTrigger className="w-[210px]" aria-label="Filtrar situação do fluxo">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todas as situações</SelectItem>
                    <SelectItem value="draft">Em elaboração</SelectItem>
                    <SelectItem value="pending_approval">Aguardando aprovação</SelectItem>
                    <SelectItem value="approved">Aprovado (pronto p/ assinatura)</SelectItem>
                    <SelectItem value="rejected">Devolvido para correção</SelectItem>
                    <SelectItem value="signed">Assinado</SelectItem>
                    <SelectItem value="cancelled">Cancelado</SelectItem>
                  </SelectContent>
                </Select>
                {(buscaGerado.trim() || statusGeradoFiltro !== "todos" || contractFilter) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setBuscaGerado("");
                      setStatusGeradoFiltro("todos");
                      setContractFilter("");
                    }}
                  >
                    Limpar filtros
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground" aria-live="polite">
                Exibindo {paginaDocumentos.start}–{paginaDocumentos.end} de {paginaDocumentos.total}{" "}
                documento(s) encontrado(s) · {geradosVisiveis.length} cadastrado(s).
              </p>
              <div className="overflow-hidden rounded-lg border bg-card">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 text-left">
                      <tr>
                        <th className="p-3 font-medium">Documento</th>
                        <th className="p-3 font-medium">Vínculo</th>
                        <th className="p-3 font-medium">Data</th>
                        <th className="p-3 font-medium">Situação</th>
                        <th className="p-3 text-right font-medium">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginaDocumentos.isError || detalhesGerados.isError ? (
                        <tr>
                          <td colSpan={5} className="p-4">
                            Não foi possível carregar os documentos desta página.{" "}
                            <Button variant="outline" onClick={() => void carregar()}>
                              Atualizar lista
                            </Button>
                          </td>
                        </tr>
                      ) : paginaDocumentos.isLoading || detalhesGerados.isLoading ? (
                        <tr>
                          <td colSpan={5} className="p-4" role="status">
                            Carregando documentos…
                          </td>
                        </tr>
                      ) : paginaDocumentos.total === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-8">
                            <EmptyState
                              icon={FileCheck2}
                              title={
                                geradosVisiveis.length === 0
                                  ? "Nenhum documento gerado"
                                  : "Nenhum documento encontrado"
                              }
                              description={
                                geradosVisiveis.length === 0
                                  ? "Gere novos termos, contratos ou despachos a partir dos modelos da Secretaria."
                                  : "Nenhum documento gerado corresponde aos filtros aplicados."
                              }
                            />
                          </td>
                        </tr>
                      ) : (
                        documentosVisiveis.map((d) => {
                          const camposPendentes = extractPendingDocumentFields(d.content_snapshot);
                          return (
                            <tr key={d.id} id={`gerado-${d.id}`} className="border-t">
                              <td className="p-3">
                                <p className="font-medium">{d.title}</p>
                                <p className="text-xs text-muted-foreground">
                                  {d.process_id
                                    ? "Processo de contratação vinculado"
                                    : (fornecedorPorId.get(d.supplier_id ?? "")?.legal_name ??
                                      "Sem fornecedor vinculado")}
                                </p>
                                {d.process_id && (
                                  <RecordAiAction
                                    feature="documents"
                                    id={d.process_id}
                                    name={d.title}
                                  />
                                )}
                                {camposPendentes.length > 0 && (
                                  <p className="mt-1 text-xs text-destructive">
                                    Campos pendentes: {camposPendentes.join(", ")}
                                  </p>
                                )}
                                {d.template_id && (
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    Modelo:{" "}
                                    {d.template_title_snapshot ??
                                      modelos.find((item) => item.id === d.template_id)?.title ??
                                      "modelo vinculado"}
                                    {d.template_version ? ` · versão v${d.template_version}` : ""}
                                    {d.template_legal_basis
                                      ? ` · Base legal: ${d.template_legal_basis}`
                                      : ""}
                                    {d.template_approved_at
                                      ? ` · Aprovado em ${new Date(d.template_approved_at).toLocaleDateString("pt-BR")}`
                                      : d.template_title_snapshot
                                        ? " · Aprovação legada sem data registrada"
                                        : ""}
                                  </p>
                                )}
                              </td>
                              <td className="p-3">
                                {d.amendment_id ? (
                                  <Link
                                    className="font-medium text-primary underline-offset-4 hover:underline"
                                    to="/contratos"
                                    search={{
                                      ...(d.contract_id ? { contrato: d.contract_id } : {}),
                                      aba: "aditivos",
                                    }}
                                  >
                                    Aditivo{" "}
                                    {aditivos.find((item) => item.id === d.amendment_id)?.number ??
                                      "vinculado"}
                                    {d.contract_id
                                      ? ` · Contrato ${contratoPorId.get(d.contract_id)?.number ?? "vinculado"}`
                                      : ""}
                                  </Link>
                                ) : (
                                  <span className="font-medium">
                                    {d.contract_id
                                      ? `Contrato ${contratoPorId.get(d.contract_id)?.number ?? "vinculado"}`
                                      : d.process_id
                                        ? `Processo ${processoPorId.get(d.process_id)?.number ?? "vinculado"}`
                                        : d.supplier_id
                                          ? (fornecedorPorId.get(d.supplier_id)?.legal_name ??
                                            "Fornecedor vinculado")
                                          : "Documento avulso"}
                                  </span>
                                )}
                                {d.amendment_id &&
                                  d.status === "draft" &&
                                  (() => {
                                    const aditivo = aditivos.find(
                                      (item) => item.id === d.amendment_id,
                                    );
                                    const contrato = d.contract_id
                                      ? contratoPorId.get(d.contract_id)
                                      : undefined;
                                    if (!aditivo || !contrato) return null;
                                    const fornecedor = fornecedores.find(
                                      (item) => item.id === contrato.supplier_id,
                                    );
                                    const modelo = modelos.find(
                                      (item) => item.id === d.template_id,
                                    );
                                    const divergencias = amendmentSnapshotDifferences(
                                      d.amendment_snapshot,
                                      {
                                        amendment: aditivo,
                                        contract: {
                                          id: contrato.id,
                                          number: contrato.number,
                                          object: contrato.object,
                                          total_value: contrato.total_value,
                                          end_date: contrato.end_date,
                                          manager_name: contrato.manager_name,
                                          inspector_name: contrato.inspector_name,
                                          ordinance: contrato.ordinance,
                                        },
                                        supplier: {
                                          id: fornecedor?.id ?? contrato.supplier_id,
                                          legal_name: fornecedor?.legal_name ?? null,
                                          cnpj: fornecedor?.cnpj ?? null,
                                        },
                                        template: {
                                          id: modelo?.id ?? d.template_id,
                                          version: modelo?.version ?? d.template_version,
                                        },
                                      },
                                    );
                                    return divergencias.length ? (
                                      <p className="mt-1 text-sm font-medium text-amber-700 dark:text-amber-300">
                                        Minuta desatualizada: {divergencias.join("; ")}. Revise
                                        antes de aprovar; o texto não foi sobrescrito.
                                      </p>
                                    ) : null;
                                  })()}
                                {d.contract_id && contratoPorId.get(d.contract_id)?.object && (
                                  <p className="text-xs text-muted-foreground">
                                    {contratoPorId.get(d.contract_id)?.object}
                                  </p>
                                )}
                              </td>
                              <td className="p-3">
                                {new Intl.DateTimeFormat("pt-BR").format(new Date(d.created_at))}
                              </td>
                              <td className="p-3">
                                <div className="space-y-1">
                                  <Badge
                                    variant={
                                      d.status === "signed"
                                        ? "secondary"
                                        : d.status === "cancelled"
                                          ? "outline"
                                          : "default"
                                    }
                                  >
                                    {d.status === "signed"
                                      ? "Assinado"
                                      : d.status === "cancelled"
                                        ? "Cancelado"
                                        : "Rascunho"}
                                  </Badge>
                                  {d.status === "signed" && d.signed_pdf_sha256 && (
                                    <p className="max-w-52 break-all text-xs text-muted-foreground">
                                      SHA-256: {d.signed_pdf_sha256}
                                    </p>
                                  )}
                                </div>
                              </td>
                              <td className="p-3">
                                <div className="flex flex-wrap justify-end gap-1">
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => setDocumentoVisualizando(d)}
                                    aria-label={`Visualizar ${d.title}`}
                                    title="Visualização rápida do documento"
                                  >
                                    <Eye className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => setDocumentoImpressao(d)}
                                    aria-label="Visualizar e imprimir"
                                  >
                                    <Printer className="h-4 w-4" />
                                  </Button>
                                  {d.status === "draft" && (
                                    <>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={baixandoRascunhoId !== null}
                                        onClick={() => void baixarRascunho(d, "docx")}
                                      >
                                        <Download className="h-4 w-4" aria-hidden />
                                        Word (rascunho)
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={baixandoRascunhoId !== null}
                                        onClick={() => void baixarRascunho(d, "pdf")}
                                      >
                                        PDF (rascunho)
                                      </Button>
                                    </>
                                  )}
                                  {d.status === "signed" && d.signed_pdf_storage_path && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={baixandoRascunhoId !== null}
                                      onClick={() => void baixarRascunho(d, "pdf")}
                                    >
                                      <ShieldCheck className="h-4 w-4" aria-hidden />
                                      PDF assinado · verificar SHA-256
                                    </Button>
                                  )}
                                  {d.status === "signed" && !d.signed_pdf_storage_path && (
                                    <Badge variant="destructive">
                                      Assinatura legada sem PDF imutável
                                    </Badge>
                                  )}
                                  {(() => {
                                    const workflow = detalhesGerados.data?.get(d.id)?.fluxo;
                                    const status = workflow?.status ?? "draft";
                                    const labels: Record<string, string> = {
                                      draft: "Em elaboração",
                                      pending_approval: "Aguardando aprovação",
                                      approved: "Aprovado",
                                      rejected: "Devolvido para correção",
                                      signed: "Assinado",
                                      cancelled: "Cancelado",
                                    };
                                    return (
                                      <div className="flex flex-wrap items-center justify-end gap-1">
                                        <Badge
                                          variant={status === "approved" ? "secondary" : "outline"}
                                        >
                                          {labels[status] ?? status}
                                        </Badge>
                                        {d.status === "draft" &&
                                          ["draft", "rejected"].includes(status) &&
                                          capacidades.can_update && (
                                            <Button
                                              size="sm"
                                              variant="outline"
                                              onClick={() => abrirEdicaoGerado(d)}
                                            >
                                              <Pencil className="h-3.5 w-3.5" /> Editar
                                            </Button>
                                          )}
                                        {d.status === "draft" &&
                                          status !== "pending_approval" &&
                                          podeEnviarAprovacao && (
                                            <Button
                                              size="sm"
                                              variant="outline"
                                              disabled={camposPendentes.length > 0}
                                              onClick={() => void tramitarDocumento(d, "submit")}
                                            >
                                              Enviar para aprovação
                                            </Button>
                                          )}
                                        {d.status === "draft" &&
                                          status === "pending_approval" &&
                                          podeAprovarDocumento && (
                                            <>
                                              <Button
                                                size="sm"
                                                onClick={() => void tramitarDocumento(d, "approve")}
                                              >
                                                Aprovar
                                              </Button>
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => void tramitarDocumento(d, "reject")}
                                              >
                                                Devolver
                                              </Button>
                                            </>
                                          )}
                                        {d.status === "draft" &&
                                          capacidades.can_sign &&
                                          status === "approved" && (
                                            <>
                                              <Button
                                                size="sm"
                                                onClick={() => void assinarDocumento(d)}
                                              >
                                                <CheckCircle2 className="h-4 w-4" /> Assinar
                                              </Button>
                                              {optIntegrations.govbr_configured && (
                                                <Badge variant="outline" className="text-xs">
                                                  Gov.br ({optIntegrations.govbr_environment})
                                                  pronto
                                                </Badge>
                                              )}
                                            </>
                                          )}
                                        {workflow?.decision_comment && (
                                          <span className="basis-full text-right text-xs text-muted-foreground">
                                            Observação: {workflow.decision_comment}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })()}
                                  {d.status !== "signed" &&
                                    d.status !== "cancelled" &&
                                    capacidades.can_update && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => void cancelarGerado(d)}
                                      >
                                        Cancelar
                                      </Button>
                                    )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              <ListPagination pagination={paginaDocumentos} label="Documentos gerados" />
            </TabsContent>
            <TabsContent value="dossies" className="mt-4 space-y-4">
              <UnifiedDossiersTab
                itens={itensDossies}
                loading={loading}
                onVisualizarItem={(item) => setDossieSelecionado(item)}
                onBaixarPdf={handleBaixarPdfDossie}
                gerandoPdfId={gerandoPdfDossieId}
              />
            </TabsContent>
          </Tabs>
        </>
      )}

      <Dialog open={dialogDocumento} onOpenChange={setDialogDocumento}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {documentoEditando
                ? "Editar documento de fornecedor"
                : "Registrar documento de fornecedor"}
            </DialogTitle>
            <DialogDescription>
              Informe o documento, as datas e um link para o arquivo armazenado externamente.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={salvarDocumento} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label>Fornecedor *</Label>
                <SupplierSelect
                  suppliers={fornecedores}
                  value={fornecedorId}
                  onValueChange={setFornecedorId}
                  disabled={!!documentoEditando}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="doc-titulo">Título *</Label>
                <Input
                  id="doc-titulo"
                  required
                  minLength={2}
                  maxLength={180}
                  value={tituloDocumento}
                  onChange={(e) => setTituloDocumento(e.target.value)}
                  placeholder="Ex.: Certidão de regularidade fiscal"
                />
              </div>
              <div className="space-y-2">
                <Label>Tipo</Label>
                <Select value={tipoDocumento} onValueChange={setTipoDocumento}>
                  <SelectTrigger aria-label="Tipo">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS.map(([v, l]) => (
                      <SelectItem key={v} value={v}>
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!documentoEditando && !tituloDocumento.trim() && tipoDocumento !== "outros" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const tipo = TIPOS.find(([valor]) => valor === tipoDocumento);
                      if (tipo) setTituloDocumento(tipo[1]);
                    }}
                  >
                    Usar tipo como título
                  </Button>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="doc-emissao">Data de emissão</Label>
                <Input
                  id="doc-emissao"
                  type="date"
                  value={emissao}
                  onChange={(e) => setEmissao(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="doc-validade">Data de vencimento</Label>
                <Input
                  id="doc-validade"
                  type="date"
                  min={emissao || undefined}
                  value={vencimento}
                  onChange={(e) => setVencimento(e.target.value)}
                />
              </div>
              {!documentoEditando && (
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="doc-arquivo">Arquivo privado (opcional)</Label>
                  <Input
                    id="doc-arquivo"
                    type="file"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/jpeg,image/png"
                    onChange={(event) => void selecionarArquivoPrivado(event.target.files?.[0])}
                  />
                  {arquivoDocumento && (
                    <p className="text-xs text-muted-foreground">
                      Selecionado: {arquivoDocumento.name} ·{" "}
                      {(arquivoDocumento.size / (1024 * 1024)).toFixed(2)} MB
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    PDF, Word, Excel, JPG ou PNG. Limite de 20 MB. O arquivo ficará em armazenamento
                    privado e só poderá ser acessado por usuários autorizados desta Secretaria.
                  </p>
                </div>
              )}
              {isPrivateStoredProvider(documentoEditando?.storage_provider) && (
                <Alert className="sm:col-span-2">
                  <AlertDescription>
                    Arquivo privado: {documentoEditando?.file_name ?? "anexo"}. O conteúdo é
                    imutável. Para substituir, cadastre um novo documento e arquive este registro.
                  </AlertDescription>
                </Alert>
              )}
              {(!documentoEditando ||
                !isPrivateStoredProvider(documentoEditando.storage_provider)) &&
                !arquivoDocumento && (
                  <div className="space-y-2">
                    <Label htmlFor="doc-link">Link do arquivo (Drive ou outro)</Label>
                    <Input
                      id="doc-link"
                      type="url"
                      placeholder="https://"
                      value={linkDocumento}
                      onChange={(e) => setLinkDocumento(e.target.value)}
                    />
                  </div>
                )}
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="doc-notas">Observações</Label>
                <Textarea
                  id="doc-notas"
                  rows={3}
                  maxLength={2000}
                  value={observacaoDocumento}
                  onChange={(e) => setObservacaoDocumento(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter className="primus-form-footer">
              <Button type="button" variant="outline" onClick={() => setDialogDocumento(false)}>
                <X className="h-4 w-4" /> Cancelar
              </Button>
              <Button type="submit" disabled={salvandoDocumento || !fornecedorId}>
                {salvandoDocumento ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}{" "}
                Salvar documento
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialogModelo}
        onOpenChange={(open) => {
          setDialogModelo(open);
          if (!open) {
            setModeloEditando(null);
            setArquivoOriginalModelo(null);
            setAvisosModeloDocx([]);
            setCarregandoOriginalModelo(false);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>
              {modeloEditando ? "Editar modelo de documento" : "Novo modelo de documento"}
            </DialogTitle>
            <DialogDescription>
              {modeloEditando
                ? "Configure onde o modelo fica disponível e edite o conteúdo. Alterações de texto criam uma nova versão preservando o histórico."
                : "Configure o texto, os campos automáticos e onde este modelo ficará disponível nos fluxos da Secretaria."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={salvarModelo} className="space-y-4">
            <Tabs
              value={abaEditorModelo}
              onValueChange={(value) => setAbaEditorModelo(value as "edicao" | "previa")}
            >
              <TabsList>
                <TabsTrigger value="edicao">Configuração e Texto</TabsTrigger>
                <TabsTrigger value="previa">
                  <Eye className="mr-1.5 h-4 w-4" /> Prévia em tempo real
                </TabsTrigger>
              </TabsList>

              <TabsContent value="edicao" className="mt-4 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2 sm:col-span-2">
                    <Label>Nome do modelo *</Label>
                    <Input
                      required
                      minLength={2}
                      maxLength={180}
                      value={tituloModelo}
                      onChange={(e) => setTituloModelo(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Categoria do modelo</Label>
                    <Select
                      value={tipoModelo}
                      onValueChange={(value) => {
                        setTipoModelo(value);
                        if (!modeloEditando) {
                          const suggested = defaultTemplateScopeConfig(value);
                          setEscoposModelo(suggested.availability_scopes);
                          setEtapasModelo(suggested.process_stages);
                        }
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione a categoria" />
                      </SelectTrigger>
                      <SelectContent>
                        {TEMPLATE_CATEGORY_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Descrição</Label>
                    <Input
                      maxLength={1000}
                      value={descricaoModelo}
                      onChange={(e) => setDescricaoModelo(e.target.value)}
                      placeholder="Finalidade e orientações breves de preenchimento"
                    />
                  </div>
                </div>

                <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-primary" aria-hidden />
                      <Label className="text-sm font-semibold">
                        Onde este modelo fica disponível para uso *
                      </Label>
                    </div>
                    <label className="flex items-center gap-2 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={modeloAtivo}
                        onChange={(event) => setModeloAtivo(event.target.checked)}
                      />
                      Modelo ativo e liberado para geração
                    </label>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {TEMPLATE_AVAILABILITY_SCOPES.map((scope) => {
                      const marcado = escoposModelo.includes(scope.id);
                      return (
                        <label
                          key={scope.id}
                          className={`flex cursor-pointer items-start gap-2 rounded-md border p-2.5 text-xs ${
                            marcado ? "border-primary/50 bg-background" : "bg-background/60"
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={marcado}
                            onChange={() => alternarEscopoModelo(scope.id)}
                          />
                          <span>
                            <strong className="block text-foreground">{scope.label}</strong>
                            <span className="text-muted-foreground">{scope.description}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  {escoposModelo.includes("processos") && (
                    <div className="space-y-2 border-t pt-3">
                      <Label className="text-xs font-semibold">
                        Etapas do Fluxo de Processo onde é recomendado (opcional)
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Quando selecionadas, o sistema destaca este modelo automaticamente dentro
                        dos processos que estiverem nessas etapas.
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {ETAPAS.map((etapa) => {
                          const selecionada = etapasModelo.includes(etapa.id);
                          return (
                            <Button
                              key={etapa.id}
                              type="button"
                              size="sm"
                              variant={selecionada ? "default" : "outline"}
                              aria-pressed={selecionada}
                              className="h-7 text-xs"
                              onClick={() => alternarEtapaModelo(etapa.id)}
                            >
                              {etapa.nome}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Base normativa ou fundamento</Label>
                    <Input
                      maxLength={2000}
                      value={baseLegalModelo}
                      onChange={(e) => setBaseLegalModelo(e.target.value)}
                      placeholder="Ex.: Lei nº 14.133/2021, art. 18"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Fonte oficial ou referência</Label>
                    <Input
                      maxLength={2000}
                      value={fonteModelo}
                      onChange={(e) => setFonteModelo(e.target.value)}
                      placeholder="URL ou identificação da fonte"
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Dono do modelo</Label>
                    <AssigneeSelect
                      members={membrosSecretaria}
                      value={donoModelo || null}
                      onChange={setDonoModelo}
                      label="Dono do modelo"
                    />
                    <p className="text-xs text-muted-foreground">
                      Responsável pelo modelo na Secretaria. Aprovar exige dono definido e base
                      legal preenchida.
                    </p>
                  </div>
                  {modeloEditando && governancaDisponivel(modeloEditando) && (
                    <div className="space-y-2">
                      <Label>Governança</Label>
                      <p className="rounded-md border bg-muted/30 p-2.5 text-xs text-muted-foreground">
                        Estado:{" "}
                        <strong>
                          {ROTULOS_GOVERNANCA_MODELO[statusGovernanca(modeloEditando) ?? "draft"]}
                        </strong>
                        {modeloEditando.approved_version != null
                          ? ` · versão aprovada v${modeloEditando.approved_version}`
                          : " · sem versão aprovada"}
                        {modeloEditando.approved_at
                          ? ` · aprovado em ${new Date(modeloEditando.approved_at).toLocaleDateString("pt-BR")}`
                          : modeloEditando.approved_version != null
                            ? " · aprovação legada sem data registrada"
                            : ""}
                        . Alterar o conteúdo de modelo aprovado cria nova versão em rascunho; a
                        geração segue na versão aprovada anterior até a nova aprovação.
                      </p>
                    </div>
                  )}
                </div>
                {modeloEditando && (
                  <div className="space-y-2">
                    <Label>Resumo da alteração</Label>
                    <Input
                      maxLength={500}
                      value={resumoModelo}
                      onChange={(e) => setResumoModelo(e.target.value)}
                      placeholder="Ex.: Adequação ao regulamento municipal e inclusão de fluxo de processo."
                    />
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="arquivo-modelo">Importar modelo (.docx, .txt ou .md)</Label>
                  <Input
                    id="arquivo-modelo"
                    type="file"
                    accept=".docx,.txt,.md,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
                    onChange={(e) => {
                      void importarModelo(e.target.files?.[0]);
                      e.currentTarget.value = "";
                    }}
                  />
                  <p className="text-xs text-muted-foreground">
                    No DOCX, o texto fica editável e o Word original fica vinculado a esta versão.
                    <br />
                    Alterar o texto abaixo descarta o vínculo com o arquivo importado; importe
                    novamente para preservar sua formatação. Também é possível copiar e colar texto.
                  </p>
                  {arquivoOriginalModelo && (
                    <p className="text-xs text-primary">
                      Word original: {arquivoOriginalModelo.name}
                    </p>
                  )}
                  {avisosModeloDocx.length > 0 && (
                    <Alert>
                      <AlertCircle className="h-4 w-4" />
                      <AlertTitle>O modelo contém recursos que exigem atenção</AlertTitle>
                      <AlertDescription>
                        <ul className="list-disc space-y-1 pl-4">
                          {avisosModeloDocx.map((warning) => (
                            <li key={warning.code}>{warning.message}</li>
                          ))}
                        </ul>
                        O Word original mantém esses recursos. A exportação PDF será bloqueada
                        quando eles puderem causar perda de conteúdo ou paginação incorreta.
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
                <div className="space-y-2">
                  <Label>Texto do modelo *</Label>
                  {carregandoOriginalModelo && (
                    <p className="text-xs text-muted-foreground">
                      Carregando o Word original da versão para preservar o arquivo na próxima
                      gravação...
                    </p>
                  )}
                  {arquivoOriginalModelo && (
                    <Alert>
                      <AlertCircle className="h-4 w-4" />
                      <AlertTitle>Word original vinculado</AlertTitle>
                      <AlertDescription>
                        O arquivo original será preservado se o texto permanecer sem alterações.
                        Esta caixa é um editor textual; ao editar o texto ou inserir campos, o
                        vínculo com o Word será removido. Para manter estilos e tabelas, ajuste o
                        arquivo no Word e importe novamente.
                      </AlertDescription>
                    </Alert>
                  )}
                  <Textarea
                    ref={conteudoModeloRef}
                    required
                    disabled={carregandoOriginalModelo}
                    rows={12}
                    maxLength={50000}
                    value={conteudoModelo}
                    onChange={(e) => {
                      if (arquivoOriginalModelo) {
                        toast.warning(
                          "A edição textual desvinculou o Word original; esta versão será gerada a partir do texto.",
                        );
                      }
                      setConteudoModelo(e.target.value);
                      setArquivoOriginalModelo(null);
                      setAvisosModeloDocx([]);
                    }}
                    placeholder="Escreva ou importe o conteúdo e insira os campos que deseja preencher automaticamente."
                  />
                  <details className="rounded-md border p-3">
                    <summary className="cursor-pointer text-sm font-medium">
                      Inserir campo automático
                    </summary>
                    <div className="mt-3 grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
                      {DOCUMENT_TEMPLATE_VARIABLES.map((variable) => (
                        <Button
                          key={variable.key}
                          type="button"
                          size="sm"
                          variant="outline"
                          className="justify-start font-mono text-xs"
                          onClick={() => inserirCampoModelo(variable.key)}
                        >
                          {"{{" + variable.key + "}}"}
                          <span className="ml-2 truncate font-sans text-muted-foreground">
                            {variable.label}
                          </span>
                        </Button>
                      ))}
                    </div>
                  </details>
                </div>
              </TabsContent>

              <TabsContent value="previa" className="mt-4 space-y-3">
                <div className="rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
                  Esta prévia simula como o documento ficará ao ser gerado com os dados cadastrais
                  da Secretaria ({selecionado?.nome}) e um contexto ilustrativo de processo,
                  contrato e fornecedor.
                </div>
                {conteudoModelo.trim() ? (
                  <div className="max-h-[55vh] overflow-y-auto rounded-lg border bg-white p-6 text-sm leading-6 text-slate-900 shadow-inner dark:bg-slate-950 dark:text-slate-100">
                    <p className="mb-4 text-center text-xs uppercase tracking-wider text-muted-foreground">
                      {selecionado?.nome}
                    </p>
                    <h3 className="mb-4 text-center text-base font-bold">
                      {tituloModelo.trim() || "Título do modelo"}
                    </h3>
                    <div className="whitespace-pre-wrap font-serif">
                      {previaEditorResultado?.content ?? conteudoModelo}
                    </div>
                  </div>
                ) : (
                  <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                    Digite ou importe um texto na aba “Configuração e Texto” para visualizar a
                    prévia.
                  </p>
                )}
              </TabsContent>
            </Tabs>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogModelo(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={salvandoModelo || carregandoOriginalModelo}>
                {salvandoModelo ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}{" "}
                {modeloEditando ? "Salvar alterações" : "Salvar modelo"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogHistoricoModelo} onOpenChange={setDialogHistoricoModelo}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Histórico de versões</DialogTitle>
            <DialogDescription>
              {modeloHistorico?.title ?? "Modelo"} — as versões anteriores são somente para
              consulta.
            </DialogDescription>
          </DialogHeader>
          {carregandoVersoes ? (
            <div className="flex h-28 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : versoesModelo.length === 0 ? (
            <div className="rounded-md border p-6 text-center text-sm text-muted-foreground">
              Nenhuma versão histórica encontrada para este modelo.
            </div>
          ) : (
            <div className="space-y-3">
              {versoesModelo.map((versao) => (
                <Card key={versao.id}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="text-base">Versão {versao.version}</CardTitle>
                      <div className="flex flex-wrap gap-1.5">
                        {(versao.approved_at ||
                          modeloHistorico?.approved_version === versao.version) && (
                          <Badge variant="secondary">Versão aprovada</Badge>
                        )}
                        <Badge variant="outline">
                          {new Date(versao.created_at).toLocaleString("pt-BR")}
                        </Badge>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {versao.change_summary || "Versão arquivada automaticamente."}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      <strong>Base legal:</strong> {versao.legal_basis || "não informada"}
                      {versao.owner_user_id
                        ? ` · Dono: ${nomeMembro(versao.owner_user_id) ?? "membro da Secretaria"}`
                        : ""}
                      {versao.approved_at
                        ? ` · Aprovada em ${new Date(versao.approved_at).toLocaleString("pt-BR")}${nomeMembro(versao.approved_by) ? ` por ${nomeMembro(versao.approved_by)}` : ""}`
                        : modeloHistorico?.approved_version === versao.version
                          ? " · Aprovação legada sem data registrada"
                          : ""}
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <details>
                      <summary className="cursor-pointer text-sm font-medium">
                        Consultar conteúdo desta versão
                      </summary>
                      <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs leading-5">
                        {versao.content}
                      </pre>
                    </details>
                    {capacidades.can_manage_templates &&
                      modeloHistorico?.version !== versao.version && (
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={carregandoVersoes}
                            onClick={() => void restaurarVersaoModelo(versao)}
                          >
                            <History className="h-4 w-4" aria-hidden />
                            Restaurar esta versão
                          </Button>
                        </div>
                      )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogHistoricoModelo(false)}>
              Fechar histórico
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogGerar} onOpenChange={setDialogGerar}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{guiadoGeracao ? "Gerar documento" : "Gerar documento"}</DialogTitle>
            <DialogDescription>
              {guiadoGeracao
                ? `Passo ${passoGeracao} de 3 — ${passoGeracao === 1 ? "escolha a finalidade e um modelo aprovado" : passoGeracao === 2 ? "confira os dados puxados e preencha só as lacunas" : "confira antes de gerar"}.`
                : "Gere um rascunho avulso ou vinculado a um processo. O conteúdo e os dados de origem ficam registrados como fotografia do documento."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={gerarDocumento} className="space-y-4">
            {aditivoDoGerador && (
              <Alert>
                <AlertTitle>
                  Minuta do aditivo {aditivoDoGerador.number} —{" "}
                  {amendmentSummary(aditivoDoGerador).kindLabel}
                  {isDraftAmendment(aditivoDoGerador) ? " (em elaboração)" : ""}
                </AlertTitle>
                <AlertDescription>
                  Contrato, fornecedor, objeto, valor, vigência e justificativa foram
                  pré-preenchidos a partir do aditivo
                  {isDraftAmendment(aditivoDoGerador)
                    ? " em elaboração; se os efeitos mudarem, a minuta será sinalizada como desatualizada, sem sobrescrita"
                    : " formalizado"}
                  . Revise os campos complementares antes de salvar.
                </AlertDescription>
              </Alert>
            )}
            {dialogGerar && selecionado && processoGeracao && (
              <AnnualDemandSource tenantId={selecionado.id} processId={processoGeracao} />
            )}
            {erroGeracao && (
              <Alert variant="destructive">
                <AlertTitle>Confira para continuar</AlertTitle>
                <AlertDescription>{erroGeracao}</AlertDescription>
              </Alert>
            )}
            {guiadoGeracao && passoGeracao === 1 && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label>Para que é o documento?</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {FINALIDADES_DOCUMENTO.map((finalidade) => (
                      <button
                        key={finalidade.id}
                        type="button"
                        onClick={() => {
                          setFinalidadeGeracao(finalidade.id);
                          setErroGeracao(null);
                          if (
                            modeloBrutoDoGerador &&
                            finalidadeDoTipoModelo(modeloBrutoDoGerador.template_type) !==
                              finalidade.id
                          ) {
                            setModeloSelecionado("");
                            setTituloGerado("");
                            setConteudoGerado("");
                            setCamposComplementares({});
                          }
                        }}
                        className={`rounded-2xl border p-4 text-left transition-colors ${
                          finalidadeGeracao === finalidade.id
                            ? "border-primary bg-primary/5"
                            : "hover:border-primary/40"
                        }`}
                        aria-pressed={finalidadeGeracao === finalidade.id}
                      >
                        <span className="block font-semibold">{finalidade.rotulo}</span>
                        <span className="mt-1 block text-sm text-muted-foreground">
                          {finalidade.descricao}
                        </span>
                        <span className="mt-2 block text-xs text-muted-foreground">
                          {contagemGuiada[finalidade.id]} modelo(s) aprovado(s)
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Modelo aprovado</Label>
                  {modelosGuiados.length === 0 ? (
                    <Alert>
                      <AlertTitle>Nenhum modelo aprovado para esta finalidade</AlertTitle>
                      <AlertDescription>
                        Modelo em rascunho ou arquivado não gera documento oficial. Aprove um modelo
                        em Documentos &gt; Modelos ou escolha outra finalidade.
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <Select value={modeloSelecionado} onValueChange={selecionarModelo}>
                      <SelectTrigger>
                        <SelectValue placeholder="Escolha o modelo aprovado" />
                      </SelectTrigger>
                      <SelectContent>
                        {modelosGuiados.map((modelo) => (
                          <SelectItem key={modelo.id} value={modelo.id}>
                            {modeloEfetivo(modelo)?.title ?? modelo.title} · v
                            {modeloEfetivo(modelo)?.version ?? modelo.version} aprovada
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </div>
            )}
            {guiadoGeracao && passoGeracao === 3 && (
              <div className="space-y-4">
                <div className="rounded-2xl border bg-muted/30 p-4 text-sm">
                  <p className="font-semibold">Confira antes de gerar</p>
                  <ul className="mt-2 space-y-1 text-muted-foreground">
                    <li>
                      Finalidade:{" "}
                      {FINALIDADES_DOCUMENTO.find((item) => item.id === finalidadeGeracao)
                        ?.rotulo ?? finalidadeGeracao}
                    </li>
                    <li>
                      Modelo aprovado: {modeloDoGerador?.title ?? "não escolhido"}
                      {modeloDoGerador ? ` · versão ${modeloDoGerador.version}` : ""}
                    </li>
                    <li>
                      Vínculo:{" "}
                      {contratoDoGerador
                        ? rotuloInstrumento(
                            contratoDoGerador.instrument_type,
                            contratoDoGerador.number,
                            true,
                          )
                        : processoDoGerador
                          ? `Processo nº ${processoDoGerador.number}`
                          : fornecedorDoGerador
                            ? fornecedorDoGerador.legal_name
                            : "documento avulso"}
                    </li>
                    <li>Dados puxados automaticamente: {dadosConhecidosGuiados} campo(s).</li>
                    <li>
                      Lacunas obrigatórias:{" "}
                      {lacunasGuiadas.length ? lacunasGuiadas.join(", ") : "nenhuma"}.
                    </li>
                    {(previaGeracao.missingKeys.length > 0 ||
                      previaGeracao.unknownKeys.length > 0) && (
                      <li>
                        Campos para conferência no texto:{" "}
                        {[...previaGeracao.missingKeys, ...previaGeracao.unknownKeys].join(", ")}.
                      </li>
                    )}
                  </ul>
                </div>
                <details className="rounded-md border p-3" open>
                  <summary className="cursor-pointer text-sm font-medium">
                    Pré-visualizar o conteúdo preenchido
                  </summary>
                  <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs leading-5">
                    {previaGeracao.content}
                  </pre>
                </details>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              {(!guiadoGeracao || passoGeracao === 2) &&
                selecionado.enabled_modules["processos"] === true &&
                selecionado.enabled_modules["documentos"] === true &&
                selecionado.enabled_modules["modelos"] === true && (
                  <div className="space-y-2 sm:col-span-2">
                    <Label>Vincular a processo de contratação (opcional)</Label>
                    <Select
                      value={processoGeracao || "sem_vinculo"}
                      onValueChange={(value) => {
                        setProcessoGeracao(value === "sem_vinculo" ? "" : value);
                        setContratoGeracao("");
                        setAditivoGeracao("");
                        setCamposComplementares({});
                        if (value !== "sem_vinculo") setFornecedorGeracao("nenhum");
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Documento avulso ou selecione um processo" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="sem_vinculo">Documento avulso (sem processo)</SelectItem>
                        {processosVisiveis.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.number} — {p.title}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              {(!guiadoGeracao || passoGeracao === 2) &&
                selecionado.enabled_modules["contratos"] === true && (
                  <div className="space-y-2 sm:col-span-2">
                    <Label>
                      Vincular a contrato ou ata
                      {finalidadeGeracao === "aditivo" && guiadoGeracao
                        ? " (necessário para aditivo)"
                        : " (opcional)"}
                    </Label>
                    <Select
                      value={contratoGeracao || "sem_contrato"}
                      onValueChange={(value) => {
                        const contratoId = value === "sem_contrato" ? "" : value;
                        const contrato = contratos.find((item) => item.id === contratoId);
                        setContratoGeracao(contratoId);
                        if (contratoId !== aditivoDoGerador?.contract_id) setAditivoGeracao("");
                        if (contrato) {
                          setProcessoGeracao(contrato.process_id ?? "");
                          setFornecedorGeracao(contrato.supplier_id ?? "nenhum");
                          setCamposComplementares({});
                        }
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Documento sem contrato vinculado" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="sem_contrato">Sem contrato</SelectItem>
                        {contratos
                          .filter((contrato) => contrato.status !== "arquivado")
                          .filter(
                            (contrato) =>
                              !processoGeracao || contrato.process_id === processoGeracao,
                          )
                          .map((contrato) => (
                            <SelectItem key={contrato.id} value={contrato.id}>
                              {rotuloInstrumento(contrato.instrument_type, contrato.number, true)} —{" "}
                              {contrato.object}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      Ao selecionar um contrato, o sistema vincula também seu processo e fornecedor
                      cadastrados, quando existirem.
                    </p>
                  </div>
                )}
              {!guiadoGeracao && (
                <div className="space-y-2 sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label>Modelo ({ROTULOS_ESCOPO_MODELO[escopoGerador] ?? escopoGerador})</Label>
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={mostrarTodosModelosGerador}
                        onChange={(e) => setMostrarTodosModelosGerador(e.target.checked)}
                      />
                      Exibir modelos de outros fluxos
                    </label>
                  </div>
                  <Select value={modeloSelecionado} onValueChange={selecionarModelo}>
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione um modelo ativo" />
                    </SelectTrigger>
                    <SelectContent>
                      {modelosDisponiveisGerador.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.title}
                          {m.recommendedForStage ? " · Recomendado para a etapa" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {(!guiadoGeracao || passoGeracao === 2) && !processoGeracao && (
                <div className="space-y-2">
                  <Label>Fornecedor</Label>
                  <SupplierSelect
                    suppliers={fornecedores}
                    emptyOption={{ value: "nenhum", label: "Sem fornecedor" }}
                    value={fornecedorGeracao}
                    onValueChange={setFornecedorGeracao}
                    disabled={!!contratoGeracao}
                  />
                </div>
              )}
              {(!guiadoGeracao || passoGeracao === 2) && !processoGeracao && (
                <div className="space-y-2 sm:col-span-2">
                  <Label>Título do documento *</Label>
                  <Input
                    required
                    minLength={2}
                    maxLength={180}
                    value={tituloGerado}
                    onChange={(e) => setTituloGerado(e.target.value)}
                  />
                </div>
              )}
              {((!guiadoGeracao && (processoGeracao || contratoGeracao)) ||
                (guiadoGeracao && passoGeracao === 2)) && (
                <div className="space-y-2 sm:col-span-2">
                  <Label>
                    {guiadoGeracao ? "Preencha só as lacunas" : "Dados complementares do documento"}
                  </Label>
                  {guiadoGeracao && (
                    <p className="text-sm text-muted-foreground">
                      {dadosConhecidosGuiados} dado(s) já foram puxados do vínculo escolhido. Abaixo
                      ficam apenas os campos que o sistema ainda não sabe.
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Os campos com origem nos dados do processo serão preenchidos automaticamente.
                    Complete apenas os campos técnicos e administrativos abaixo; dados ausentes no
                    cadastro ficam identificados no rascunho para conferência.
                  </p>
                  {camposDoModelo.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Não há campos complementares pendentes para este modelo.
                    </p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {camposDoModelo.map((campo) => (
                        <div key={campo.key} className="space-y-1.5">
                          <Label>
                            {campo.label || campo.key}
                            {campo.required ? " *" : ""}
                          </Label>
                          <Textarea
                            rows={2}
                            maxLength={12000}
                            required={campo.required === true}
                            value={camposComplementares[campo.key] ?? ""}
                            onChange={(event) =>
                              setCamposComplementares((current) => ({
                                ...current,
                                [campo.key]: event.target.value,
                              }))
                            }
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {!guiadoGeracao && !processoGeracao && (
                <div className="space-y-2 sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label>Conteúdo do documento *</Label>
                    {optIntegrations.agu_assistant_enabled && (
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            const roteiro = gerarRoteiroEstruturadoAgu({
                              tipo: "etp",
                              objeto: tituloGerado || "Objeto da contratação",
                            });
                            setConteudoGerado((atual) =>
                              atual.trim() ? `${atual.trim()}\n\n${roteiro}` : roteiro,
                            );
                            toast.success("Roteiro AGU (ETP - IN SEGES 58/2022) inserido.");
                          }}
                        >
                          <Sparkles className="mr-1 h-3 w-3" /> Roteiro AGU (ETP)
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            const roteiro = gerarRoteiroEstruturadoAgu({
                              tipo: "tr",
                              objeto: tituloGerado || "Objeto da contratação",
                            });
                            setConteudoGerado((atual) =>
                              atual.trim() ? `${atual.trim()}\n\n${roteiro}` : roteiro,
                            );
                            toast.success("Roteiro AGU (TR - IN SEGES 81/2022) inserido.");
                          }}
                        >
                          <Sparkles className="mr-1 h-3 w-3" /> Roteiro AGU (TR)
                        </Button>
                      </div>
                    )}
                  </div>
                  <Textarea
                    required
                    rows={14}
                    maxLength={100000}
                    value={conteudoGerado}
                    onChange={(e) => setConteudoGerado(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Campos automáticos disponíveis: Secretaria, fornecedor, processo, contrato,
                    responsáveis, valores, vigência e usuário.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Prévia orientativa: os valores definitivos de processos e contratos são
                    calculados no servidor. Revise o rascunho gerado; campos ainda pendentes
                    aparecem na lista e impedem o envio para aprovação.
                  </p>
                  {(previaGeracao.missingKeys.length > 0 ||
                    previaGeracao.unknownKeys.length > 0) && (
                    <Alert className="border-amber-400 bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100">
                      <AlertCircle className="h-4 w-4" />
                      <AlertTitle>Campos que precisam de conferência</AlertTitle>
                      <AlertDescription>
                        {previaGeracao.missingKeys.length > 0 && (
                          <p>Dados não encontrados: {previaGeracao.missingKeys.join(", ")}.</p>
                        )}
                        {previaGeracao.unknownKeys.length > 0 && (
                          <p>Campos sem configuração: {previaGeracao.unknownKeys.join(", ")}.</p>
                        )}
                        O rascunho manterá marcadores visíveis para impedir que dados ausentes
                        pareçam preenchidos.
                      </AlertDescription>
                    </Alert>
                  )}
                  <details className="rounded-md border p-3">
                    <summary className="cursor-pointer text-sm font-medium">
                      Pré-visualizar o conteúdo preenchido
                    </summary>
                    <div className="mt-3 space-y-3">
                      <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs leading-5">
                        {previaGeracao.content}
                      </pre>
                    </div>
                  </details>
                </div>
              )}
              {(!guiadoGeracao || passoGeracao === 3) && (
                <div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground sm:col-span-2">
                  <AlertCircle className="mr-1 inline h-3.5 w-3.5" /> A assinatura disponível nesta
                  fase é uma assinatura eletrônica simples vinculada à sessão autenticada. Não
                  substitui certificado ICP-Brasil nem assinatura qualificada.
                </div>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogGerar(false)}>
                Cancelar
              </Button>
              {guiadoGeracao && passoGeracao > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setErroGeracao(null);
                    setPassoGeracao((passo) => (passo === 3 ? 2 : 1));
                  }}
                >
                  Voltar
                </Button>
              )}
              {guiadoGeracao ? (
                <GuidedDocumentActions
                  passo={passoGeracao}
                  continuarDesabilitado={passoGeracao === 1 && !modeloDoGerador}
                  continuarTitulo={
                    passoGeracao === 1 && !modeloDoGerador
                      ? "Escolha um modelo aprovado para continuar"
                      : undefined
                  }
                  gerando={salvandoGerado}
                  gerarDesabilitado={
                    !modeloDoGerador ||
                    (processoGeracao || contratoGeracao
                      ? !modeloSelecionado ||
                        camposDoModelo.some(
                          (campo) => campo.required && !camposComplementares[campo.key]?.trim(),
                        )
                      : !tituloGerado.trim() || !conteudoGerado.trim())
                  }
                  onContinuar={() => {
                    if (passoGeracao === 1 && !modeloDoGerador) {
                      setErroGeracao(
                        "Escolha um modelo aprovado para continuar. Modelo em rascunho ou arquivado não gera documento oficial.",
                      );
                      return;
                    }
                    if (passoGeracao === 2) {
                      if (finalidadeGeracao === "aditivo" && !contratoGeracao) {
                        setErroGeracao("Vincule o contrato ou a ata do aditivo para continuar.");
                        return;
                      }
                      if (!processoGeracao && !tituloGerado.trim()) {
                        setErroGeracao("Informe o título do documento. O restante foi mantido.");
                        return;
                      }
                      if (lacunasGuiadas.length > 0) {
                        setErroGeracao(
                          `Falta preencher: ${lacunasGuiadas.join(", ")}. O restante foi mantido.`,
                        );
                        return;
                      }
                    }
                    setErroGeracao(null);
                    setPassoGeracao((passo) => (passo === 1 ? 2 : 3));
                  }}
                  onGerarIntent={() => {
                    intencaoGerarGuiadoRef.current = true;
                  }}
                />
              ) : (
                <Button
                  key="gerar-rascunho"
                  type="submit"
                  disabled={
                    salvandoGerado ||
                    (processoGeracao || contratoGeracao
                      ? !modeloSelecionado ||
                        camposDoModelo.some(
                          (campo) => campo.required && !camposComplementares[campo.key]?.trim(),
                        )
                      : !tituloGerado.trim() || !conteudoGerado.trim())
                  }
                >
                  {salvandoGerado ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FilePlus2 className="h-4 w-4" />
                  )}{" "}
                  Gerar rascunho
                </Button>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!documentoGeradoEditando}
        onOpenChange={(open) => !salvandoEdicaoGerado && !open && setDocumentoGeradoEditando(null)}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Editar rascunho documental</DialogTitle>
          </DialogHeader>
          <form onSubmit={salvarEdicaoGerado} className="space-y-4">
            <div className="space-y-1">
              <Label>Título do documento *</Label>
              <Input
                required
                minLength={2}
                maxLength={180}
                value={tituloEdicaoGerado}
                onChange={(event) => setTituloEdicaoGerado(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Conteúdo *</Label>
              <Textarea
                required
                rows={18}
                maxLength={100000}
                value={conteudoEdicaoGerado}
                onChange={(event) => setConteudoEdicaoGerado(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                A edição só fica disponível enquanto o documento não estiver aguardando aprovação,
                aprovado ou assinado.
              </p>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDocumentoGeradoEditando(null)}
                disabled={salvandoEdicaoGerado}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={
                  salvandoEdicaoGerado || !tituloEdicaoGerado.trim() || !conteudoEdicaoGerado.trim()
                }
              >
                {salvandoEdicaoGerado ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Pencil className="h-4 w-4" />
                )}{" "}
                Salvar alterações
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!modeloPrevia}
        onOpenChange={(open) => {
          if (!open) setModeloPrevia(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Prévia do modelo — {modeloPrevia?.title}</DialogTitle>
            <DialogDescription>
              Visualize o layout preenchido e confira quais variáveis serão preenchidas
              automaticamente com dados reais ou com a massa de demonstração.
            </DialogDescription>
          </DialogHeader>
          {modeloPrevia && (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Modo de preenchimento da prévia</Label>
                  <Select
                    value={previaModo}
                    onValueChange={(value) => setPreviaModo(value as "exemplo" | "real")}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="exemplo">Dados de demonstração da Secretaria</SelectItem>
                      <SelectItem value="real">Simular com dados reais cadastrados</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {previaModo === "real" && (
                  <>
                    <div className="space-y-1">
                      <Label className="text-xs">Processo (opcional)</Label>
                      <Select
                        value={previaProcessoId || "nenhum"}
                        onValueChange={(v) => setPreviaProcessoId(v === "nenhum" ? "" : v)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="nenhum">Nenhum processo</SelectItem>
                          {processosVisiveis.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.number} — {p.title}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Contrato (opcional)</Label>
                      <Select
                        value={previaContratoId || "nenhum"}
                        onValueChange={(v) => setPreviaContratoId(v === "nenhum" ? "" : v)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="nenhum">Nenhum contrato</SelectItem>
                          {contratosVisiveis.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.number} — {c.object}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Fornecedor (opcional)</Label>
                      <Select
                        value={previaFornecedorId || "nenhum"}
                        onValueChange={(v) => setPreviaFornecedorId(v === "nenhum" ? "" : v)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="nenhum">Nenhum fornecedor</SelectItem>
                          {fornecedoresVisiveis.map((f) => (
                            <SelectItem key={f.id} value={f.id}>
                              {f.trade_name || f.legal_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </>
                )}
              </div>

              <div className="max-h-[52vh] overflow-y-auto rounded-lg border bg-white p-6 text-sm leading-6 text-slate-900 shadow-inner dark:bg-slate-950 dark:text-slate-100">
                <p className="mb-4 text-center text-xs uppercase tracking-wider text-muted-foreground">
                  {selecionado.nome}
                </p>
                <h3 className="mb-4 text-center text-base font-bold">{modeloPrevia.title}</h3>
                <div className="whitespace-pre-wrap font-serif">
                  {previaModalResultado?.content ?? modeloPrevia.content}
                </div>
              </div>

              {previaModalResultado &&
                (previaModalResultado.missingKeys.length > 0 ||
                  previaModalResultado.unknownKeys.length > 0) && (
                  <Alert>
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Campos complementares ou sem correspondência automática</AlertTitle>
                    <AlertDescription className="text-xs">
                      {[
                        ...previaModalResultado.missingKeys,
                        ...previaModalResultado.unknownKeys,
                      ].join(", ")}{" "}
                      — serão solicitados ou preenchidos durante a geração do documento.
                    </AlertDescription>
                  </Alert>
                )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setModeloPrevia(null)}>
              Fechar
            </Button>
            {modeloPrevia && podeGerarDocumento && podeGerarComModelo(modeloPrevia) && (
              <Button onClick={() => usarModeloNoGerador(modeloPrevia)}>
                <FilePlus2 className="h-4 w-4" /> Usar este modelo
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!modeloExcluindo}
        onOpenChange={(open) => {
          if (!processandoExclusaoModelo && !open) setModeloExcluindo(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir modelo de documento</DialogTitle>
            <DialogDescription>
              {modeloExcluindo?.title} (v{modeloExcluindo?.version})
            </DialogDescription>
          </DialogHeader>
          {modeloExcluindo && (geradosPorModeloCount.get(modeloExcluindo.id) ?? 0) > 0 ? (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Exclusão definitiva bloqueada por rastreabilidade</AlertTitle>
              <AlertDescription className="text-sm">
                Este modelo possui <strong>{geradosPorModeloCount.get(modeloExcluindo.id)}</strong>{" "}
                documento(s) gerado(s) vinculado(s). Para não perder o vínculo histórico exigido por
                auditorias, você pode <strong>Inativar</strong> o modelo para removê-lo da lista
                ativa.
              </AlertDescription>
            </Alert>
          ) : (
            <p className="text-sm text-muted-foreground">
              Este modelo ainda não possui documentos gerados vinculados. A exclusão removerá o
              modelo e todo o seu histórico de versões permanentemente desta Secretaria.
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={processandoExclusaoModelo}
              onClick={() => setModeloExcluindo(null)}
            >
              Cancelar
            </Button>
            {modeloExcluindo && (geradosPorModeloCount.get(modeloExcluindo.id) ?? 0) > 0 ? (
              <Button
                variant="secondary"
                disabled={processandoToggleModeloId === modeloExcluindo.id}
                onClick={async () => {
                  const target = modeloExcluindo;
                  setModeloExcluindo(null);
                  await alternarAtivoModelo(target, false);
                }}
              >
                <Archive className="h-4 w-4" /> Inativar modelo
              </Button>
            ) : (
              <Button
                variant="destructive"
                disabled={processandoExclusaoModelo}
                onClick={() => void confirmarExcluirModelo()}
              >
                {processandoExclusaoModelo ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                Excluir definitivamente
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DocumentViewerSheet
        documento={documentoVisualizando}
        aberto={documentoVisualizando !== null}
        onOpenChange={(aberto) => {
          if (!aberto) setDocumentoVisualizando(null);
        }}
        onImprimir={(doc) => setDocumentoImpressao(doc)}
        onBaixarDocx={(doc) => void baixarRascunho(doc, "docx")}
        onBaixarPdf={(doc) => void baixarRascunho(doc, "pdf")}
        baixando={baixandoRascunhoId !== null}
      />

      <OfficialDossierDetailSheet
        item={dossieSelecionado}
        open={!!dossieSelecionado}
        onOpenChange={(aberto) => {
          if (!aberto) setDossieSelecionado(null);
        }}
        onBaixarPdf={handleBaixarPdfDossie}
        isDownloading={dossieSelecionado !== null && gerandoPdfDossieId === dossieSelecionado.id}
      />

      {documentoImpressao && (
        <div className="hidden print:block print:p-12">
          <div className="mx-auto max-w-4xl">
            <p className="mb-8 text-center text-sm">{selecionado.nome}</p>
            <h1 className="mb-8 text-center text-2xl font-bold">{documentoImpressao.title}</h1>
            {documentoImpressao.process_id && (
              <p className="mb-5 text-center text-sm">
                Documento vinculado ao processo de contratação.
              </p>
            )}
            <div className="whitespace-pre-wrap text-sm leading-7">
              {documentoImpressao.content_snapshot}
            </div>
            {documentoImpressao.status === "signed" && (
              <div className="mt-12 border-t pt-4 text-sm">
                <p>Assinatura eletrônica simples registrada no sistema.</p>
                <p>{documentoImpressao.signed_name}</p>
                <p>{documentoImpressao.signed_email}</p>
                <p>
                  {documentoImpressao.signed_at
                    ? new Date(documentoImpressao.signed_at).toLocaleString("pt-BR")
                    : ""}
                </p>
                {documentoImpressao.signed_pdf_sha256 && (
                  <>
                    <p>Arquivo final arquivado e conferível por SHA-256.</p>
                    <p className="break-all text-xs">
                      SHA-256: {documentoImpressao.signed_pdf_sha256}
                    </p>
                  </>
                )}
                <p className="text-xs text-muted-foreground">
                  Assinatura eletrônica simples. Não equivale à assinatura qualificada ICP-Brasil.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
      {documentoImpressao && (
        <div className="print:hidden fixed bottom-5 right-5 z-50 flex gap-2 rounded-lg border bg-background p-2 shadow-lg">
          <Button variant="outline" onClick={() => setDocumentoImpressao(null)}>
            Fechar impressão
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Salvar / imprimir PDF
          </Button>
        </div>
      )}

      <AlertDialog
        open={documentoArquivando !== null}
        onOpenChange={(open) => {
          if (!open) setDocumentoArquivando(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar documento do fornecedor?</AlertDialogTitle>
            <AlertDialogDescription>
              O documento{" "}
              <span className="font-medium text-foreground">
                {documentoArquivando?.title ?? ""}
              </span>{" "}
              será movido para o status arquivado nesta Secretaria.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const alvo = documentoArquivando;
                setDocumentoArquivando(null);
                if (alvo) void arquivarDocumento(alvo);
              }}
            >
              Arquivar documento
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
