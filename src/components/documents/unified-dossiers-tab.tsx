import { useMemo, useState } from "react";
import {
  BarChart3,
  BookOpen,
  Calculator,
  Calendar,
  ClipboardCheck,
  FileCheck2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Filter,
  HeartPulse,
  Layers,
  Loader2,
  Scale,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  contarDossiesPorTipo,
  filtrarDossiesOficiais,
  getMetadadosTipoDossie,
  type OfficialDossierItem,
  type OfficialDossierType,
  type UnifiedDossierFilter,
} from "@/lib/unified-dossier-helper";

interface UnifiedDossiersTabProps {
  itens: OfficialDossierItem[];
  onVisualizarItem?: ((item: OfficialDossierItem) => void) | undefined;
  onBaixarPdf?: ((item: OfficialDossierItem) => void | Promise<void>) | undefined;
  gerandoPdfId?: string | null | undefined;
  loading?: boolean | undefined;
}

const TIPOS_RESUMO: ReadonlyArray<{ tipo: OfficialDossierType; rotulo: string }> = [
  { tipo: "processo", rotulo: "Processos" },
  { tipo: "pesquisa_precos", rotulo: "Pesquisa & Preços (Art. 23)" },
  { tipo: "contrato", rotulo: "Contratos" },
  { tipo: "conformidade_pncp", rotulo: "PNCP (Art. 94)" },
  { tipo: "ordem_fornecimento", rotulo: "Ordens de Fornecimento" },
  { tipo: "termo_recebimento", rotulo: "Recebimentos (Art. 140)" },
  { tipo: "habilitacao_fiscal", rotulo: "Habilitação Art. 68" },
  { tipo: "sancao_administrativa", rotulo: "Sanções (Art. 156)" },
  { tipo: "fiscalizacao_contrato", rotulo: "Fiscalização (Art. 117)" },
  { tipo: "parecer_saude", rotulo: "Saúde / FMS" },
  { tipo: "relatorio_executivo", rotulo: "Relatórios Executivos" },
];

export function UnifiedDossiersTab({
  itens,
  onVisualizarItem,
  onBaixarPdf,
  gerandoPdfId = null,
  loading = false,
}: UnifiedDossiersTabProps) {
  const [filtroTipo, setFiltroTipo] = useState<OfficialDossierType | "all">("all");
  const [busca, setBusca] = useState("");
  const [dataInicio, setDataInicio] = useState("");
  const [dataFim, setDataFim] = useState("");

  const contadores = useMemo(() => contarDossiesPorTipo(itens), [itens]);

  const filtro: UnifiedDossierFilter = useMemo(() => {
    const f: UnifiedDossierFilter = {};
    if (filtroTipo !== "all") f.type = filtroTipo;
    if (busca.trim()) f.query = busca.trim();
    if (dataInicio) f.dateFrom = dataInicio;
    if (dataFim) f.dateTo = dataFim;
    return f;
  }, [filtroTipo, busca, dataInicio, dataFim]);

  const itensFiltrados = useMemo(() => filtrarDossiesOficiais(itens, filtro), [itens, filtro]);

  const temFiltroAtivo =
    filtroTipo !== "all" || busca !== "" || dataInicio !== "" || dataFim !== "";

  const limparFiltros = () => {
    setFiltroTipo("all");
    setBusca("");
    setDataInicio("");
    setDataFim("");
  };

  const getIconeTipo = (type: OfficialDossierType) => {
    switch (type) {
      case "processo":
        return <Layers className="size-5 text-blue-600 dark:text-blue-400" />;
      case "pesquisa_precos":
        return <Calculator className="size-5 text-cyan-600 dark:text-cyan-400" />;
      case "contrato":
        return <FileCheck2 className="size-5 text-emerald-600 dark:text-emerald-400" />;
      case "conformidade_pncp":
        return <ShieldCheck className="size-5 text-emerald-600 dark:text-emerald-400" />;
      case "ordem_fornecimento":
        return <FileSpreadsheet className="size-5 text-indigo-600 dark:text-indigo-400" />;
      case "termo_recebimento":
        return <ClipboardCheck className="size-5 text-emerald-600 dark:text-emerald-400" />;
      case "habilitacao_fiscal":
        return <ShieldCheck className="size-5 text-amber-600 dark:text-amber-400" />;
      case "sancao_administrativa":
        return <Scale className="size-5 text-amber-600 dark:text-amber-400" />;
      case "fiscalizacao_contrato":
        return <BookOpen className="size-5 text-sky-600 dark:text-sky-400" />;
      case "parecer_saude":
        return <HeartPulse className="size-5 text-rose-600 dark:text-rose-400" />;
      case "relatorio_executivo":
        return <BarChart3 className="size-5 text-purple-600 dark:text-purple-400" />;
    }
  };

  return (
    <div className="space-y-4">
      {/* Resumo de Contadores por Tipo */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setFiltroTipo("all")}
          className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
            filtroTipo === "all"
              ? "border-primary bg-primary/10 text-primary"
              : "border-border bg-muted/30 text-muted-foreground hover:bg-muted"
          }`}
        >
          <span>Todos</span>
          <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
            {itens.length}
          </Badge>
        </button>
        {TIPOS_RESUMO.map(({ tipo, rotulo }) => (
          <button
            key={tipo}
            type="button"
            onClick={() => setFiltroTipo(filtroTipo === tipo ? "all" : tipo)}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              filtroTipo === tipo
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-muted/30 text-muted-foreground hover:bg-muted"
            }`}
          >
            <span>{rotulo}</span>
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
              {contadores[tipo]}
            </Badge>
          </button>
        ))}
      </div>

      {/* Barra de Filtros */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border bg-card p-3 shadow-xs">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Buscar dossiê oficial"
            placeholder="Buscar por título, número, responsável ou resumo..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="pl-9 text-sm"
          />
        </div>

        <div className="w-[200px]">
          <Select
            value={filtroTipo}
            onValueChange={(val) => setFiltroTipo(val as OfficialDossierType | "all")}
          >
            <SelectTrigger aria-label="Filtrar por tipo de dossiê" className="text-xs">
              <Filter className="mr-1.5 size-3.5 text-muted-foreground" />
              <SelectValue placeholder="Tipo de Dossiê" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os tipos</SelectItem>
              <SelectItem value="processo">Processo (Lei 14.133 / TCE)</SelectItem>
              <SelectItem value="pesquisa_precos">Pesquisa &amp; Preços (Art. 23)</SelectItem>
              <SelectItem value="contrato">Contrato &amp; Aditivos</SelectItem>
              <SelectItem value="conformidade_pncp">Conformidade PNCP (Art. 94)</SelectItem>
              <SelectItem value="ordem_fornecimento">Ordem de Fornecimento (OF)</SelectItem>
              <SelectItem value="termo_recebimento">Termo de Recebimento (Art. 140)</SelectItem>
              <SelectItem value="habilitacao_fiscal">Habilitação Fiscal (Art. 68)</SelectItem>
              <SelectItem value="sancao_administrativa">
                Sanções Administrativas (Art. 156)
              </SelectItem>
              <SelectItem value="fiscalizacao_contrato">
                Fiscalização &amp; Livro (Art. 117)
              </SelectItem>
              <SelectItem value="parecer_saude">Parecer Técnico Saúde (FMS)</SelectItem>
              <SelectItem value="relatorio_executivo">Relatório Executivo Timbrado</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="Data inicial"
            value={dataInicio}
            onChange={(e) => setDataInicio(e.target.value)}
            className="h-9 w-[138px] text-xs"
          />
          <span className="text-xs text-muted-foreground">até</span>
          <Input
            type="date"
            aria-label="Data final"
            value={dataFim}
            onChange={(e) => setDataFim(e.target.value)}
            className="h-9 w-[138px] text-xs"
          />
        </div>

        {temFiltroAtivo && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={limparFiltros}
            className="h-9 gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
            Limpar
          </Button>
        )}
      </div>

      {/* Lista de Itens */}
      {loading && itens.length === 0 ? (
        <div className="grid gap-3 sm:grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
        </div>
      ) : itensFiltrados.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Nenhuma peça oficial encontrada"
          description={
            temFiltroAtivo
              ? "Não encontramos dossiês ou peças oficiais com os filtros selecionados."
              : "Não há peças oficiais cadastradas para esta Secretaria até o momento."
          }
          {...(temFiltroAtivo
            ? {
                action: {
                  label: "Limpar filtros",
                  onClick: limparFiltros,
                },
              }
            : {})}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
          {itensFiltrados.map((item) => {
            const meta = getMetadadosTipoDossie(item.type);
            return (
              <Card
                key={item.id}
                className="flex flex-col justify-between transition-shadow hover:shadow-md"
              >
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="rounded-lg border bg-muted/40 p-2">
                        {getIconeTipo(item.type)}
                      </div>
                      <div>
                        <Badge variant={item.badgeVariant} className="text-[10px]">
                          {item.badgeLabel}
                        </Badge>
                        <p className="mt-0.5 font-mono text-xs font-medium text-muted-foreground">
                          {item.referenceNumber}
                        </p>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-[9px] uppercase tracking-wider">
                      {meta.formatoPadrao}
                    </Badge>
                  </div>

                  <div>
                    <h4 className="line-clamp-2 text-sm font-semibold leading-snug">
                      {item.title}
                    </h4>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {item.summary}
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t pt-2 text-xs text-muted-foreground">
                    <div className="flex items-center gap-1">
                      <Calendar className="size-3" />
                      <span>{item.date || "Sem data"}</span>
                    </div>
                    {item.responsibleName && (
                      <span
                        className="max-w-[120px] truncate font-medium"
                        title={item.responsibleName}
                      >
                        {item.responsibleName}
                      </span>
                    )}
                  </div>

                  {(onVisualizarItem || onBaixarPdf) && (
                    <div className="flex items-center gap-2">
                      {onVisualizarItem && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="flex-1 text-xs"
                          onClick={() => onVisualizarItem(item)}
                        >
                          Detalhes
                        </Button>
                      )}
                      {onBaixarPdf && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="flex-1 gap-1.5 text-xs"
                          disabled={gerandoPdfId === item.id}
                          onClick={() => void onBaixarPdf(item)}
                        >
                          {gerandoPdfId === item.id ? (
                            <Loader2 className="size-3.5 animate-spin" aria-hidden />
                          ) : (
                            <FileDown className="size-3.5" aria-hidden />
                          )}
                          {gerandoPdfId === item.id ? "Gerando..." : "Baixar PDF"}
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
