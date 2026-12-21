import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Award,
  Building2,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useTenant } from "@/hooks/use-tenant";
import { formatarCnpj } from "@/lib/cnpj";
import { formatarData, formatarMoeda } from "@/lib/contratacao";
import { db } from "@/lib/db";
import { consultarIbgeCnae, type IbgeCnaeDetalhe } from "@/lib/public-intelligence";
import {
  downloadComprovanteCadastralDocx,
  downloadComprovanteCadastralPdf,
} from "@/lib/supplier-cnpj-comprovante-pdf";
import {
  consultarRegularidadeAutomatica,
  type AutomatedRegularityResult,
} from "@/lib/supplier-regularity-lookup";
import { calcularScoreRiscoFornecedor } from "@/lib/supplier-risk";
import type { CnpjLookupData } from "../../../supabase/functions/_shared/cnpj-mapping.ts";

interface SupplierEnterpriseXrayProps {
  tenantId: string;
  supplierCnpj: string;
  sancoesVigentes: number;
  regularidadesIrregulares: number;
  documentosVencidos: number;
  tarefasCriticas: number;
  valorContratadoTotal: number;
}

export function SupplierEnterpriseXray({
  tenantId,
  supplierCnpj,
  sancoesVigentes,
  regularidadesIrregulares,
  documentosVencidos,
  tarefasCriticas,
  valorContratadoTotal,
}: SupplierEnterpriseXrayProps) {
  const { selecionado } = useTenant();
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState<"pdf" | "docx" | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [rfbData, setRfbData] = useState<CnpjLookupData | null>(null);
  const [autoData, setAutoData] = useState<AutomatedRegularityResult | null>(null);
  const [cnaeDetalhe, setCnaeDetalhe] = useState<IbgeCnaeDetalhe | null>(null);

  const cleanCnpj = supplierCnpj.replace(/\D/g, "");

  const carregarRaioX = useCallback(async () => {
    if (cleanCnpj.length !== 14) {
      setErro("Consulta externa indisponível sem CNPJ; o cadastro permanece válido.");
      return;
    }
    setLoading(true);
    setErro(null);
    try {
      const [rfbRes, autoRes] = await Promise.allSettled([
        db.functions.invoke<{ data?: CnpjLookupData; error?: string }>("lookup-cnpj", {
          body: { cnpj: cleanCnpj },
        }),
        consultarRegularidadeAutomatica({ tenantId, cnpj: cleanCnpj }),
      ]);

      if (rfbRes.status === "fulfilled" && rfbRes.value.data?.data) {
        const parsedRfb = rfbRes.value.data.data;
        setRfbData(parsedRfb);
        const cnaeDigits = (parsedRfb.main_activity?.code ?? "").replace(/\D/g, "");
        if (cnaeDigits.length === 7) {
          void consultarIbgeCnae({ tenantId, cnae: cnaeDigits })
            .then(setCnaeDetalhe)
            .catch(() => null);
        }
      }
      if (autoRes.status === "fulfilled") {
        setAutoData(autoRes.value);
      } else if (rfbRes.status === "rejected" || !rfbRes.value.data?.data) {
        setErro("Não foi possível consultar as bases públicas da RFB e Compras.gov.br agora.");
      }
    } finally {
      setLoading(false);
    }
  }, [tenantId, cleanCnpj]);

  useEffect(() => {
    void carregarRaioX();
  }, [carregarRaioX]);

  const sicafCerts = autoData?.sicafCertidoes ?? [];
  const sicafVencidas = sicafCerts.filter((c) => !c.regular && c.orgaoEmissor !== "Balanço").length;
  const sicafHabilitado =
    autoData?.sicafFornecedor?.habilitacaoGeral?.toUpperCase() === "SIM"
      ? true
      : autoData?.sicafFornecedor
        ? false
        : null;

  const risco = useMemo(
    () =>
      calcularScoreRiscoFornecedor({
        situacaoCadastral: rfbData?.registration_status ?? null,
        dataAbertura: rfbData?.opening_date ?? null,
        capitalSocial: rfbData?.share_capital ?? null,
        valorReferenciaContrato: valorContratadoTotal,
        sicafHabilitado,
        sicafCertidoesVencidas: sicafVencidas,
        sancoesVigentes,
        regularidadesIrregulares,
        documentosVencidos,
        tarefasCriticas,
      }),
    [
      rfbData,
      valorContratadoTotal,
      sicafHabilitado,
      sicafVencidas,
      sancoesVigentes,
      regularidadesIrregulares,
      documentosVencidos,
      tarefasCriticas,
    ],
  );

  const badgeVariantRisco =
    risco.nivel === "baixo" ? "default" : risco.nivel === "medio" ? "secondary" : "destructive";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">
            Raio-X Empresarial, QSA, SICAF &amp; Histórico Público (RFB + Compras.gov.br)
          </h3>
          <p className="text-xs text-muted-foreground">
            Dados cadastrais da Receita Federal, Sócios (QSA), CNAEs, Espelho SICAF e Licitações Lei
            nº 14.133/2021 para o CNPJ {formatarCnpj(cleanCnpj) || "não informado"}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {rfbData && (
            <>
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={downloading !== null}
                onClick={async () => {
                  setDownloading("pdf");
                  try {
                    await downloadComprovanteCadastralPdf({
                      data: rfbData,
                      tenantId,
                      tenantName: selecionado?.nome ?? "Órgão Contratante",
                    });
                    toast.success("Comprovante Cadastral e QSA exportado em PDF.");
                  } catch (err) {
                    toast.error(
                      err instanceof Error
                        ? err.message
                        : "Falha ao gerar PDF do Comprovante Cadastral.",
                    );
                  } finally {
                    setDownloading(null);
                  }
                }}
              >
                {downloading === "pdf" ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                )}
                Baixar Comprovante &amp; QSA (PDF)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={downloading !== null}
                onClick={async () => {
                  setDownloading("docx");
                  try {
                    await downloadComprovanteCadastralDocx({
                      data: rfbData,
                      tenantName: selecionado?.nome ?? "Órgão Contratante",
                    });
                    toast.success("Comprovante Cadastral e QSA exportado em DOCX.");
                  } catch (err) {
                    toast.error(
                      err instanceof Error
                        ? err.message
                        : "Falha ao gerar DOCX do Comprovante Cadastral.",
                    );
                  } finally {
                    setDownloading(null);
                  }
                }}
              >
                {downloading === "docx" ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileText className="mr-1.5 h-3.5 w-3.5" />
                )}
                DOCX
              </Button>
              <Button type="button" size="sm" variant="outline" asChild>
                <a
                  href={`https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/cnpjreva_solicitacao.asp?cnpj=${cleanCnpj}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                  Portal RFB
                </a>
              </Button>
            </>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => void carregarRaioX()}
          >
            {loading ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            )}
            Atualizar Raio-X
          </Button>
        </div>
      </div>

      {erro && (
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <AlertTitle className="text-xs">Falha parcial na consulta</AlertTitle>
          <AlertDescription className="text-xs">{erro}</AlertDescription>
        </Alert>
      )}

      {/* Score de Risco de Fornecedor */}
      <Card>
        <CardHeader className="p-4 pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Activity className="h-4 w-4 text-primary" />
              Score de Compliance &amp; Risco: {risco.score}/100
            </CardTitle>
            <Badge variant={badgeVariantRisco}>{risco.rotuloRecomendacao}</Badge>
          </div>
          <CardDescription className="text-xs">
            Consolidação objetiva de situação cadastral, tempo de abertura, capital social, sanções,
            regularidade e situação no SICAF.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 p-4 pt-1 text-xs">
          <div className="grid gap-1.5">
            {risco.fatores.length === 0 ? (
              <p className="text-muted-foreground">Nenhum fator de risco identificado.</p>
            ) : (
              risco.fatores.map((fator, idx) => (
                <div
                  key={idx}
                  className="flex items-start justify-between gap-2 rounded border bg-muted/20 px-2.5 py-1.5"
                >
                  <div>
                    <p className="font-medium">{fator.titulo}</p>
                    <p className="text-[11px] text-muted-foreground">{fator.detalhe}</p>
                  </div>
                  {fator.impacto !== 0 && (
                    <Badge
                      variant={
                        fator.severidade === "critico" || fator.severidade === "alto"
                          ? "destructive"
                          : "secondary"
                      }
                      className="shrink-0 font-mono text-[10px]"
                    >
                      {fator.impacto}
                    </Badge>
                  )}
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      {/* Dados Empresariais, CNAE & Simples */}
      {rfbData && (
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Building2 className="h-4 w-4 text-primary" />
              Estrutura Cadastral RFB &amp; Regime Tributário
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 p-4 pt-1 text-xs sm:grid-cols-3">
            <div>
              <span className="text-muted-foreground block">Situação Cadastral RFB</span>
              <strong>{rfbData.registration_status || "—"}</strong>
            </div>
            <div>
              <span className="text-muted-foreground block">Data de Abertura</span>
              <strong>{rfbData.opening_date ? formatarData(rfbData.opening_date) : "—"}</strong>
            </div>
            <div>
              <span className="text-muted-foreground block">Capital Social</span>
              <strong>
                {typeof rfbData.share_capital === "number"
                  ? formatarMoeda(rfbData.share_capital)
                  : "—"}
              </strong>
            </div>
            <div>
              <span className="text-muted-foreground block">Porte</span>
              <strong>
                {rfbData.company_size || autoData?.sicafFornecedor?.porteEmpresa || "—"}
              </strong>
            </div>
            <div className="sm:col-span-2">
              <span className="text-muted-foreground block">Natureza Jurídica</span>
              <strong>
                {rfbData.legal_nature || autoData?.sicafFornecedor?.naturezaJuridica || "—"}
              </strong>
            </div>
            <div>
              <span className="text-muted-foreground block">Simples Nacional / MEI</span>
              <strong>
                {rfbData.mei_optante === true
                  ? "Optante MEI (SIMEI)"
                  : rfbData.simples_optante === true
                    ? "Optante Simples Nacional"
                    : rfbData.simples_optante === false
                      ? "Não optante (Presumido/Real)"
                      : "Não informado"}
              </strong>
            </div>
            <div className="sm:col-span-2">
              <span className="text-muted-foreground block">CNAE Principal</span>
              <strong>
                {rfbData.main_activity
                  ? `${rfbData.main_activity.code} — ${rfbData.main_activity.description}`
                  : "—"}
              </strong>
              {cnaeDetalhe && (
                <span className="mt-0.5 block text-[11px] text-muted-foreground">
                  IBGE:{" "}
                  {[cnaeDetalhe.secao, cnaeDetalhe.grupo, cnaeDetalhe.classe]
                    .filter(Boolean)
                    .join(" › ")}
                </span>
              )}
            </div>
            {rfbData.secondary_activities.length > 0 && (
              <div className="sm:col-span-3">
                <span className="text-muted-foreground block mb-1">
                  CNAEs Secundários ({rfbData.secondary_activities.length})
                </span>
                <div className="flex flex-wrap gap-1">
                  {rfbData.secondary_activities.slice(0, 8).map((cnae) => (
                    <Badge key={cnae.code} variant="outline" className="text-[10px] font-normal">
                      {cnae.code} · {cnae.description}
                    </Badge>
                  ))}
                  {rfbData.secondary_activities.length > 8 && (
                    <span className="text-[11px] text-muted-foreground">
                      +{rfbData.secondary_activities.length - 8} outros
                    </span>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Quadro Societário (QSA) */}
      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Users className="h-4 w-4 text-primary" />
            Quadro de Sócios e Administradores (QSA)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-1 text-xs">
          {!rfbData || rfbData.partners.length === 0 ? (
            <p className="text-muted-foreground">
              Nenhum sócio listado na base pública (ou natureza jurídica individual/pública).
            </p>
          ) : (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {rfbData.partners.map((socio, idx) => (
                <div key={idx} className="rounded border bg-muted/15 p-2">
                  <p className="font-medium">{socio.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {socio.qualification || "Sócio"}
                    {socio.age_range ? ` · ${socio.age_range}` : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Espelho SICAF & Compras.gov.br */}
      <Card>
        <CardHeader className="p-4 pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              {sicafHabilitado ? (
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
              )}
              Espelho SICAF (Compras.gov.br — Consulta Gratuita)
            </CardTitle>
            {autoData?.sicafFornecedor && (
              <Badge variant={sicafHabilitado ? "default" : "secondary"}>
                Habilitação SICAF: {autoData.sicafFornecedor.habilitacaoGeral || "Cadastrado"}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-1 text-xs">
          {sicafCerts.length === 0 ? (
            <p className="text-muted-foreground">
              {loading
                ? "Consultando espelho SICAF no Compras.gov.br..."
                : "Empresa sem certidões retornadas no endpoint público do SICAF ou não cadastrada."}
            </p>
          ) : (
            <div className="overflow-x-auto rounded border">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
                  <tr>
                    <th className="p-2">Órgão / Nível</th>
                    <th className="p-2">Abrangência</th>
                    <th className="p-2">Situação</th>
                    <th className="p-2">Validade</th>
                  </tr>
                </thead>
                <tbody>
                  {sicafCerts.map((cert, i) => (
                    <tr key={i} className="border-b last:border-b-0">
                      <td className="p-2 font-medium">
                        {cert.orgaoEmissor}
                        {cert.ufSigla ? ` (${cert.ufSigla})` : ""}
                      </td>
                      <td className="p-2 text-muted-foreground">{cert.abrangencia || "—"}</td>
                      <td className="p-2">
                        <Badge
                          variant={cert.regular ? "default" : "destructive"}
                          className="text-[10px]"
                        >
                          {cert.situacao || "—"}
                        </Badge>
                      </td>
                      <td className="p-2">
                        {cert.dataValidade ? formatarData(cert.dataValidade) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {autoData?.sicafFornecedor && autoData.sicafFornecedor.linhasFornecimento.length > 0 && (
            <div>
              <p className="mb-1 text-[11px] font-medium text-muted-foreground">
                Linhas de fornecimento no SICAF ({autoData.sicafFornecedor.linhasFornecimentoCount}
                ):
              </p>
              <div className="flex flex-wrap gap-1">
                {autoData.sicafFornecedor.linhasFornecimento.map((linha, idx) => (
                  <Badge key={idx} variant="outline" className="text-[10px] font-normal">
                    {linha.codigo ? `${linha.codigo} · ` : ""}
                    {linha.nome}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Homologações Públicas Lei 14.133 */}
      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Award className="h-4 w-4 text-primary" />
            Contratações Homologadas no PNCP / Compras.gov (últimos 360 dias)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-1 text-xs">
          {!autoData || (autoData.contratacoesPublicas ?? []).length === 0 ? (
            <p className="text-muted-foreground">
              {loading
                ? "Consultando resultados homologados na Lei nº 14.133/2021..."
                : "Nenhuma homologação registrada para este CNPJ na janela de 360 dias."}
            </p>
          ) : (
            <div className="overflow-x-auto rounded border">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
                  <tr>
                    <th className="p-2">Contratação PNCP</th>
                    <th className="p-2">UF</th>
                    <th className="p-2">Qtd</th>
                    <th className="p-2">Valor Unit.</th>
                    <th className="p-2">Valor Total</th>
                    <th className="p-2">Data</th>
                  </tr>
                </thead>
                <tbody>
                  {autoData.contratacoesPublicas?.map((c, idx) => (
                    <tr key={idx} className="border-b last:border-b-0">
                      <td className="p-2 font-mono text-[11px]">{c.idContratacaoPncp}</td>
                      <td className="p-2">{c.uf || "—"}</td>
                      <td className="p-2">{c.quantidadeHomologada}</td>
                      <td className="p-2">{formatarMoeda(c.valorUnitarioHomologado)}</td>
                      <td className="p-2 font-medium">{formatarMoeda(c.valorTotalHomologado)}</td>
                      <td className="p-2">
                        {c.dataResultado ? formatarData(c.dataResultado) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
