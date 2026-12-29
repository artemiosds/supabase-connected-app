import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SupplierSelect } from "@/components/supplier-select";
import {
  createContractImportBatch,
  db,
  finishContractImportBatch,
  listContractImportBatches,
  listContractImportMappings,
  registerImportedCommitment,
  saveContractImportMapping,
  type ContractImportBatchRow,
} from "@/lib/db";
import { dataHojeLocalISO } from "@/lib/contratacao";
import { exportarCsv, type CsvColumn } from "@/lib/csv-export";
import { exportarXlsx } from "@/lib/xlsx-export";
import { IMPORT_BATCH_UNAVAILABLE_MESSAGE, isMissingSchemaError } from "@/lib/schema-fallback";
import { hasExplicitTestMarker, hasTestMarkerPrefix } from "@/lib/test-data-visibility";
import {
  applySavedMapping,
  buildImportReport,
  conferenceImport,
  extractRowValues,
  fieldsForMode,
  importTemplate,
  parseImportSheet,
  suggestColumnMapping,
  toSavedMapping,
  unmappedRequiredFields,
  IMPORT_MODE_LABELS,
  type ColumnMapping,
  type ConferencedRow,
  type ExistingCommitmentRef,
  type ExistingContractRef,
  type ExistingSupplierRef,
  type ImportField,
  type ImportMode,
  type ImportReportRow,
  type ImportSheet,
  type RowDecision,
  type RowOverrides,
  type SavedColumnMapping,
} from "@/lib/contract-import";

export type ContractImportCapabilities = {
  contractsCreate: boolean;
  contractsUpdate: boolean;
  commitmentsCreate: boolean;
};

type ImportResult = {
  batchId: string | null;
  batchUnavailable: boolean;
  importedContracts: number;
  importedCommitments: number;
  updatedContracts: number;
  skippedRows: number;
  failedRows: number;
  report: ImportReportRow[];
  hiddenTestRows: number;
};

const STATUS_LABELS: Record<ConferencedRow["status"], string> = {
  valida: "Pronta",
  aviso: "Pronta com aviso",
  erro: "Quarentena — erro",
  decisao: "Quarentena — decisão",
  ja_existe: "Já existe",
};

const ACTION_LABELS: Record<ConferencedRow["action"], string> = {
  criar_contrato: "Criar contrato",
  criar_contrato_e_empenho: "Criar contrato + empenho",
  vincular_empenho: "Vincular empenho",
  atualizar_contrato: "Atualizar contrato existente",
  atualizar_e_vincular: "Atualizar contrato + vincular empenho",
  ja_existe: "Nada a gravar",
  quarentena: "Não gravar",
};

function localMappingsKey(tenantId: string): string {
  return `primus-contract-import-mappings:${tenantId}`;
}

function readLocalMappings(tenantId: string): SavedColumnMapping[] {
  try {
    const raw = window.localStorage.getItem(localMappingsKey(tenantId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as SavedColumnMapping[]) : [];
  } catch {
    return [];
  }
}

function writeLocalMappings(tenantId: string, mappings: SavedColumnMapping[]): void {
  try {
    window.localStorage.setItem(localMappingsKey(tenantId), JSON.stringify(mappings));
  } catch {
    // Sem armazenamento local, o mapeamento vale só nesta abertura.
  }
}

function reportColumns(): CsvColumn<ImportReportRow>[] {
  return [
    { header: "Linha", value: (row) => row.line },
    { header: "Contrato", value: (row) => row.contractNumber },
    { header: "Empenho", value: (row) => row.commitmentNumber },
    { header: "Resultado", value: (row) => row.result },
    { header: "Detalhe", value: (row) => row.detail },
  ];
}

function downloadReport(report: ImportReportRow[], suffix: string): void {
  exportarCsv(`relatorio-importacao-${suffix}`, reportColumns(), report);
}

function parseStoredReport(value: unknown): ImportReportRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    return [
      {
        line: Number(record["line"]) || 0,
        contractNumber: String(record["contractNumber"] ?? ""),
        commitmentNumber: String(record["commitmentNumber"] ?? ""),
        result: String(record["result"] ?? ""),
        detail: String(record["detail"] ?? ""),
      },
    ];
  });
}

/**
 * Importação assistida de contratos/empenhos (Fase 4): upload CSV/XLSX,
 * mapeamento de colunas reutilizável, conferência obrigatória com correção
 * na tela e gravação só das linhas válidas. Erros e divergências ficam em
 * quarentena visível; nada é sobrescrito sem decisão explícita. As
 * permissões da Fase 2 são aplicadas aqui (UX) e rejeitadas no backend
 * (RLS de contracts e RPC de empenho).
 */
export function ContractImportDialog(props: {
  open: boolean;
  onClose: () => void;
  tenantId: string;
  userId: string;
  contracts: ExistingContractRef[];
  suppliers: (ExistingSupplierRef & { city?: string | null })[];
  commitments: ExistingCommitmentRef[];
  capabilities: ContractImportCapabilities;
  /** Tabela de empenhos indisponível/erro ao carregar: saldo não conferível. */
  commitmentsUnavailable?: boolean;
  showTestData: boolean;
  onImported: () => Promise<void> | void;
}) {
  const [mode, setMode] = useState<ImportMode>("contratos_empenhos");
  const [sheet, setSheet] = useState<ImportSheet | null>(null);
  const [fileName, setFileName] = useState("");
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [edits, setEdits] = useState<Record<number, Partial<Record<ImportField, string>>>>({});
  const [overrides, setOverrides] = useState<Record<number, RowOverrides>>({});
  const [expandedLine, setExpandedLine] = useState<number | null>(null);
  const [filter, setFilter] = useState<"problemas" | "todas" | "prontas">("problemas");
  const [savedMappings, setSavedMappings] = useState<SavedColumnMapping[]>([]);
  const [mappingsFromBrowser, setMappingsFromBrowser] = useState(false);
  const [mappingName, setMappingName] = useState("");
  const [batches, setBatches] = useState<ContractImportBatchRow[]>([]);
  const [batchUnavailable, setBatchUnavailable] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scopeRef = useRef({ tenantId: props.tenantId, userId: props.userId, open: props.open });
  scopeRef.current = { tenantId: props.tenantId, userId: props.userId, open: props.open };

  const canMode = (candidate: ImportMode): boolean =>
    candidate === "contratos"
      ? props.capabilities.contractsCreate
      : candidate === "empenhos"
        ? props.capabilities.commitmentsCreate
        : props.capabilities.contractsCreate || props.capabilities.commitmentsCreate;

  useEffect(() => {
    if (!props.open) return;
    setResult(null);
    let active = true;
    void (async () => {
      const [mappingsResult, batchesResult] = await Promise.all([
        listContractImportMappings(props.tenantId),
        listContractImportBatches(props.tenantId, 10),
      ]);
      if (!active) return;
      if (mappingsResult.error) {
        if (isMissingSchemaError(mappingsResult.error, ["contract_import_mappings"])) {
          setMappingsFromBrowser(true);
          setSavedMappings(readLocalMappings(props.tenantId));
        }
      } else {
        setMappingsFromBrowser(false);
        setSavedMappings(
          (mappingsResult.data ?? []).map((row) => ({
            name: row.name,
            mode: (["contratos", "contratos_empenhos", "empenhos"].includes(row.mode)
              ? row.mode
              : "contratos") as ImportMode,
            fields: (row.fields ?? {}) as SavedColumnMapping["fields"],
          })),
        );
      }
      if (batchesResult.error) {
        if (isMissingSchemaError(batchesResult.error, ["contract_import_batches"])) {
          setBatchUnavailable(true);
          setBatches([]);
        }
      } else {
        setBatchUnavailable(false);
        setBatches(batchesResult.data ?? []);
      }
    })();
    return () => {
      active = false;
    };
  }, [props.open, props.tenantId]);

  const missingRequired = sheet ? unmappedRequiredFields(mode, mapping) : [];
  const conference = useMemo(() => {
    if (!sheet || missingRequired.length > 0) return null;
    const rows = extractRowValues(sheet, mapping).map((row) => ({
      ...row,
      values: { ...row.values, ...(edits[row.line] ?? {}) },
    }));
    return conferenceImport({
      mode,
      rows,
      contracts: props.contracts,
      suppliers: props.suppliers,
      commitments: props.commitments,
      today: dataHojeLocalISO(),
      overrides,
      canUpdateContracts: props.capabilities.contractsUpdate,
    });
  }, [
    sheet,
    mapping,
    edits,
    overrides,
    mode,
    missingRequired.length,
    props.contracts,
    props.suppliers,
    props.commitments,
    props.capabilities.contractsUpdate,
  ]);

  const visibleRows = useMemo(() => {
    if (!conference) return [];
    const filtered = conference.rows.filter((row) =>
      filter === "todas"
        ? true
        : filter === "problemas"
          ? row.status === "erro" || row.status === "decisao"
          : row.status === "valida" || row.status === "aviso" || row.status === "ja_existe",
    );
    return filtered.slice(0, 300);
  }, [conference, filter]);

  function resetFileState() {
    setEdits({});
    setOverrides({});
    setExpandedLine(null);
    setResult(null);
  }

  function changeMode(next: ImportMode) {
    setMode(next);
    resetFileState();
    if (sheet) setMapping(suggestColumnMapping(sheet.headers, next));
  }

  async function handleFile(file: File) {
    setReading(true);
    try {
      const buffer =
        typeof file.arrayBuffer === "function"
          ? await file.arrayBuffer()
          : await new Promise<ArrayBuffer>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as ArrayBuffer);
              reader.onerror = () => reject(reader.error ?? new Error("Falha ao ler o arquivo."));
              reader.readAsArrayBuffer(file);
            });
      const bytes = new Uint8Array(buffer);
      const parsed = await parseImportSheet(file.name, bytes);
      setSheet(parsed);
      setFileName(file.name);
      setMapping(suggestColumnMapping(parsed.headers, mode));
      resetFileState();
      if (parsed.rows.length === 0) {
        toast.warning("A planilha tem cabeçalho, mas nenhuma linha de dados.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível ler o arquivo.");
    } finally {
      setReading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function downloadTemplate(kind: "xlsx" | "csv") {
    const template = importTemplate(mode);
    const columns: CsvColumn<string[]>[] = template.headers.map((header, index) => ({
      header,
      value: (row) => row[index] ?? "",
    }));
    if (kind === "csv") {
      exportarCsv(`modelo-importacao-${mode}`, columns, [template.example]);
    } else {
      await exportarXlsx(`modelo-importacao-${mode}`, columns, [template.example]);
    }
  }

  function applyMapping(saved: SavedColumnMapping) {
    if (!sheet) return;
    setMode(saved.mode);
    const { mapping: applied, missingFields } = applySavedMapping(sheet.headers, saved);
    setMapping({ ...suggestColumnMapping(sheet.headers, saved.mode), ...applied });
    resetFileState();
    if (missingFields.length > 0) {
      const labels = missingFields
        .map((field) => fieldsForMode(saved.mode).find((def) => def.key === field)?.label ?? field)
        .join(", ");
      toast.warning(`Mapeamento "${saved.name}" aplicado, mas o arquivo não tem: ${labels}.`);
    } else {
      toast.success(`Mapeamento "${saved.name}" aplicado.`);
    }
  }

  async function saveMapping() {
    if (!sheet) return;
    const name = mappingName.trim();
    if (!name) {
      toast.error("Dê um nome à origem para reutilizar o mapeamento (ex.: Planilha da licitação).");
      return;
    }
    const saved = toSavedMapping(name, mode, sheet.headers, mapping);
    const { error } = await saveContractImportMapping({
      tenant_id: props.tenantId,
      name: saved.name,
      mode: saved.mode,
      fields: saved.fields,
      created_by: props.userId,
      updated_by: props.userId,
    });
    if (error && !isMissingSchemaError(error, ["contract_import_mappings"])) {
      toast.error(error.message);
      return;
    }
    if (error) {
      const next = [
        ...readLocalMappings(props.tenantId).filter(
          (item) => item.name.toLocaleLowerCase("pt-BR") !== name.toLocaleLowerCase("pt-BR"),
        ),
        saved,
      ];
      writeLocalMappings(props.tenantId, next);
      setSavedMappings(next);
      setMappingsFromBrowser(true);
      toast.warning("Mapeamento salvo neste navegador. " + IMPORT_BATCH_UNAVAILABLE_MESSAGE);
      return;
    }
    setSavedMappings((current) => [
      ...current.filter(
        (item) => item.name.toLocaleLowerCase("pt-BR") !== name.toLocaleLowerCase("pt-BR"),
      ),
      saved,
    ]);
    toast.success(`Mapeamento "${name}" salvo para esta origem.`);
  }

  const summary = conference?.summary;
  const executable = conference
    ? conference.rows.filter((row) => row.action !== "quarentena" && row.action !== "ja_existe")
        .length
    : 0;
  const permissionBlock = !summary
    ? null
    : summary.empenhosACriar > 0 && props.commitmentsUnavailable
      ? "Empenhos indisponíveis nesta Secretaria (migration de empenhos pendente ou erro ao carregar); o saldo não pode ser conferido. Importe só contratos ou resolva antes."
      : summary.contratosACriar > 0 && !props.capabilities.contractsCreate
        ? "Seu perfil não tem contracts:create para criar os contratos desta planilha."
        : summary.empenhosACriar > 0 && !props.capabilities.commitmentsCreate
          ? "Seu perfil não tem commitments:create para registrar os empenhos desta planilha."
          : summary.contratosAAtualizar > 0 && !props.capabilities.contractsUpdate
            ? "Seu perfil não tem contracts:update para atualizar contratos existentes."
            : null;

  async function executeImport() {
    if (!conference || !sheet || saving) return;
    if (permissionBlock) {
      toast.error(permissionBlock);
      return;
    }
    const { tenantId, userId } = props;
    const scope = { tenantId, userId };
    const scopeStillValid = () =>
      scopeRef.current.tenantId === scope.tenantId && scopeRef.current.userId === scope.userId;
    setSaving(true);
    try {
      const sourceKind = fileName.toLocaleLowerCase("pt-BR").endsWith(".xlsx") ? "xlsx" : "csv";
      let batchId: string | null = null;
      let batchMissing = batchUnavailable;
      const batchResult = await createContractImportBatch({
        tenant_id: tenantId,
        created_by: userId,
        source_name: fileName.slice(0, 255) || "planilha",
        source_kind: sourceKind,
        mode,
        column_mapping: toSavedMapping(fileName, mode, sheet.headers, mapping).fields,
        total_rows: conference.rows.length,
      });
      if (batchResult.error) {
        if (isMissingSchemaError(batchResult.error, ["contract_import_batches"])) {
          batchMissing = true;
          setBatchUnavailable(true);
        } else {
          toast.error(`Não foi possível registrar o lote: ${batchResult.error.message}`);
          return;
        }
      } else {
        batchId = batchResult.data?.id ?? null;
      }
      if (!scopeStillValid()) {
        toast.warning(
          "A Secretaria ou a sessão mudou durante a importação. Confira o lote antes de reimportar.",
        );
        return;
      }

      const outcomes: Record<number, { result: string; detail: string }> = {};
      const createdIdByLine = new Map<number, string>();
      let importedContracts = 0;
      let importedCommitments = 0;
      let updatedContracts = 0;
      let skippedRows = 0;
      let failedRows = 0;
      let hiddenTestRows = 0;

      for (const row of conference.rows) {
        if (!scopeStillValid()) {
          outcomes[row.line] = {
            result: "interrompida",
            detail:
              "Secretaria ou sessão mudou; linha não processada. Reimporte para concluir (não duplica).",
          };
          failedRows++;
          continue;
        }
        if (row.action === "ja_existe") {
          outcomes[row.line] = {
            result: "ja_existia",
            detail: row.issues.map((issue) => issue.message).join(" "),
          };
          skippedRows++;
          continue;
        }
        if (row.action === "quarentena") {
          outcomes[row.line] = {
            result: row.status === "decisao" ? "quarentena_decisao" : "quarentena_erro",
            detail: row.issues
              .filter((issue) => issue.severity !== "aviso")
              .map((issue) => `[${issue.code}] ${issue.message}`)
              .join(" "),
          };
          failedRows++;
          continue;
        }

        const parts: string[] = [];
        let targetContractId = row.existingContractId;
        let rowFailed = false;

        if (
          (row.action === "criar_contrato" || row.action === "criar_contrato_e_empenho") &&
          row.contract
        ) {
          const payload = {
            tenant_id: tenantId,
            number: row.contract.number,
            object: row.contract.object,
            supplier_id: row.contract.supplierId,
            modality: row.contract.modality,
            instrument_type: row.contract.instrumentType,
            total_value: row.contract.totalValue,
            start_date: row.contract.startDate,
            end_date: row.contract.endDate,
            manager_name: row.contract.managerName,
            inspector_name: row.contract.inspectorName,
            ordinance: row.contract.ordinance,
            status: row.contract.status,
            notes: row.contract.notes,
            created_by: userId,
            updated_by: userId,
          };
          let insert = await db
            .from("contracts")
            .insert({ ...payload, origin: "importacao", import_batch_id: batchId } as never)
            .select("id")
            .single();
          if (insert.error && isMissingSchemaError(insert.error, ["origin", "import_batch_id"])) {
            batchMissing = true;
            insert = await db.from("contracts").insert(payload).select("id").single();
          }
          if (insert.error || !insert.data) {
            rowFailed = true;
            parts.push(
              insert.error?.code === "23505"
                ? "Contrato com este número foi criado por outra importação/cadastro; reimporte para conferir sem duplicar."
                : `Contrato não gravado: ${insert.error?.message ?? "erro desconhecido"}`,
            );
          } else {
            targetContractId = insert.data.id;
            createdIdByLine.set(row.line, insert.data.id);
            importedContracts++;
            parts.push("Contrato criado (origem: importação).");
            if (
              !props.showTestData &&
              (hasExplicitTestMarker(row.contract.number) ||
                hasTestMarkerPrefix(row.contract.object))
            ) {
              hiddenTestRows++;
            }
          }
        }

        if (
          !rowFailed &&
          (row.action === "atualizar_contrato" || row.action === "atualizar_e_vincular") &&
          row.contract &&
          targetContractId
        ) {
          const { data: updated, error } = await db
            .from("contracts")
            .update({
              object: row.contract.object,
              supplier_id: row.contract.supplierId,
              modality: row.contract.modality,
              instrument_type: row.contract.instrumentType,
              total_value: row.contract.totalValue,
              start_date: row.contract.startDate,
              end_date: row.contract.endDate,
              manager_name: row.contract.managerName,
              inspector_name: row.contract.inspectorName,
              ordinance: row.contract.ordinance,
              status: row.contract.status,
              notes: row.contract.notes,
              updated_by: userId,
            })
            .eq("tenant_id", tenantId)
            .eq("id", targetContractId)
            .select("id")
            .maybeSingle();
          if (error || !updated) {
            rowFailed = true;
            parts.push(
              `Contrato existente não atualizado: ${error?.message ?? "sem permissão ou não encontrado"}`,
            );
          } else {
            updatedContracts++;
            parts.push("Contrato existente atualizado por decisão explícita.");
          }
        }

        if (!rowFailed && row.commitment) {
          if (!targetContractId && row.plannedContractLine !== null) {
            targetContractId = createdIdByLine.get(row.plannedContractLine) ?? null;
          }
          if (!targetContractId) {
            rowFailed = true;
            parts.push(
              "Empenho não gravado: o contrato desta linha (ou da linha que o criaria) não foi gravado. Corrija e reimporte.",
            );
          } else {
            const { error } = await registerImportedCommitment({
              p_tenant_id: tenantId,
              p_contract_id: targetContractId,
              p_number: row.commitment.number,
              p_amount: row.commitment.amount,
              p_issued_on: row.commitment.issuedOn,
              p_notes: row.commitment.notes,
              p_import_batch_id: batchId,
            });
            if (error) {
              rowFailed = true;
              parts.push(`Empenho não gravado: ${error.message}`);
            } else {
              importedCommitments++;
              parts.push("Empenho registrado e vinculado.");
            }
          }
        }

        if (rowFailed) failedRows++;
        outcomes[row.line] = {
          result: rowFailed ? (parts.length > 1 ? "parcial" : "erro_gravacao") : "gravada",
          detail: parts.join(" "),
        };
      }

      const report = buildImportReport(conference.rows, outcomes);
      if (batchId) {
        const { error } = await finishContractImportBatch(batchId, tenantId, {
          imported_contracts: importedContracts,
          imported_commitments: importedCommitments,
          updated_contracts: updatedContracts,
          skipped_rows: skippedRows,
          failed_rows: failedRows,
          report,
        });
        if (error) {
          toast.warning(
            "Importação gravada, mas o fechamento do lote falhou. Baixe o relatório nesta tela.",
          );
        }
      }
      setResult({
        batchId,
        batchUnavailable: batchMissing,
        importedContracts,
        importedCommitments,
        updatedContracts,
        skippedRows,
        failedRows,
        report,
        hiddenTestRows,
      });
      if (importedContracts + importedCommitments + updatedContracts > 0) {
        await props.onImported();
      }
      toast.success(
        `Importação concluída: ${importedContracts} contrato(s), ${importedCommitments} empenho(s), ${failedRows} em quarentena.`,
      );
    } finally {
      setSaving(false);
    }
  }

  const supplierOptions = props.suppliers
    .filter((supplier) => props.showTestData || !supplier.isTest)
    .map((supplier) => ({ ...supplier, city: supplier.city ?? null }));

  return (
    <Dialog open={props.open} onOpenChange={(open) => !open && !saving && props.onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Importar contratos e empenhos de planilha</DialogTitle>
        </DialogHeader>

        <div className="space-y-5 text-sm">
          <section aria-label="Modo e arquivo" className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor="import-mode">O que a planilha contém</Label>
                <Select value={mode} onValueChange={(value) => changeMode(value as ImportMode)}>
                  <SelectTrigger id="import-mode" className="w-56">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(IMPORT_MODE_LABELS) as ImportMode[]).map((candidate) => (
                      <SelectItem key={candidate} value={candidate} disabled={!canMode(candidate)}>
                        {IMPORT_MODE_LABELS[candidate]}
                        {!canMode(candidate) ? " (sem permissão)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void downloadTemplate("xlsx")}
                >
                  <Download className="h-4 w-4" /> Modelo XLSX
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void downloadTemplate("csv")}
                >
                  <Download className="h-4 w-4" /> Modelo CSV
                </Button>
                <Button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={reading || saving}
                >
                  <Upload className="h-4 w-4" /> {reading ? "Lendo…" : "Enviar planilha"}
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.txt"
                  className="hidden"
                  aria-label="Arquivo CSV ou XLSX para importar"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void handleFile(file);
                  }}
                />
              </div>
            </div>
            <p className="text-muted-foreground">
              {mode === "empenhos"
                ? "Cada linha vincula um empenho a contrato já cadastrado, pelo número do contrato (CNPJ confere o fornecedor)."
                : mode === "contratos_empenhos"
                  ? "Cada linha cria o contrato e, se as colunas de empenho estiverem preenchidas, registra o empenho vinculado. Contrato repetido com os mesmos dados só vincula empenhos novos."
                  : "Cada linha cria um contrato. O fornecedor precisa já estar cadastrado (identificado pelo CNPJ ou nome exato)."}{" "}
              Nada é gravado antes da conferência; reimportar o mesmo arquivo não duplica.
            </p>
            {fileName && sheet && (
              <p className="flex items-center gap-2 font-medium">
                <FileSpreadsheet className="h-4 w-4" /> {fileName} — {sheet.rows.length} linha(s),{" "}
                {sheet.headers.length} coluna(s)
              </p>
            )}
            {batchUnavailable && (
              <p className="rounded-md border bg-muted/30 p-2 text-muted-foreground">
                {IMPORT_BATCH_UNAVAILABLE_MESSAGE}
              </p>
            )}
          </section>

          {sheet && (
            <section aria-label="Mapeamento de colunas" className="space-y-3">
              <h3 className="font-medium">1. Confira o mapeamento das colunas</h3>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {fieldsForMode(mode).map((field) => (
                  <div key={field.key} className="space-y-1">
                    <Label htmlFor={`map-${field.key}`}>
                      {field.label}
                      {field.required ? " *" : ""}
                    </Label>
                    <Select
                      value={mapping[field.key] === undefined ? "none" : String(mapping[field.key])}
                      onValueChange={(value) =>
                        setMapping((current) => {
                          const next = { ...current };
                          if (value === "none") delete next[field.key];
                          else next[field.key] = Number(value);
                          return next;
                        })
                      }
                    >
                      <SelectTrigger id={`map-${field.key}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Não usar coluna</SelectItem>
                        {sheet.headers.map((header, index) => (
                          <SelectItem key={`${header}-${index}`} value={String(index)}>
                            {header}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
              {missingRequired.length > 0 && (
                <p className="text-destructive">
                  Mapeie as colunas obrigatórias:{" "}
                  {missingRequired
                    .map(
                      (field) =>
                        fieldsForMode(mode).find((def) => def.key === field)?.label ?? field,
                    )
                    .join(", ")}
                  .
                </p>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor="mapping-name">Nome da origem (para reutilizar)</Label>
                  <Input
                    id="mapping-name"
                    value={mappingName}
                    onChange={(event) => setMappingName(event.target.value)}
                    placeholder="Ex.: Planilha da licitação"
                    className="w-64"
                  />
                </div>
                <Button type="button" variant="outline" onClick={() => void saveMapping()}>
                  Salvar mapeamento
                </Button>
                {savedMappings.length > 0 && (
                  <div className="space-y-1">
                    <Label htmlFor="saved-mapping">Aplicar mapeamento salvo</Label>
                    <Select
                      onValueChange={(name) => {
                        const saved = savedMappings.find((item) => item.name === name);
                        if (saved) applyMapping(saved);
                      }}
                    >
                      <SelectTrigger id="saved-mapping" className="w-64">
                        <SelectValue placeholder="Escolher origem…" />
                      </SelectTrigger>
                      <SelectContent>
                        {savedMappings.map((saved) => (
                          <SelectItem key={saved.name} value={saved.name}>
                            {saved.name} ({IMPORT_MODE_LABELS[saved.mode]})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              {mappingsFromBrowser && (
                <p className="text-muted-foreground">
                  Mapeamentos salvos neste navegador enquanto a migration da Fase 4 não é aplicada.
                </p>
              )}
            </section>
          )}

          {conference && summary && (
            <section aria-label="Conferência" className="space-y-3">
              <h3 className="font-medium">2. Conferência antes de gravar</h3>
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">{summary.total} linha(s)</Badge>
                <Badge>{summary.contratosACriar} contrato(s) a criar</Badge>
                <Badge>{summary.empenhosACriar} empenho(s) a registrar</Badge>
                {summary.contratosAAtualizar > 0 && (
                  <Badge variant="outline">{summary.contratosAAtualizar} atualização(ões)</Badge>
                )}
                <Badge variant="outline">{summary.jaExistem} já existe(m)</Badge>
                {summary.erros + summary.decisoes > 0 && (
                  <Badge variant="destructive">
                    {summary.erros + summary.decisoes} em quarentena
                  </Badge>
                )}
              </div>
              <p className="text-muted-foreground">
                Linhas prontas gravam; quarentena não grava nem altera o existente. Corrija na tela
                (botão Corrigir) ou reenvie o arquivo corrigido — a conferência refaz na hora.
              </p>
              {permissionBlock && <p className="text-destructive">{permissionBlock}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="conference-filter">Mostrar</Label>
                <Select value={filter} onValueChange={(value) => setFilter(value as typeof filter)}>
                  <SelectTrigger id="conference-filter" className="w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="problemas">Só quarentena</SelectItem>
                    <SelectItem value="prontas">Só prontas/já existem</SelectItem>
                    <SelectItem value="todas">Todas</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => downloadReport(buildImportReport(conference.rows), "conferencia")}
                >
                  <Download className="h-4 w-4" /> Relatório da conferência
                </Button>
              </div>
              {visibleRows.length === 0 && (
                <p className="text-muted-foreground">Nenhuma linha neste filtro.</p>
              )}
              <ul className="space-y-2">
                {visibleRows.map((row) => (
                  <li key={row.line} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">Linha {row.line}</span>
                      <span>{row.values.contract_number.trim() || "(sem número)"}</span>
                      {row.values.commitment_number.trim() && (
                        <span className="text-muted-foreground">
                          empenho {row.values.commitment_number.trim()}
                        </span>
                      )}
                      <Badge
                        variant={
                          row.status === "erro" || row.status === "decisao"
                            ? "destructive"
                            : row.status === "ja_existe"
                              ? "outline"
                              : "secondary"
                        }
                      >
                        {STATUS_LABELS[row.status]}
                      </Badge>
                      <span className="text-muted-foreground">{ACTION_LABELS[row.action]}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="ml-auto"
                        onClick={() =>
                          setExpandedLine((current) => (current === row.line ? null : row.line))
                        }
                      >
                        {expandedLine === row.line ? "Fechar correção" : "Corrigir"}
                      </Button>
                    </div>
                    {row.issues.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {row.issues.map((issue, index) => (
                          <li
                            key={`${issue.code}-${index}`}
                            className={
                              issue.severity === "aviso"
                                ? "text-muted-foreground"
                                : "text-destructive"
                            }
                          >
                            {issue.message}
                            {issue.suggestion ? (
                              <span className="text-muted-foreground"> {issue.suggestion}</span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                    {row.issues.some((issue) => issue.code === "vencimento_passado") && (
                      <label className="mt-2 flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={overrides[row.line]?.confirmPastEnd === true}
                          onChange={(event) =>
                            setOverrides((current) => ({
                              ...current,
                              [row.line]: {
                                ...current[row.line],
                                confirmPastEnd: event.target.checked,
                              },
                            }))
                          }
                        />
                        Importar mesmo vencido (contrato histórico)
                      </label>
                    )}
                    {row.issues.some((issue) => issue.code === "duplicado_divergente") && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Label htmlFor={`decision-${row.line}`}>Decisão sobre a divergência</Label>
                        <Select
                          value={overrides[row.line]?.decision ?? "quarentena"}
                          onValueChange={(value) =>
                            setOverrides((current) => ({
                              ...current,
                              [row.line]: {
                                ...current[row.line],
                                decision: value as RowDecision,
                              },
                            }))
                          }
                        >
                          <SelectTrigger id={`decision-${row.line}`} className="w-80">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="quarentena">
                              Manter em quarentena (não gravar)
                            </SelectItem>
                            {row.commitment !== null || mode === "contratos_empenhos" ? (
                              <SelectItem value="vincular_sem_alterar">
                                Vincular só o empenho, sem alterar o contrato
                              </SelectItem>
                            ) : null}
                            <SelectItem
                              value="atualizar_existente"
                              disabled={!props.capabilities.contractsUpdate}
                            >
                              Atualizar o contrato existente com a planilha
                              {!props.capabilities.contractsUpdate ? " (sem contracts:update)" : ""}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    {expandedLine === row.line && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {fieldsForMode(mode).map((field) => (
                          <div key={field.key} className="space-y-1">
                            <Label htmlFor={`edit-${row.line}-${field.key}`}>{field.label}</Label>
                            <Input
                              id={`edit-${row.line}-${field.key}`}
                              value={edits[row.line]?.[field.key] ?? row.values[field.key]}
                              onChange={(event) =>
                                setEdits((current) => ({
                                  ...current,
                                  [row.line]: {
                                    ...current[row.line],
                                    [field.key]: event.target.value,
                                  },
                                }))
                              }
                            />
                          </div>
                        ))}
                        {mode !== "empenhos" && (
                          <div className="space-y-1">
                            <Label>Ou escolher fornecedor cadastrado</Label>
                            <SupplierSelect
                              suppliers={supplierOptions}
                              value={overrides[row.line]?.supplierId ?? ""}
                              onValueChange={(supplierId) =>
                                setOverrides((current) => ({
                                  ...current,
                                  [row.line]: { ...current[row.line], supplierId },
                                }))
                              }
                              emptyOption={{ value: "", label: "Usar CNPJ/nome da planilha" }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {conference.rows.length > visibleRows.length && filter === "todas" && (
                <p className="text-muted-foreground">
                  Mostrando as primeiras {visibleRows.length} de {conference.rows.length} linhas; os
                  totais e a gravação consideram todas.
                </p>
              )}
            </section>
          )}

          {result && (
            <section
              aria-label="Resultado da importação"
              className="space-y-2 rounded-md border p-3"
            >
              <h3 className="font-medium">Resultado</h3>
              <p>
                {result.importedContracts} contrato(s) criado(s), {result.updatedContracts}{" "}
                atualizado(s), {result.importedCommitments} empenho(s) registrado(s),{" "}
                {result.skippedRows} linha(s) já existia(m), {result.failedRows} em quarentena.
              </p>
              {result.batchId ? (
                <p className="text-muted-foreground">
                  Lote {result.batchId} registrado com autor, data, totais e relatório.
                </p>
              ) : (
                <p className="text-muted-foreground">
                  Lote não registrado no banco (migration da Fase 4 pendente); baixe o relatório
                  para guardar a conferência.
                </p>
              )}
              {result.hiddenTestRows > 0 && (
                <p className="text-muted-foreground">
                  {result.hiddenTestRows} contrato(s) importado(s) têm marcador de teste e ficam
                  ocultos até ativar “Mostrar dados de teste”.
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  downloadReport(result.report, result.batchId?.slice(0, 8) ?? "resultado")
                }
              >
                <Download className="h-4 w-4" /> Baixar relatório do lote
              </Button>
            </section>
          )}

          {batches.length > 0 && (
            <section aria-label="Lotes recentes" className="space-y-2">
              <h3 className="font-medium">Lotes recentes nesta Secretaria</h3>
              <ul className="space-y-1">
                {batches.map((batch) => (
                  <li
                    key={batch.id}
                    className="flex flex-wrap items-center gap-2 rounded-md border p-2"
                  >
                    <span className="font-medium">
                      {new Date(batch.created_at).toLocaleString("pt-BR")}
                    </span>
                    <span>{batch.source_name}</span>
                    <span className="text-muted-foreground">
                      {IMPORT_MODE_LABELS[batch.mode as ImportMode] ?? batch.mode} ·{" "}
                      {batch.imported_contracts} contrato(s), {batch.imported_commitments}{" "}
                      empenho(s), {batch.failed_rows} falha(s) de {batch.total_rows} linha(s) ·
                      autor{" "}
                      {batch.created_by === props.userId ? "você" : batch.created_by.slice(0, 8)}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="ml-auto"
                      onClick={() =>
                        downloadReport(parseStoredReport(batch.report), batch.id.slice(0, 8))
                      }
                    >
                      <Download className="h-4 w-4" /> Relatório
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={props.onClose} disabled={saving}>
            Fechar
          </Button>
          <Button
            type="button"
            onClick={() => void executeImport()}
            disabled={
              !conference ||
              executable === 0 ||
              saving ||
              permissionBlock !== null ||
              result !== null
            }
          >
            {saving
              ? "Gravando…"
              : executable > 0
                ? `Gravar ${executable} linha(s) pronta(s)`
                : "Gravar linhas prontas"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
