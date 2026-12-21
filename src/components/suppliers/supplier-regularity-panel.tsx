import { useState, useEffect, useCallback } from "react";
import {
  ShieldAlert,
  ShieldCheck,
  PlusCircle,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Building2,
  Copy,
  Download,
  FileCheck,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  FileBadge,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Textarea } from "@/components/ui/textarea";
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
import {
  listarVerificacoesRegularidade,
  registrarVerificacaoRegularidade,
  rotuloStatusRegularidade,
  FONTES_OFICIAIS,
  type SupplierRegularityCheck,
  type RegularitySource,
  type RegularityStatus,
} from "@/lib/supplier-regularity";
import {
  calcularCnpjMatriz,
  consultarRegularidadeAutomatica,
  ehCnpjFilial,
  type SimplesNacionalInfo,
} from "@/lib/supplier-regularity-lookup";
import {
  baixarPdfBase64Certidao,
  consultarCertidoesViaServidor,
  consultarInscricaoEstadualViaServidor,
  testarConexaoFiscalApiServidor,
  type TipoCertidaoFiscal,
} from "@/lib/fiscalapi-client";
import { lerArquivoCertidaoPdf } from "@/lib/certificate-pdf-reader";
import { UFS_BRASIL } from "@/lib/inscricao-estadual";
import { dataHojeLocalISO, formatarData } from "@/lib/contratacao";
import { formatarCnpj } from "@/lib/cnpj";
import { useTenant } from "@/hooks/use-tenant";
import { PublicIntelligenceDialog } from "@/components/shared/public-intelligence-dialog";

interface SupplierRegularityPanelProps {
  tenantId: string;
  supplierId: string;
  supplierCnpj: string;
  supplierName?: string | undefined;
  supplierUf?: string | null | undefined;
  canEdit?: boolean;
  onSolicitarAnaliseIa?: ((prompt: string) => void) | undefined;
}

export function SupplierRegularityPanel({
  tenantId,
  supplierId,
  supplierCnpj,
  supplierName,
  supplierUf,
  canEdit = true,
  onSolicitarAnaliseIa,
}: SupplierRegularityPanelProps) {
  const { selecionado } = useTenant();
  const [verificacoes, setVerificacoes] = useState<SupplierRegularityCheck[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  // Modal de registro
  const [modalAberta, setModalAberta] = useState(false);
  const [fonte, setFonte] = useState<RegularitySource>("rfb_cnpj");
  const [status, setStatus] = useState<RegularityStatus>("regular");
  const [certidaoNumero, setCertidaoNumero] = useState("");
  const [validade, setValidade] = useState("");
  const [evidenciaUrl, setEvidenciaUrl] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [exigeProvidencia, setExigeProvidencia] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [consultandoAuto, setConsultandoAuto] = useState(false);
  const [modalFiscalAberta, setModalFiscalAberta] = useState(false);
  const [consultandoFiscal, setConsultandoFiscal] = useState(false);
  const [confirmoCustoFiscal, setConfirmoCustoFiscal] = useState(false);
  const [ufConsultaFiscal, setUfConsultaFiscal] = useState((supplierUf ?? "").trim().toUpperCase());
  const [simplesInfo, setSimplesInfo] = useState<SimplesNacionalInfo | null>(null);
  const [pdfsBase64Sessao, setPdfsBase64Sessao] = useState<
    Record<string, { base64: string; fileName: string }>
  >({});
  const [pdfHashesSessao, setPdfHashesSessao] = useState<
    Array<{ fileName: string; sha256: string; sourceLabel: string }>
  >([]);
  const [lendoPdfCertidao, setLendoPdfCertidao] = useState(false);
  const [saldoFiscalApi, setSaldoFiscalApi] = useState<{
    consultasRestantes?: number | null;
    disponivel?: number | null;
  } | null>(null);
  const [consultandoIe, setConsultandoIe] = useState(false);
  const [resultadoIe, setResultadoIe] = useState<string | null>(null);
  const [gerandoCapaPdf, setGerandoCapaPdf] = useState(false);

  const isFilial = ehCnpjFilial(supplierCnpj);
  const cnpjMatriz = calcularCnpjMatriz(supplierCnpj);

  useEffect(() => {
    setUfConsultaFiscal((supplierUf ?? "").trim().toUpperCase());
    setSimplesInfo(null);
    setPdfsBase64Sessao({});
    setPdfHashesSessao([]);
    setResultadoIe(null);
    setSaldoFiscalApi(null);
  }, [supplierId, supplierUf]);

  const carregar = useCallback(async () => {
    try {
      setLoading(true);
      setErro(null);
      const lista = await listarVerificacoesRegularidade(tenantId, supplierId);
      setVerificacoes(lista);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao carregar verificações de regularidade.");
    } finally {
      setLoading(false);
    }
  }, [tenantId, supplierId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSalvando(true);
      await registrarVerificacaoRegularidade({
        tenantId,
        supplierId,
        source: fonte,
        status,
        certificateNumber: certidaoNumero.trim() || undefined,
        validUntil: validade || undefined,
        evidenceUrl: evidenciaUrl.trim() || undefined,
        notes: observacoes.trim() || undefined,
        requiresAction: exigeProvidencia,
      });

      setModalAberta(false);
      setCertidaoNumero("");
      setValidade("");
      setEvidenciaUrl("");
      setObservacoes("");
      setExigeProvidencia(false);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao registrar verificação de regularidade.");
    } finally {
      setSalvando(false);
    }
  };

  const handleConsultaAutomatica = async () => {
    const cleanCnpj = supplierCnpj.replace(/\D/g, "");
    if (cleanCnpj.length !== 14) {
      toast.info("Consulta automática indisponível sem CNPJ numérico válido.");
      return;
    }
    try {
      setConsultandoAuto(true);
      setErro(null);
      const res = await consultarRegularidadeAutomatica({ tenantId, cnpj: cleanCnpj });
      if (res.simplesNacional) {
        setSimplesInfo(res.simplesNacional);
      }
      if (res.uf && !ufConsultaFiscal) {
        setUfConsultaFiscal(res.uf);
      }
      if (res.checks.length === 0) {
        toast.warning(res.warnings[0] || "Nenhum portal respondeu à consulta automática.");
        return;
      }
      await Promise.all(
        res.checks.map((item) =>
          registrarVerificacaoRegularidade({
            tenantId,
            supplierId,
            source: item.source,
            sourceLabel: item.sourceLabel,
            status: item.status,
            certificateNumber: item.certificateNumber ?? undefined,
            validUntil: item.validUntil ?? undefined,
            evidenceUrl: item.evidenceUrl ?? undefined,
            notes: item.notes,
            requiresAction: item.requiresAction,
          }),
        ),
      );
      await carregar();
      const irregulares = res.checks.filter((c) => c.status === "irregular").length;
      if (irregulares > 0) {
        toast.error(
          `${res.checks.length} fonte(s) registrada(s): ${irregulares} apontou/apontaram ocorrência ou restrição!`,
        );
      } else {
        toast.success(
          `${res.checks.length} verificação(ões) oficial(is) registrada(s) automaticamente (TCU/CNJ/CEIS/CNEP/RFB).`,
        );
      }
      if (res.warnings.length > 0) {
        toast.warning(res.warnings.join(" "));
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Falha na consulta automática de regularidade.";
      setErro(msg);
      toast.error(msg);
    } finally {
      setConsultandoAuto(false);
    }
  };

  const handleConsultaFiscalApi = async (tipos: TipoCertidaoFiscal[]) => {
    const cleanCnpj = supplierCnpj.replace(/\D/g, "");
    if (cleanCnpj.length !== 14) {
      toast.error("Esta consulta exige CNPJ válido com 14 dígitos.");
      return;
    }
    if (!confirmoCustoFiscal) {
      toast.warning("Marque a confirmação de consulta na conta FiscalAPI antes de prosseguir.");
      return;
    }
    if (tipos.includes("estadual") && ufConsultaFiscal.length !== 2) {
      toast.warning("Selecione a UF do fornecedor para consultar a CND Estadual.");
      return;
    }
    try {
      setConsultandoFiscal(true);
      setErro(null);
      const resposta = await consultarCertidoesViaServidor({
        tenantId,
        cnpj: cleanCnpj,
        tipos,
        uf: ufConsultaFiscal || undefined,
        confirmoCusto: true,
      });

      if (resposta.simplesNacional) {
        setSimplesInfo(resposta.simplesNacional);
      }

      const resultados = resposta.results ?? [];
      const sucessoCount = resultados.filter((r) => r.sucesso).length;
      const avisoSemChave = resultados.find((r) => !r.sucesso);

      if (!resposta.hasKey || (sucessoCount === 0 && avisoSemChave)) {
        toast.warning(
          avisoSemChave?.mensagem ||
            "Chave FiscalAPI não configurada no cofre desta Secretaria (Configurações → Integrações).",
        );
        return;
      }

      const validos = resultados.filter((r) => r.sucesso);
      const novosPdfs: Record<string, { base64: string; fileName: string }> = {};
      for (const item of validos) {
        if (item.pdfBase64) {
          const chaveMem = `${item.fonte}|${item.numeroCertidao ?? ""}`;
          novosPdfs[chaveMem] = {
            base64: item.pdfBase64,
            fileName: `certidao-${item.tipo}-${cleanCnpj}-${dataHojeLocalISO()}.pdf`,
          };
        }
      }
      if (Object.keys(novosPdfs).length > 0) {
        setPdfsBase64Sessao((prev) => ({ ...prev, ...novosPdfs }));
      }

      await Promise.all(
        validos.map((item) =>
          registrarVerificacaoRegularidade({
            tenantId,
            supplierId,
            source: item.fonte,
            sourceLabel: item.fonteRotulo,
            status: item.status,
            certificateNumber: item.numeroCertidao ?? undefined,
            validUntil: item.validadeData ?? undefined,
            evidenceUrl: item.pdfDownloadUrl ?? undefined,
            notes: `${item.situacaoTexto}${item.emissaoData ? ` (Emissão: ${item.emissaoData})` : ""}`,
            requiresAction: item.status === "irregular",
          }),
        ),
      );
      await carregar();
      setModalFiscalAberta(false);
      setConfirmoCustoFiscal(false);

      const irregulares = validos.filter((v) => v.status === "irregular").length;
      if (irregulares > 0) {
        toast.error(
          `${validos.length} certidão(ões) registrada(s): ${irregulares} apontou/apontaram restrição.`,
        );
      } else {
        toast.success(`${validos.length} certidão(ões) oficial(is) consultada(s) e registrada(s)!`);
      }
      if (avisoSemChave) {
        toast.warning(avisoSemChave.mensagem);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Falha ao consultar certidões oficiais.";
      setErro(msg);
      toast.error(msg);
    } finally {
      setConsultandoFiscal(false);
    }
  };

  const handleGerarCapaPdf = async () => {
    if (gerandoCapaPdf || verificacoes.length === 0) return;
    setGerandoCapaPdf(true);
    try {
      const { buildSupplierRegularityCoverText } =
        await import("@/lib/supplier-regularity-cover-pdf-helper");
      const [{ carregarTimbradoSecretaria }, { buildDocxFromText, docxToModel, renderPdf }] =
        await Promise.all([import("@/lib/document-branding"), import("@/lib/docx-engine")]);

      const tenantName = selecionado?.nome || "Secretaria Municipal de Saúde";
      const branding = await carregarTimbradoSecretaria(tenantId, tenantName);
      const coverText = buildSupplierRegularityCoverText({
        tenantName,
        supplierName: supplierName || "Fornecedor Cadastrado",
        supplierCnpj,
        checks: verificacoes,
        pdfHashes: pdfHashesSessao,
        generatedAt: new Date(),
      });
      const title = `Capa de Regularidade Fiscal — ${formatarCnpj(supplierCnpj)}`;
      const docxBytes = await buildDocxFromText(coverText, title, "landscape");
      const model = await docxToModel(docxBytes);
      const pdfBytes = await renderPdf(model, {
        branding,
        title,
        useTemplatePageSize: true,
      });

      const blob = new Blob([pdfBytes.slice().buffer as ArrayBuffer], {
        type: "application/pdf",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `capa-certidoes-${supplierCnpj.replace(/\D/g, "")}-${dataHojeLocalISO()}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success("Capa consolidada de certidões gerada em PDF timbrado!");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar a capa em PDF.");
    } finally {
      setGerandoCapaPdf(false);
    }
  };

  const handleCopiarCnpj = async (cnpjAlvo: string, rotulo: string) => {
    try {
      await navigator.clipboard.writeText(cnpjAlvo.replace(/\D/g, ""));
      toast.success(`CNPJ (${rotulo}) copiado: ${formatarCnpj(cnpjAlvo)}`);
    } catch {
      toast.info(`CNPJ (${rotulo}): ${formatarCnpj(cnpjAlvo)}`);
    }
  };

  const handleUploadPdfCertidao = async (file: File | undefined) => {
    if (!file) return;
    setLendoPdfCertidao(true);
    try {
      const leitura = await lerArquivoCertidaoPdf({
        file,
        sourceHint: fonte,
        expectedCnpj: fonte === "rfb_cnpj" && isFilial && cnpjMatriz ? cnpjMatriz : supplierCnpj,
      });
      setStatus(leitura.status);
      if (leitura.validUntilIso) setValidade(leitura.validUntilIso);
      if (leitura.certificateNumber) setCertidaoNumero(leitura.certificateNumber);
      const infoHash = `Arquivo: ${leitura.fileName} · Situação lida: ${leitura.situacaoLabel} · SHA-256: ${leitura.sha256}`;
      setObservacoes((prev) => (prev.trim() ? `${prev.trim()}\n${infoHash}` : infoHash));
      setPdfHashesSessao((prev) => [
        ...prev.filter((h) => h.sha256 !== leitura.sha256),
        {
          fileName: leitura.fileName,
          sha256: leitura.sha256,
          sourceLabel: FONTES_OFICIAIS[fonte].label,
        },
      ]);
      if (leitura.cnpjConfere === false) {
        toast.warning(
          "Atenção: a raiz do CNPJ encontrada no PDF diverge do fornecedor selecionado!",
        );
      } else {
        toast.success(
          `PDF lido (${leitura.situacaoLabel}${leitura.validUntilIso ? ` · val. ${formatarData(leitura.validUntilIso)}` : ""}) e SHA-256 calculado.`,
        );
      }
    } catch {
      toast.error("Não foi possível extrair os dados do PDF selecionado.");
    } finally {
      setLendoPdfCertidao(false);
    }
  };

  const handleConsultarSintegraIe = async (todasUfs: boolean) => {
    const cleanCnpj = supplierCnpj.replace(/\D/g, "");
    if (cleanCnpj.length !== 14) {
      toast.error("CNPJ inválido.");
      return;
    }
    if (!confirmoCustoFiscal) {
      toast.warning("Confirme o consumo de saldo na conta FiscalAPI.");
      return;
    }
    if (!todasUfs && ufConsultaFiscal.length !== 2) {
      toast.warning(
        "Selecione uma UF para consultar a IE específica ou escolha Todos os 27 estados.",
      );
      return;
    }
    setConsultandoIe(true);
    setResultadoIe(null);
    try {
      const res = await consultarInscricaoEstadualViaServidor({
        tenantId,
        cnpj: cleanCnpj,
        uf: todasUfs ? "TODOS" : ufConsultaFiscal,
        confirmoCusto: true,
      });
      if (!res.ok || !res.data) {
        toast.warning(res.error || "Não foi possível consultar SINTEGRA/IE.");
        return;
      }
      const resumo = JSON.stringify(res.data).slice(0, 420);
      setResultadoIe(resumo);
      await registrarVerificacaoRegularidade({
        tenantId,
        supplierId,
        source: "sefaz_estadual",
        sourceLabel: todasUfs
          ? "SINTEGRA / IE (27 UFs)"
          : `SINTEGRA / IE (SEFAZ/${ufConsultaFiscal})`,
        status: "regular",
        notes: `Consulta SINTEGRA/IE via FiscalAPI: ${resumo}`,
        requiresAction: false,
      });
      await carregar();
      toast.success("Inscrição Estadual (SINTEGRA) consultada e registrada!");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao consultar SINTEGRA/IE.");
    } finally {
      setConsultandoIe(false);
    }
  };

  const temIrregularidade = verificacoes.some((v) => v.status === "irregular" || v.requires_action);

  return (
    <div className="space-y-4">
      {erro && (
        <div className="flex items-center gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{erro}</span>
        </div>
      )}

      {isFilial && cnpjMatriz && (
        <div className="flex items-start gap-2 rounded-md border border-blue-300 bg-blue-50 p-3 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
          <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
          <div>
            <p className="font-semibold">Estabelecimento Filial detectado</p>
            <p className="mt-0.5 text-blue-800 dark:text-blue-300">
              Na Receita Federal/PGFN, a Certidão Conjunta Federal (CND) é emitida no CNPJ da{" "}
              <strong>Matriz ({formatarCnpj(cnpjMatriz)})</strong>, enquanto o CRF/FGTS e as
              certidões estaduais/municipais devem considerar o CNPJ desta filial (
              {formatarCnpj(supplierCnpj)}).
            </p>
          </div>
        </div>
      )}

      {simplesInfo && (
        <div
          className={`flex items-start gap-2 rounded-md border p-3 text-xs ${
            simplesInfo.meiOptante || simplesInfo.simplesOptante
              ? "border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "border-border bg-muted/40 text-foreground"
          }`}
        >
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <div>
            <p className="font-semibold">
              Enquadramento Tributário ({simplesInfo.fonte}):{" "}
              {simplesInfo.meiOptante
                ? "Microempreendedor Individual — MEI (SIMEI)"
                : simplesInfo.simplesOptante
                  ? "Optante pelo Simples Nacional"
                  : simplesInfo.simplesOptante === false
                    ? "Não optante pelo Simples Nacional"
                    : "Regime não informado na base aberta"}
              {simplesInfo.porte ? ` · Porte: ${simplesInfo.porte}` : ""}
            </p>
            <p className="mt-0.5 text-[11px] opacity-90">
              {simplesInfo.meiOptante || simplesInfo.simplesOptante
                ? `LC 123/2006 (art. 43): direito a prazo de 5 dias úteis (prorrogáveis por +5) para regularidade fiscal tardia. IN RFB 1.234/2012: dispensa retenção de IR/CSLL/PIS/COFINS na fonte mediante comprovação da opção${
                    simplesInfo.meiDataOpcao || simplesInfo.simplesDataOpcao
                      ? ` (opção desde ${simplesInfo.meiDataOpcao ?? simplesInfo.simplesDataOpcao})`
                      : ""
                  }.`
                : "Retenções tributárias na liquidação devem observar a tabela padrão da IN RFB 1.234/2012."}
            </p>
          </div>
        </div>
      )}

      {/* Alerta de regularidade ativa */}
      {temIrregularidade && (
        <div className="flex items-start gap-2 rounded-md border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          <div>
            <p className="font-semibold">Atenção: Consta Ocorrência ou Providência Pendente</p>
            <p className="mt-0.5 text-rose-800 dark:text-rose-300">
              Foram registradas verificações apontando irregularidades ou pendências que demandam
              análise pela autoridade competente antes de atos de contratação ou pagamento.
            </p>
          </div>
        </div>
      )}

      {/* Fontes Oficiais - Consultas Rápidas */}
      <Card>
        <CardHeader className="p-4 pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Search className="h-4 w-4" /> Portais Oficiais de Consulta
              </CardTitle>
              <CardDescription className="text-xs">
                Acesse as fontes oficiais para consulta em tempo real do CNPJ{" "}
                {formatarCnpj(supplierCnpj) || "não informado"}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={carregar} disabled={loading}>
                <RefreshCw className={`mr-1 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Atualizar
              </Button>
              {canEdit && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleConsultaAutomatica()}
                  disabled={consultandoAuto}
                  title="Consulta gratuita em tempo real no TCU (Inidôneos), CNJ (CNIA), CGU (CEIS/CNEP) e Receita Federal"
                >
                  <Sparkles
                    className={`mr-1.5 h-3.5 w-3.5 ${consultandoAuto ? "animate-pulse" : ""}`}
                  />
                  {consultandoAuto ? "Consultando portais..." : "Verificar TCU / CEIS / RFB"}
                </Button>
              )}
              {canEdit && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setModalFiscalAberta(true);
                    void testarConexaoFiscalApiServidor(tenantId).then((r) => {
                      if (r.ok) {
                        setSaldoFiscalApi({
                          disponivel: r.disponivel ?? null,
                          consultasRestantes: r.consultasRestantes ?? null,
                        });
                      }
                    });
                  }}
                  disabled={consultandoFiscal}
                >
                  <FileCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Consultar Certidões Oficiais
                </Button>
              )}
              {onSolicitarAnaliseIa && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onSolicitarAnaliseIa(
                      "Audite a regularidade fiscal deste fornecedor com base nas certidões e consultas oficiais cadastradas. Aponte se há pendências no TST/CNDT, FGTS, RFB ou SEFAZ e emita parecer com fundamento no art. 68 da Lei 14.133/2021.",
                    )
                  }
                  className="h-8 gap-1.5 text-xs text-primary border-primary/30 hover:bg-primary/5"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Auditar com IA</span>
                </Button>
              )}
              {verificacoes.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleGerarCapaPdf()}
                  disabled={gerandoCapaPdf}
                >
                  {gerandoCapaPdf ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <FileText className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Gerar Capa (PDF)
                </Button>
              )}
              <PublicIntelligenceDialog
                triggerLabel="Diários & TCU"
                initialQuery={supplierName || formatarCnpj(supplierCnpj)}
                defaultTab="diarios"
                variant="outline"
                size="sm"
              />
              {canEdit && (
                <Button size="sm" onClick={() => setModalAberta(true)}>
                  <PlusCircle className="mr-1.5 h-4 w-4" />
                  Registrar Verificação
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-4 pt-2">
          <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
            {(
              [
                "rfb_cnpj",
                "ceis_cgu",
                "cnep_cgu",
                "tst_cndt",
                "caixa_fgts",
                "anvisa_afe",
              ] as RegularitySource[]
            ).map((key) => {
              const info = FONTES_OFICIAIS[key];
              const cnpjParaCopiar =
                key === "rfb_cnpj" && isFilial && cnpjMatriz ? cnpjMatriz : supplierCnpj;
              const rotuloCopia =
                key === "rfb_cnpj" && isFilial && cnpjMatriz ? "Matriz" : "Filial/CNPJ";
              return (
                <div
                  key={key}
                  className="rounded-lg border p-2.5 text-xs bg-muted/20 flex flex-col justify-between gap-2"
                >
                  <div>
                    <span className="font-semibold text-foreground block">{info.label}</span>
                    <span className="text-[11px] text-muted-foreground line-clamp-2">
                      {info.description}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {info.url && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs flex-1 justify-between px-2 text-primary"
                        asChild
                      >
                        <a href={info.url} target="_blank" rel="noopener noreferrer">
                          <span>Acessar Portal</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-[10px]"
                      title={`Copiar CNPJ (${rotuloCopia}) para colar no portal`}
                      onClick={() => void handleCopiarCnpj(cnpjParaCopiar, rotuloCopia)}
                    >
                      <Copy className="mr-1 h-3 w-3" />
                      CNPJ
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Histórico de Verificações Realizadas */}
      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
            <FileBadge className="h-4 w-4" /> Histórico de Regularidade e Consultas Registradas
          </CardTitle>
          <CardDescription className="text-xs">
            Registro auditável de consultas com número da certidão, validade e comprovação de
            evidências.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-2">
          {loading ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              Carregando histórico de regularidade...
            </div>
          ) : verificacoes.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground border rounded-md border-dashed">
              <ShieldCheck className="mx-auto h-8 w-8 text-muted-foreground/60 mb-2" />
              <p className="font-medium">Nenhuma verificação oficial registrada</p>
              <p className="text-[11px] mt-0.5">
                Utilize os links oficiais acima para consultar e registre o resultado formalmente.
              </p>
            </div>
          ) : (
            <div className="rounded-md border overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="text-[11px] bg-muted/40">
                    <TableHead>Fonte Consultada</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead>Certidão / Protocolo</TableHead>
                    <TableHead>Validade</TableHead>
                    <TableHead>Data da Consulta</TableHead>
                    <TableHead className="text-right">Evidência</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {verificacoes.map((item) => {
                    const statusMeta = rotuloStatusRegularidade(item.status);
                    return (
                      <TableRow key={item.id} className="text-xs">
                        <TableCell className="font-medium">
                          {item.source_label}
                          {item.requires_action && (
                            <Badge variant="destructive" className="ml-1.5 text-[9px] px-1 py-0">
                              Exige Providência
                            </Badge>
                          )}
                          {item.notes && (
                            <p className="text-[11px] text-muted-foreground mt-0.5 italic">
                              Obs: {item.notes}
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={statusMeta.badgeVariant}
                            className="text-[10px] px-1.5 py-0"
                          >
                            {statusMeta.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground font-mono text-[11px]">
                          {item.certificate_number || "—"}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-[11px]">
                          {formatarData(item.valid_until)}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-[11px]">
                          {formatarData(item.checked_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          {(() => {
                            const pdfMem =
                              pdfsBase64Sessao[`${item.source}|${item.certificate_number ?? ""}`];
                            if (pdfMem) {
                              return (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2.5 text-xs font-medium"
                                  onClick={() =>
                                    baixarPdfBase64Certidao(pdfMem.base64, pdfMem.fileName)
                                  }
                                >
                                  <Download className="mr-1.5 h-3 w-3" aria-hidden="true" />
                                  Baixar PDF
                                </Button>
                              );
                            }
                            if (item.evidence_url) {
                              return (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2.5 text-xs font-medium"
                                  asChild
                                >
                                  <a
                                    href={item.evidence_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <Download className="mr-1.5 h-3 w-3" aria-hidden="true" />
                                    Baixar Certidão (PDF)
                                  </a>
                                </Button>
                              );
                            }
                            return <span className="text-muted-foreground text-[11px]">—</span>;
                          })()}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal: Consultar Certidões Oficiais (FiscalAPI Proxy Seguro) */}
      <Dialog
        open={modalFiscalAberta}
        onOpenChange={(open) => {
          if (!consultandoFiscal) {
            setModalFiscalAberta(open);
            if (!open) setConfirmoCustoFiscal(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileCheck className="h-4 w-4 text-primary" aria-hidden="true" />
              Consultar Certidões Oficiais (Proxy Seguro)
            </DialogTitle>
            <DialogDescription>
              Consulta em tempo real no CNPJ {formatarCnpj(supplierCnpj)} usando a chave da
              FiscalAPI protegida no cofre do servidor.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="fiscal-uf-select" className="text-xs">
                UF para CND Estadual (SEFAZ)
              </Label>
              <Select
                value={ufConsultaFiscal || "_none"}
                onValueChange={(v) => setUfConsultaFiscal(v === "_none" ? "" : v)}
              >
                <SelectTrigger id="fiscal-uf-select" className="h-8 text-xs">
                  <SelectValue placeholder="Selecione a UF (opcional)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_none">Não consultar Estadual</SelectItem>
                  {UFS_BRASIL.map((uf) => (
                    <SelectItem key={uf} value={uf}>
                      {uf}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <label className="flex cursor-pointer items-start gap-2 rounded-md border bg-amber-50/70 p-2.5 text-xs text-amber-950 dark:bg-amber-950/30 dark:text-amber-200">
              <input
                type="checkbox"
                checked={confirmoCustoFiscal}
                onChange={(e) => setConfirmoCustoFiscal(e.target.checked)}
                className="mt-0.5 rounded border-amber-400"
              />
              <span>
                Confirmo o consumo de saldo na conta FiscalAPI desta Secretaria conforme o plano
                contratado.
              </span>
            </label>

            <div className="grid gap-2">
              <Button
                type="button"
                variant="outline"
                className="justify-start"
                disabled={consultandoFiscal || !confirmoCustoFiscal}
                onClick={() => void handleConsultaFiscalApi(["cndt"])}
              >
                CNDT (Débitos Trabalhistas - TST)
              </Button>
              <Button
                type="button"
                variant="outline"
                className="justify-start"
                disabled={consultandoFiscal || !confirmoCustoFiscal}
                onClick={() => void handleConsultaFiscalApi(["fgts"])}
              >
                CRF / FGTS (Caixa Econômica)
              </Button>
              <Button
                type="button"
                variant="outline"
                className="justify-start"
                disabled={consultandoFiscal || !confirmoCustoFiscal}
                onClick={() => void handleConsultaFiscalApi(["federal"])}
              >
                CND Federal (Receita / PGFN){isFilial ? " · Matriz" : ""}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="justify-start"
                disabled={consultandoFiscal || !confirmoCustoFiscal || !ufConsultaFiscal}
                onClick={() => void handleConsultaFiscalApi(["estadual"])}
              >
                CND Estadual (SEFAZ {ufConsultaFiscal ? `/ ${ufConsultaFiscal}` : "— selecione UF"})
              </Button>
              <Button
                type="button"
                variant="outline"
                className="justify-start"
                disabled={consultandoFiscal || !confirmoCustoFiscal}
                onClick={() => void handleConsultaFiscalApi(["simples"])}
              >
                Simples Nacional / SIMEI (Receita Federal)
              </Button>
              <Button
                type="button"
                variant="default"
                className="mt-1 justify-start"
                disabled={consultandoFiscal || consultandoIe || !confirmoCustoFiscal}
                onClick={() =>
                  void handleConsultaFiscalApi(
                    ufConsultaFiscal
                      ? ["cndt", "fgts", "federal", "estadual"]
                      : ["cndt", "fgts", "federal"],
                  )
                }
              >
                {consultandoFiscal ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />
                )}
                {consultandoFiscal
                  ? "Consultando certidões..."
                  : `Consultar Pacote Completo (${ufConsultaFiscal ? "4 certidões" : "3 federais"})`}
              </Button>

              <div className="mt-1 grid grid-cols-2 gap-1.5 border-t pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-xs"
                  disabled={consultandoIe || !confirmoCustoFiscal || !ufConsultaFiscal}
                  onClick={() => void handleConsultarSintegraIe(false)}
                >
                  {consultandoIe ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                  SINTEGRA / IE ({ufConsultaFiscal || "UF"})
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-xs"
                  disabled={consultandoIe || !confirmoCustoFiscal}
                  onClick={() => void handleConsultarSintegraIe(true)}
                >
                  {consultandoIe ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                  SINTEGRA 27 UFs
                </Button>
              </div>
              {saldoFiscalApi && (
                <p className="text-[11px] text-muted-foreground">
                  Saldo FiscalAPI:{" "}
                  {typeof saldoFiscalApi.consultasRestantes === "number"
                    ? `~${saldoFiscalApi.consultasRestantes} consulta(s)`
                    : ""}
                  {typeof saldoFiscalApi.disponivel === "number"
                    ? ` · R$ ${saldoFiscalApi.disponivel.toFixed(2)}`
                    : ""}
                </p>
              )}
              {resultadoIe && (
                <p className="rounded border bg-muted/30 p-2 font-mono text-[10px] break-all">
                  {resultadoIe}
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={consultandoFiscal}
              onClick={() => {
                setModalFiscalAberta(false);
                setConfirmoCustoFiscal(false);
              }}
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Registrar Verificação */}
      <Dialog open={modalAberta} onOpenChange={setModalAberta}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSalvar}>
            <DialogHeader>
              <DialogTitle>Registrar Consulta de Regularidade</DialogTitle>
              <DialogDescription>
                Registro formal de verificação oficial com dados da certidão e evidência.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 py-3">
              <div className="space-y-1.5 rounded-md border border-dashed bg-muted/20 p-2.5">
                <Label htmlFor="certidao-pdf-upload" className="flex items-center gap-1.5 text-xs">
                  <Upload className="h-3.5 w-3.5 text-primary" />
                  Anexar PDF da certidão (leitura automática + SHA-256)
                </Label>
                <Input
                  id="certidao-pdf-upload"
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={lendoPdfCertidao}
                  onChange={(e) => void handleUploadPdfCertidao(e.target.files?.[0])}
                  className="h-8 text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  Lê validade/situação no navegador e grava o código SHA-256 na Capa PDF.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fonte">Fonte Oficial / Órgão Consultador</Label>
                <Select value={fonte} onValueChange={(v) => setFonte(v as RegularitySource)}>
                  <SelectTrigger id="fonte">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(FONTES_OFICIAIS).map(([key, info]) => (
                      <SelectItem key={key} value={key}>
                        {info.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="status">Resultado da Verificação</Label>
                <Select value={status} onValueChange={(v) => setStatus(v as RegularityStatus)}>
                  <SelectTrigger id="status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="regular">Regular / Nada Consta</SelectItem>
                    <SelectItem value="irregular">Irregular / Consta Ocorrência</SelectItem>
                    <SelectItem value="pending_review">Em Análise / Divergência</SelectItem>
                    <SelectItem value="not_found">Não Localizado</SelectItem>
                    <SelectItem value="exempt">Dispensado / Não Aplicável</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="certidao">Nº da Certidão / Hash</Label>
                  <Input
                    id="certidao"
                    placeholder="Ex: 2026.0482.91"
                    value={certidaoNumero}
                    onChange={(e) => setCertidaoNumero(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="validade">Validade da Certidão</Label>
                  <Input
                    id="validade"
                    type="date"
                    value={validade}
                    onChange={(e) => setValidade(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="evidencia">Link da Evidência / Comprovante</Label>
                <Input
                  id="evidencia"
                  placeholder="https://... ou protocolo público"
                  value={evidenciaUrl}
                  onChange={(e) => setEvidenciaUrl(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="obs">Observações / Detalhamento</Label>
                <Textarea
                  id="obs"
                  placeholder="Informações adicionais apuradas na consulta oficial..."
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  rows={3}
                />
              </div>

              <div className="flex items-center gap-2 rounded-md border p-2 text-xs bg-muted/30">
                <input
                  type="checkbox"
                  id="providencia"
                  checked={exigeProvidencia}
                  onChange={(e) => setExigeProvidencia(e.target.checked)}
                  className="rounded border-gray-300"
                />
                <Label htmlFor="providencia" className="cursor-pointer font-medium">
                  Exige providência administrativa ou saneamento formal
                </Label>
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalAberta(false)}
                disabled={salvando}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={salvando}>
                {salvando ? "Registrando..." : "Registrar Consulta"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
