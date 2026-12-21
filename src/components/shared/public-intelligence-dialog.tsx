import { useState } from "react";
import {
  BookOpenCheck,
  Calculator,
  ExternalLink,
  Gavel,
  HeartPulse,
  Landmark,
  Loader2,
  Maximize2,
  Minimize2,
  Newspaper,
  Search,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { PublicFiscalTransfersTab } from "@/components/shared/public-fiscal-transfers-tab";
import { PublicHealthTab } from "@/components/shared/public-health-tab";
import { PublicUtilitiesTab } from "@/components/shared/public-utilities-tab";
import { normalizeExternalDocumentUrl } from "@/lib/external-document-url";
import { useTenant } from "@/hooks/use-tenant";
import { formatarMoeda } from "@/lib/contratacao";
import {
  calcularDebitoSelicTcu,
  consultarAcordaosTcu,
  consultarCadirregTcu,
  consultarDiariosOficiais,
  type AcordaoTcu,
  type CalculoDebitoTcuResult,
  type ConsultaCadirregResult,
  type DiarioDouItem,
  type DiarioMunicipalItem,
} from "@/lib/public-intelligence";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type IntelligenceTab = "acordaos" | "diarios" | "calculadora" | "siconfi" | "utilidades" | "saude";

interface Props {
  triggerLabel?: string;
  initialQuery?: string;
  defaultTab?: IntelligenceTab;
  variant?: "outline" | "secondary" | "default" | "ghost";
  size?: "sm" | "default";
}

export function PublicIntelligenceDialog({
  triggerLabel = "Inteligência Pública & Dados Oficiais",
  initialQuery = "",
  defaultTab = "acordaos",
  variant = "outline",
  size = "sm",
}: Props) {
  const { selecionado } = useTenant();
  const [open, setOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [tab, setTab] = useState<IntelligenceTab>(defaultTab);

  // Acórdãos TCU
  const [tcuQuery, setTcuQuery] = useState(initialQuery);
  const [tcuColegiado, setTcuColegiado] = useState("todos");
  const [tcuAno, setTcuAno] = useState("");
  const [loadingTcu, setLoadingTcu] = useState(false);
  const [acordaos, setAcordaos] = useState<AcordaoTcu[]>([]);
  const [totalAcordaos, setTotalAcordaos] = useState<number | null>(null);

  // Diários Oficiais (DOU + Querido Diário)
  const [diarioQuery, setDiarioQuery] = useState(initialQuery);
  const [diarioEscopo, setDiarioEscopo] = useState<"ambos" | "municipal" | "federal">("ambos");
  const [loadingDiarios, setLoadingDiarios] = useState(false);
  const [municipais, setMunicipais] = useState<DiarioMunicipalItem[]>([]);
  const [douItems, setDouItems] = useState<DiarioDouItem[]>([]);
  const [diarioTotais, setDiarioTotais] = useState<{
    m: number;
    d: number;
    mNote?: string | null;
    mPortalUrl?: string | null;
    dBlocked?: boolean;
    dNote?: string | null;
    dPortalUrl?: string | null;
  } | null>(null);

  // Calculadora SELIC TCU & CADIRREG CPF
  const [dataFato, setDataFato] = useState("");
  const [dataAtualizacao, setDataAtualizacao] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [valorOriginal, setValorOriginal] = useState("");
  const [aplicaJuros, setAplicaJuros] = useState(true);
  const [loadingCalc, setLoadingCalc] = useState(false);
  const [calcResult, setCalcResult] = useState<CalculoDebitoTcuResult | null>(null);

  const [cpfCadirreg, setCpfCadirreg] = useState("");
  const [loadingCpf, setLoadingCpf] = useState(false);
  const [cadirregResult, setCadirregResult] = useState<ConsultaCadirregResult | null>(null);

  async function buscarTcu() {
    if (!selecionado?.id) return;
    setLoadingTcu(true);
    try {
      const res = await consultarAcordaosTcu({
        tenantId: selecionado.id,
        query: tcuQuery.trim() || undefined,
        colegiado: tcuColegiado === "todos" ? undefined : tcuColegiado,
        ano: tcuAno.trim() || undefined,
      });
      setAcordaos(res.items);
      setTotalAcordaos(res.totalMatched);
      if (res.items.length === 0) {
        toast.info("Nenhum acórdão encontrado nos registros recentes para esse filtro.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao consultar Acórdãos do TCU.");
    } finally {
      setLoadingTcu(false);
    }
  }

  async function buscarDiarios() {
    if (!selecionado?.id) return;
    if (diarioQuery.trim().length < 2) {
      toast.warning("Informe um CNPJ, empresa ou termo com pelo menos 2 caracteres.");
      return;
    }
    setLoadingDiarios(true);
    try {
      const res = await consultarDiariosOficiais({
        tenantId: selecionado.id,
        query: diarioQuery.trim(),
        escopo: diarioEscopo,
      });
      setMunicipais(res.municipais.items);
      setDouItems(res.dou.items);
      setDiarioTotais({
        m: res.municipais.total,
        d: res.dou.total,
        mNote: res.municipais.unavailable ? (res.municipais.note ?? null) : null,
        mPortalUrl: res.municipais.portalUrl ?? null,
        dBlocked: Boolean(res.dou.blocked),
        dNote: res.dou.note ?? null,
        dPortalUrl: res.dou.portalUrl ?? null,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao consultar Diários Oficiais.");
    } finally {
      setLoadingDiarios(false);
    }
  }

  async function calcularSelic() {
    if (!selecionado?.id) return;
    const val = Number(valorOriginal.replace(",", "."));
    if (!dataFato || !dataAtualizacao || !Number.isFinite(val) || val <= 0) {
      toast.warning("Preencha data do fato, data de atualização e valor maior que zero.");
      return;
    }
    setLoadingCalc(true);
    try {
      const res = await calcularDebitoSelicTcu({
        tenantId: selecionado.id,
        dataFato,
        dataAtualizacao,
        valorOriginal: val,
        aplicaJuros,
      });
      setCalcResult(res);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao calcular atualização SELIC no TCU.");
    } finally {
      setLoadingCalc(false);
    }
  }

  async function consultarCpfTcu() {
    if (!selecionado?.id) return;
    const digits = cpfCadirreg.replace(/\D/g, "");
    if (digits.length !== 11) {
      toast.warning("Informe um CPF válido com 11 dígitos.");
      return;
    }
    setLoadingCpf(true);
    try {
      const res = await consultarCadirregTcu({ tenantId: selecionado.id, cpf: digits });
      setCadirregResult(res);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao consultar CADIRREG no TCU.");
    } finally {
      setLoadingCpf(false);
    }
  }

  return (
    <>
      <Button type="button" size={size} variant={variant} onClick={() => setOpen(true)}>
        <BookOpenCheck className="mr-1.5 h-4 w-4" aria-hidden />
        {triggerLabel}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className={
            isMaximized
              ? "flex h-[94vh] w-[96vw] max-w-[96vw] flex-col p-6 transition-all duration-200"
              : "flex max-h-[90vh] w-full max-w-4xl flex-col p-6 transition-all duration-200"
          }
        >
          <DialogHeader className="shrink-0">
            <div className="flex items-start justify-between gap-2 border-b pb-3 pr-6">
              <div className="space-y-1 text-left">
                <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
                  <Gavel className="h-5 w-5 text-primary" aria-hidden />
                  <span>Central de Inteligência Pública &amp; Dados Oficiais</span>
                  {selecionado?.nome && (
                    <Badge variant="outline" className="text-xs font-normal">
                      {selecionado.nome}
                    </Badge>
                  )}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Consultas oficiais integradas para fundamentação de contratações (Lei nº
                  14.133/2021, TCU, Diários, SICONFI e FMS).
                </DialogDescription>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                  onClick={() => setIsMaximized((prev) => !prev)}
                  title={isMaximized ? "Restaurar tamanho" : "Expandir para tela cheia"}
                  aria-label={isMaximized ? "Restaurar tamanho" : "Expandir para tela cheia"}
                >
                  {isMaximized ? (
                    <Minimize2 className="h-4 w-4" aria-hidden />
                  ) : (
                    <Maximize2 className="h-4 w-4" aria-hidden />
                  )}
                </Button>
              </div>
            </div>
          </DialogHeader>

          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as typeof tab)}
            className="flex min-h-0 flex-1 flex-col gap-3"
          >
            <TabsList className="grid h-auto w-full shrink-0 grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
              <TabsTrigger value="acordaos" className="gap-1.5 py-2 text-xs">
                <Gavel className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">Acórdãos</span>
                <Badge variant="secondary" className="hidden px-1 py-0 text-[10px] sm:inline-flex">
                  TCU
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="diarios" className="gap-1.5 py-2 text-xs">
                <Newspaper className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">Diários</span>
                <Badge variant="secondary" className="hidden px-1 py-0 text-[10px] sm:inline-flex">
                  DOU
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="calculadora" className="gap-1.5 py-2 text-xs">
                <Calculator className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">SELIC &amp; CPF</span>
              </TabsTrigger>
              <TabsTrigger value="siconfi" className="gap-1.5 py-2 text-xs">
                <Landmark className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">SICONFI</span>
                <Badge variant="secondary" className="hidden px-1 py-0 text-[10px] sm:inline-flex">
                  Oficial
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="utilidades" className="gap-1.5 py-2 text-xs">
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">PTAX &amp; CNAE</span>
                <Badge variant="secondary" className="hidden px-1 py-0 text-[10px] sm:inline-flex">
                  BCB
                </Badge>
              </TabsTrigger>
              <TabsTrigger
                value="saude"
                className="gap-1.5 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 data-[state=active]:bg-rose-50 dark:data-[state=active]:bg-rose-950/40"
              >
                <HeartPulse className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">Saúde &amp; FMS</span>
                <Badge className="bg-rose-600 px-1 py-0 text-[10px] text-white hover:bg-rose-600">
                  SUS
                </Badge>
              </TabsTrigger>
            </TabsList>

            <div className="min-h-0 flex-1 overflow-y-auto pr-1 pt-2">
              {/* Aba 1: Acórdãos TCU */}
              <TabsContent value="acordaos" className="space-y-3">
                <div className="grid gap-2 sm:grid-cols-4">
                  <div className="sm:col-span-2">
                    <Label htmlFor="tcu-query" className="text-xs">
                      Palavra-chave no Sumário/Título
                    </Label>
                    <Input
                      id="tcu-query"
                      value={tcuQuery}
                      onChange={(e) => setTcuQuery(e.target.value)}
                      placeholder="Ex: licitação, dispensa, sobrepreço..."
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label htmlFor="tcu-col" className="text-xs">
                      Colegiado
                    </Label>
                    <Select value={tcuColegiado} onValueChange={setTcuColegiado}>
                      <SelectTrigger id="tcu-col" className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todos</SelectItem>
                        <SelectItem value="Plenário">Plenário</SelectItem>
                        <SelectItem value="1ª Câmara">1ª Câmara</SelectItem>
                        <SelectItem value="2ª Câmara">2ª Câmara</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="tcu-ano" className="text-xs">
                      Ano
                    </Label>
                    <Input
                      id="tcu-ano"
                      value={tcuAno}
                      onChange={(e) => setTcuAno(e.target.value)}
                      placeholder="Ex: 2026"
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={loadingTcu}
                  onClick={() => void buscarTcu()}
                >
                  {loadingTcu ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Consultar Acórdãos no TCU
                </Button>

                {totalAcordaos !== null && (
                  <p className="text-xs text-muted-foreground">
                    {totalAcordaos} acórdão(s) correspondente(s) encontrados (exibindo até 20).
                  </p>
                )}

                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {acordaos.map((a) => (
                    <div
                      key={a.key || `${a.numeroAcordao}-${a.anoAcordao}`}
                      className="rounded-md border p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">
                          Acórdão nº {a.numeroAcordao}/{a.anoAcordao} — {a.colegiado}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          Rel. {a.relator} · {a.dataSessao}
                        </span>
                      </div>
                      {a.sumario && <p className="mt-1 text-muted-foreground">{a.sumario}</p>}
                      {(() => {
                        const hrefSeguro = a.urlAcordao
                          ? normalizeExternalDocumentUrl(a.urlAcordao)
                          : null;
                        return hrefSeguro ? (
                          <a
                            href={hrefSeguro}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                          >
                            Abrir inteiro teor no TCU
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : null;
                      })()}
                    </div>
                  ))}
                </div>
              </TabsContent>

              {/* Aba 2: Diários Oficiais */}
              <TabsContent value="diarios" className="space-y-3">
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <Label htmlFor="diario-q" className="text-xs">
                      Termo, CNPJ ou Razão Social
                    </Label>
                    <Input
                      id="diario-q"
                      value={diarioQuery}
                      onChange={(e) => setDiarioQuery(e.target.value)}
                      placeholder="Ex: nome do fornecedor, CNPJ ou número do contrato..."
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label htmlFor="diario-escopo" className="text-xs">
                      Abrangência
                    </Label>
                    <Select
                      value={diarioEscopo}
                      onValueChange={(v) => setDiarioEscopo(v as typeof diarioEscopo)}
                    >
                      <SelectTrigger id="diario-escopo" className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ambos">DOU + Municipais</SelectItem>
                        <SelectItem value="municipal">Somente Municipais</SelectItem>
                        <SelectItem value="federal">Somente DOU Federal</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={loadingDiarios}
                  onClick={() => void buscarDiarios()}
                >
                  {loadingDiarios ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Pesquisar Diários Oficiais
                </Button>

                {diarioTotais && (
                  <div className="max-h-72 space-y-3 overflow-y-auto">
                    {(diarioEscopo === "ambos" || diarioEscopo === "federal") && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold">
                          Diário Oficial da União (DOU) — {diarioTotais.d} resultado(s)
                        </p>
                        {douItems.length === 0 ? (
                          <div className="space-y-1.5 rounded-md border bg-muted/20 p-2 text-xs text-muted-foreground">
                            <p>
                              {diarioTotais.dBlocked && diarioTotais.dNote
                                ? diarioTotais.dNote
                                : "Nenhuma publicação localizada no DOU para o termo."}
                            </p>
                            {diarioTotais.dPortalUrl && (
                              <a
                                href={diarioTotais.dPortalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                              >
                                Pesquisar diretamente no Portal DOU{" "}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        ) : (
                          douItems.map((item, idx) => (
                            <div key={idx} className="rounded-md border p-2 text-xs">
                              <div className="flex flex-wrap justify-between gap-1">
                                <span className="font-medium">
                                  {item.titulo || "Publicação DOU"}
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                  {item.data} · {item.orgao}
                                </span>
                              </div>
                              {item.resumo && (
                                <p className="mt-1 text-[11px] text-muted-foreground">
                                  {item.resumo}
                                </p>
                              )}
                              {item.url && (
                                <a
                                  href={item.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="mt-1 inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                                >
                                  Ler no DOU <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {(diarioEscopo === "ambos" || diarioEscopo === "municipal") && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold">
                          Diários Oficiais Municipais (Querido Diário) — {diarioTotais.m}{" "}
                          resultado(s)
                        </p>
                        {municipais.length === 0 ? (
                          <div className="space-y-1 text-xs text-muted-foreground">
                            <p>
                              {diarioTotais.mNote ||
                                "Nenhuma edição municipal localizada para o termo."}
                            </p>
                            {diarioTotais.mPortalUrl && (
                              <a
                                href={diarioTotais.mPortalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                              >
                                Abrir pesquisa no Querido Diário{" "}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        ) : (
                          municipais.map((m, idx) => (
                            <div key={idx} className="rounded-md border p-2 text-xs">
                              <div className="flex flex-wrap justify-between gap-1">
                                <span className="font-medium">
                                  {m.municipio}/{m.uf} — Edição {m.edicao || "S/N"}
                                </span>
                                <span className="text-[11px] text-muted-foreground">{m.data}</span>
                              </div>
                              {m.trecho && (
                                <p className="mt-1 text-[11px] text-muted-foreground">{m.trecho}</p>
                              )}
                              {(() => {
                                const hrefSeguro = m.url
                                  ? normalizeExternalDocumentUrl(m.url)
                                  : null;
                                return hrefSeguro ? (
                                  <a
                                    href={hrefSeguro}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-1 inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                                  >
                                    Abrir edição <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : null;
                              })()}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
              </TabsContent>

              {/* Aba 3: Calculadora SELIC TCU & CADIRREG */}
              <TabsContent value="calculadora" className="space-y-4">
                <div className="space-y-3 rounded-lg border p-3">
                  <p className="text-xs font-semibold">
                    Calculadora Oficial de Débito / Atualização Monetária (SELIC — TCU)
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div>
                      <Label htmlFor="calc-data-fato" className="text-xs">
                        Data do Fato
                      </Label>
                      <Input
                        id="calc-data-fato"
                        type="date"
                        value={dataFato}
                        onChange={(e) => setDataFato(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label htmlFor="calc-data-atu" className="text-xs">
                        Data de Atualização
                      </Label>
                      <Input
                        id="calc-data-atu"
                        type="date"
                        value={dataAtualizacao}
                        onChange={(e) => setDataAtualizacao(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <Label htmlFor="calc-valor" className="text-xs">
                        Valor Original (R$)
                      </Label>
                      <Input
                        id="calc-valor"
                        value={valorOriginal}
                        onChange={(e) => setValorOriginal(e.target.value)}
                        placeholder="Ex: 10000,00"
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={aplicaJuros}
                      onChange={(e) => setAplicaJuros(e.target.checked)}
                    />
                    <span>Aplicar juros de mora / atualização SELIC padrão TCU</span>
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    disabled={loadingCalc}
                    onClick={() => void calcularSelic()}
                  >
                    {loadingCalc ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Calculator className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    Calcular Atualização SELIC (TCU)
                  </Button>

                  {calcResult && (
                    <Alert>
                      <AlertTitle className="text-xs">
                        Resultado Oficial TCU ({calcResult.dataFato} → {calcResult.dataAtualizacao})
                      </AlertTitle>
                      <AlertDescription className="mt-1 grid grid-cols-2 gap-1 text-xs sm:grid-cols-4">
                        <div>
                          <span className="text-muted-foreground block">Principal</span>
                          <strong>{formatarMoeda(calcResult.saldoDebito)}</strong>
                        </div>
                        <div>
                          <span className="text-muted-foreground block">Correção SELIC</span>
                          <strong>{formatarMoeda(calcResult.saldoVariacaoSelic)}</strong>
                        </div>
                        <div>
                          <span className="text-muted-foreground block">Juros</span>
                          <strong>{formatarMoeda(calcResult.saldoJuros)}</strong>
                        </div>
                        <div>
                          <span className="text-muted-foreground block">Total Atualizado</span>
                          <strong className="text-primary">
                            {formatarMoeda(calcResult.saldoTotal)}
                          </strong>
                        </div>
                      </AlertDescription>
                    </Alert>
                  )}
                </div>

                <div className="space-y-3 rounded-lg border p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold">
                    <UserCheck className="h-3.5 w-3.5" aria-hidden />
                    Consulta de Responsável no CADIRREG / Inabilitados (TCU)
                  </p>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="w-52">
                      <Label htmlFor="cpf-cadirreg" className="text-xs">
                        CPF do Sócio / Responsável
                      </Label>
                      <Input
                        id="cpf-cadirreg"
                        value={cpfCadirreg}
                        onChange={(e) => setCpfCadirreg(e.target.value)}
                        placeholder="000.000.000-00"
                        className="h-8 text-xs"
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={loadingCpf}
                      onClick={() => void consultarCpfTcu()}
                    >
                      {loadingCpf && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                      Consultar CPF no TCU
                    </Button>
                  </div>
                  {cadirregResult && (
                    <Alert variant={cadirregResult.regular === false ? "destructive" : "default"}>
                      <AlertTitle className="flex items-center gap-2 text-xs">
                        <span>CPF {cadirregResult.cpfMascarado}</span>
                        <Badge
                          variant={
                            cadirregResult.regular === false
                              ? "destructive"
                              : cadirregResult.regular === true
                                ? "default"
                                : "secondary"
                          }
                        >
                          {cadirregResult.regular === false
                            ? "Consta Ocorrência"
                            : cadirregResult.regular === true
                              ? "Nada Consta (CADIRREG)"
                              : "Consulta Indisponível no TCU"}
                        </Badge>
                      </AlertTitle>
                      <AlertDescription className="space-y-1 text-xs">
                        <p>
                          CADIRREG (Contas Irregulares):{" "}
                          {cadirregResult.cadirregAvailable === false
                            ? "API TCU temporariamente indisponível/limitada"
                            : `${cadirregResult.cadirregCount} registro(s)`}
                          {" · "}
                          Inabilitados:{" "}
                          {cadirregResult.inabilitadosAvailable === false
                            ? "API ORDS do TCU indisponível"
                            : `${cadirregResult.inabilitadosCount} registro(s)`}
                          .
                        </p>
                        {(cadirregResult.cadirregAvailable === false ||
                          cadirregResult.inabilitadosAvailable === false) && (
                          <div className="flex flex-wrap gap-3 pt-1">
                            {cadirregResult.cadirregPortalUrl && (
                              <a
                                href={cadirregResult.cadirregPortalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-primary hover:underline"
                              >
                                Portal CADIRREG <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                            {cadirregResult.inabilitadosPortalUrl && (
                              <a
                                href={cadirregResult.inabilitadosPortalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-primary hover:underline"
                              >
                                Portal Inabilitados TCU <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        )}
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
              </TabsContent>

              {/* Aba 4: Tesouro Nacional SICONFI & Transferegov */}
              <TabsContent value="siconfi">
                <PublicFiscalTransfersTab tenantId={selecionado?.id ?? ""} />
              </TabsContent>

              {/* Aba 5: PTAX BCB, CNAE IBGE, Feriados & Bancos */}
              <TabsContent value="utilidades">
                <PublicUtilitiesTab tenantId={selecionado?.id ?? ""} />
              </TabsContent>

              {/* Aba 6: Saúde Municipal & FMS (FNS + SIOPS EC 29/2000) */}
              <TabsContent value="saude" className="space-y-3">
                <PublicHealthTab key={selecionado?.id ?? ""} tenantId={selecionado?.id ?? ""} />
              </TabsContent>
            </div>
          </Tabs>

          <DialogFooter className="shrink-0 border-t pt-3">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
