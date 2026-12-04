import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FileDown,
  Loader2,
  Save,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/db";
import {
  diagnosticarConformidadeContratoPncp,
  diagnosticarConformidadeProcessoPncp,
  type PncpComplianceStatus,
} from "@/lib/pncp-compliance-helper";
import { baixarPdfCertidaoConformidadePncp } from "@/lib/pncp-compliance-pdf-helper";

export interface PncpComplianceMirrorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  tenantName: string;
  tipo: "contrato" | "processo";
  dados: {
    id: string;
    numero: string;
    objeto: string;
    modalidade: string;
    instrumentoTipo?: string | undefined;
    dataAssinatura?: string | undefined;
    status: string;
    pncpControlNumber?: string | null | undefined;
    pncpPublishedAt?: string | null | undefined;
    pncpUrl?: string | null | undefined;
    pncpEnvironment?: string | null | undefined;
    estagio?: string | undefined;
  };
  dataReferenciaISO?: string | undefined;
  onAtualizado?: (() => void) | undefined;
  onAbrirExportacaoJson?: (() => void) | undefined;
}

const CONTRACT_STATUS_LABELS: Record<PncpComplianceStatus, string> = {
  publicado: "Publicado no PNCP",
  em_prazo: "No Prazo Legal",
  atencao_prazo: "Atenção ao Prazo",
  atrasado_critico: "Atraso Crítico (Art. 94)",
  nao_iniciado: "Aguardando Assinatura",
};

function sanitizeExternalHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function PncpComplianceMirrorDialog({
  open,
  onOpenChange,
  tenantId,
  tenantName,
  tipo,
  dados,
  dataReferenciaISO,
  onAtualizado,
  onAbrirExportacaoJson,
}: PncpComplianceMirrorDialogProps) {
  const [controlNumberInput, setControlNumberInput] = useState(dados.pncpControlNumber ?? "");
  const [publishedAtInput, setPublishedAtInput] = useState(
    dados.pncpPublishedAt?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
  );
  const [urlInput, setUrlInput] = useState(dados.pncpUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  useEffect(() => {
    if (!open) return;
    setControlNumberInput(dados.pncpControlNumber ?? "");
    setPublishedAtInput(
      dados.pncpPublishedAt?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
    );
    setUrlInput(dados.pncpUrl ?? "");
  }, [open, dados.id, dados.pncpControlNumber, dados.pncpPublishedAt, dados.pncpUrl]);

  const diagContrato = useMemo(() => {
    if (tipo !== "contrato") return null;
    return diagnosticarConformidadeContratoPncp({
      contratoId: dados.id,
      contratoNumero: dados.numero,
      modalidade: dados.modalidade,
      instrumentoTipo: dados.instrumentoTipo,
      dataAssinatura: dados.dataAssinatura ?? null,
      numeroControlePncp: dados.pncpControlNumber,
      dataPublicacaoPncp: dados.pncpPublishedAt,
      dataReferenciaISO,
    });
  }, [tipo, dados, dataReferenciaISO]);

  const diagProcesso = useMemo(() => {
    if (tipo !== "processo") return null;
    return diagnosticarConformidadeProcessoPncp({
      processoId: dados.id,
      processoNumero: dados.numero,
      modalidade: dados.modalidade,
      estagio: dados.estagio ?? dados.status,
      numeroControlePncp: dados.pncpControlNumber,
    });
  }, [tipo, dados]);

  const isPublicado = diagContrato?.status === "publicado" || diagProcesso?.publicado === true;

  const badgeLabel = diagContrato
    ? CONTRACT_STATUS_LABELS[diagContrato.status]
    : diagProcesso?.publicado
      ? "Publicado no PNCP"
      : "Publicação Pendente";

  const badgeVariant = diagContrato
    ? diagContrato.badgeVariant
    : (diagProcesso?.badgeVariant ?? "outline");

  const safePncpUrl = sanitizeExternalHttpUrl(dados.pncpUrl);

  const handleSalvarRegistroPncp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const ctrl = controlNumberInput.trim();
    if (!ctrl) {
      toast.error("Informe o Número de Controle PNCP para registrar.");
      return;
    }

    setSaving(true);
    try {
      const targetTable = tipo === "contrato" ? "contracts" : "procurement_processes";
      const { error } = await db
        .from(targetTable)
        .update({
          pncp_control_number: ctrl,
          pncp_published_at: publishedAtInput
            ? `${publishedAtInput.slice(0, 10)}T00:00:00Z`
            : new Date().toISOString(),
          pncp_url: urlInput.trim() || null,
          pncp_environment: dados.pncpEnvironment || "producao",
        })
        .eq("tenant_id", tenantId)
        .eq("id", dados.id);

      if (error) {
        throw error;
      }

      toast.success("Registro oficial do PNCP salvo com sucesso!");
      onAtualizado?.();
    } catch (err) {
      console.error("Erro ao salvar registro PNCP:", err);
      toast.error(
        err instanceof Error ? err.message : "Não foi possível salvar o registro no PNCP.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleExportarPacoteJson = () => {
    if (onAbrirExportacaoJson) {
      onAbrirExportacaoJson();
      return;
    }
    const payload = {
      orgao: tenantName,
      tipo,
      dados,
      diagnostico: diagContrato ?? diagProcesso,
      geradoEm: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `PNCP_${tipo}_${dados.numero.replace(/[^a-zA-Z0-9_-]/g, "_")}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Pacote JSON de pré-validação PNCP exportado!");
  };

  const handleEmitirCertidaoPdf = async () => {
    const diag = diagContrato ?? diagProcesso;
    if (!diag || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      await baixarPdfCertidaoConformidadePncp(
        {
          tipo,
          numero: dados.numero,
          objeto: dados.objeto,
          modalidade: dados.modalidade,
          instrumentoTipo: dados.instrumentoTipo,
          dataAssinatura: dados.dataAssinatura,
          pncpControlNumber: dados.pncpControlNumber,
          pncpPublishedAt: dados.pncpPublishedAt,
          pncpUrl: dados.pncpUrl,
          diagnostico: diag,
        },
        {
          tenantId,
          tenantName,
        },
      );
      toast.success("Certidão de Conformidade PNCP baixada em PDF timbrado!");
    } catch (err) {
      console.error("Erro ao gerar certidão PNCP:", err);
      toast.error("Não foi possível gerar a Certidão de Conformidade PNCP.");
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] max-w-2xl flex-col overflow-hidden p-0">
        <DialogHeader className="border-b px-6 py-4">
          <div className="flex flex-wrap items-start justify-between gap-2 pr-6">
            <div className="space-y-1">
              <DialogTitle className="flex items-center gap-2 text-base">
                <FileCheck2 className="h-5 w-5 text-primary" aria-hidden />
                Espelho de Conformidade PNCP (Lei nº 14.133/2021)
              </DialogTitle>
              <DialogDescription className="text-xs">
                {tipo === "contrato" ? "Instrumento" : "Processo"} <strong>{dados.numero}</strong> ·{" "}
                {tenantName}
              </DialogDescription>
            </div>
            <Badge variant={badgeVariant} className="text-xs">
              {badgeLabel}
            </Badge>
          </div>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
          <div className="rounded-lg border bg-muted/20 p-3 text-xs">
            <p className="font-medium text-foreground">{dados.objeto}</p>
            <p className="mt-1 text-muted-foreground">
              Modalidade: {dados.modalidade}
              {dados.dataAssinatura ? ` · Assinatura: ${dados.dataAssinatura}` : ""}
            </p>
          </div>

          {/* Alerta de Auditoria Legal */}
          {diagContrato?.status === "atrasado_critico" && (
            <Alert variant="destructive">
              <ShieldAlert className="h-4 w-4" />
              <AlertTitle className="text-xs font-semibold">
                Risco de Ineficácia Jurídica (Art. 94, § 1º da Lei 14.133/2021)
              </AlertTitle>
              <AlertDescription className="text-xs">
                Nos termos do Art. 94 da Lei 14.133/2021, a divulgação no PNCP é condição
                indispensável para a eficácia do contrato e seus aditivos. Este instrumento está com{" "}
                <strong>
                  {Math.abs(diagContrato.diasUteisRestantes ?? 0)} dia(s) úteis em atraso
                </strong>{" "}
                (limite em {diagContrato.dataLimitePublicacao}).
              </AlertDescription>
            </Alert>
          )}

          {(diagContrato?.status === "em_prazo" || diagContrato?.status === "atencao_prazo") && (
            <Alert className="border-sky-500/30 bg-sky-500/10 text-sky-950 dark:text-sky-200">
              <AlertTriangle className="h-4 w-4 text-sky-600" />
              <AlertTitle className="text-xs font-semibold">{diagContrato.amparoLegal}</AlertTitle>
              <AlertDescription className="text-xs">
                Prazo legal de <strong>{diagContrato.prazoLegalDiasUteis} dias úteis</strong> com
                data limite calculada em <strong>{diagContrato.dataLimitePublicacao}</strong>.
                Restam <strong>{diagContrato.diasUteisRestantes} dia(s) úteis</strong> para
                divulgação obrigatória no PNCP.
              </AlertDescription>
            </Alert>
          )}

          {diagContrato?.status === "nao_iniciado" && (
            <Alert>
              <AlertDescription className="text-xs">{diagContrato.mensagem}</AlertDescription>
            </Alert>
          )}

          {diagProcesso && !diagProcesso.publicado && (
            <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <AlertTitle className="text-xs font-semibold">{diagProcesso.amparoLegal}</AlertTitle>
              <AlertDescription className="text-xs">{diagProcesso.mensagem}</AlertDescription>
            </Alert>
          )}

          {/* Bloco de Informações Oficiais PNCP */}
          {isPublicado ? (
            <div className="space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" aria-hidden />
                Publicação Oficial Confirmada no Portal PNCP
              </div>
              <div className="grid gap-3 text-xs sm:grid-cols-3">
                <div>
                  <span className="block text-muted-foreground">Número de Controle PNCP</span>
                  <strong className="font-mono text-foreground">
                    {dados.pncpControlNumber || "Registrado"}
                  </strong>
                </div>
                <div>
                  <span className="block text-muted-foreground">Data da Publicação</span>
                  <strong className="text-foreground">
                    {dados.pncpPublishedAt?.slice(0, 10) || "Não informada"}
                  </strong>
                </div>
                <div>
                  <span className="block text-muted-foreground">Ambiente</span>
                  <strong className="text-foreground">
                    {dados.pncpEnvironment === "treinamento" ? "Treinamento" : "Produção"}
                  </strong>
                </div>
              </div>
              {safePncpUrl && (
                <div>
                  <Button
                    asChild
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5 text-xs"
                  >
                    <a href={safePncpUrl} target="_blank" rel="noopener noreferrer">
                      Acessar no Portal PNCP
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    </a>
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <form
              onSubmit={handleSalvarRegistroPncp}
              className="space-y-3 rounded-lg border bg-card p-4"
            >
              <div>
                <h4 className="text-xs font-semibold">Registrar Publicação Realizada no PNCP</h4>
                <p className="text-xs text-muted-foreground">
                  Caso a divulgação já tenha sido efetuada diretamente no Portal Nacional, informe
                  os dados oficiais abaixo para atualizar a conformidade.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="pncp-control-number" className="text-xs">
                    Número de Controle PNCP *
                  </Label>
                  <Input
                    id="pncp-control-number"
                    value={controlNumberInput}
                    onChange={(e) => setControlNumberInput(e.target.value)}
                    placeholder="Ex: 1505304-2-000012/2026"
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pncp-published-at" className="text-xs">
                    Data da Publicação
                  </Label>
                  <Input
                    id="pncp-published-at"
                    type="date"
                    value={publishedAtInput}
                    onChange={(e) => setPublishedAtInput(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="pncp-portal-url" className="text-xs">
                    Link no Portal PNCP (URL)
                  </Label>
                  <Input
                    id="pncp-portal-url"
                    type="url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://pncp.gov.br/app/contratos/..."
                    className="h-8 text-xs"
                  />
                </div>
              </div>
              <Button type="submit" size="sm" disabled={saving} className="gap-1.5 text-xs">
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                  <Save className="h-3.5 w-3.5" aria-hidden />
                )}
                Salvar Registro PNCP
              </Button>
            </form>
          )}
        </div>

        <DialogFooter className="gap-2 border-t px-6 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isGeneratingPdf}
            onClick={() => void handleEmitirCertidaoPdf()}
            className="gap-1.5 text-xs"
          >
            {isGeneratingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <FileDown className="h-3.5 w-3.5" aria-hidden />
            )}
            Emitir Certidão Oficial (PDF)
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isGeneratingPdf}
            onClick={handleExportarPacoteJson}
            className="gap-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            Exportação / Pré-validação do Pacote JSON
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={isGeneratingPdf}
            onClick={() => onOpenChange(false)}
          >
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
