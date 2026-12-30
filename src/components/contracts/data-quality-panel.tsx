import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  filtrarQualidadeParaUsuario,
  ROTULOS_QUALIDADE_DADOS,
  type ItemQualidadeDados,
  type ResultadoQualidadeDados,
  type TipoQualidadeDados,
} from "@/lib/data-quality";

const LIMITE_INICIAL_POR_GRUPO = 30;

const ROTULO_PAPEL: Record<ItemQualidadeDados["responsavel"]["papel"], string> = {
  gestor: "Gestor",
  fiscal: "Fiscal",
  admin: "Administração",
};

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

/**
 * Aba “Qualidade de dados” de Contratos: fila calculada sob demanda a partir
 * dos registros existentes (sem tabela manual de problemas). Corrigir o dado
 * de origem e recalcular remove o item. Loading, erro, parcial e vazio são
 * estados distintos.
 */
export function DataQualityPanel({
  resultado,
  loading,
  erro,
  busca = "",
  userId,
  ehAdmin = false,
  onRecalcular,
  onAcao,
  acaoDesabilitada,
}: {
  resultado: ResultadoQualidadeDados | null;
  loading: boolean;
  erro: string | null;
  busca?: string;
  userId?: string | null | undefined;
  ehAdmin?: boolean;
  onRecalcular: () => void;
  onAcao: (item: ItemQualidadeDados) => void;
  /** Motivo para desabilitar a ação rápida (permissão da Fase 2), ou null. */
  acaoDesabilitada?: ((item: ItemQualidadeDados) => string | null) | undefined;
}) {
  const [tipoFiltro, setTipoFiltro] = useState<TipoQualidadeDados | "todos">("todos");
  const [somenteMeus, setSomenteMeus] = useState(false);
  const [limites, setLimites] = useState<Partial<Record<TipoQualidadeDados, number>>>({});

  const itensFiltrados = useMemo(() => {
    if (!resultado) return [];
    let itens = resultado.itens;
    if (somenteMeus) itens = filtrarQualidadeParaUsuario(itens, userId, ehAdmin);
    if (tipoFiltro !== "todos") itens = itens.filter((item) => item.tipo === tipoFiltro);
    const termo = normalizar(busca.trim());
    if (termo) {
      itens = itens.filter((item) =>
        normalizar(
          [
            item.titulo,
            item.detalhe,
            item.contratoNumero,
            item.fornecedorNome,
            item.responsavel.nome,
          ]
            .filter(Boolean)
            .join(" "),
        ).includes(termo),
      );
    }
    return itens;
  }, [resultado, somenteMeus, userId, ehAdmin, tipoFiltro, busca]);

  const gruposVisiveis = useMemo(() => {
    if (!resultado) return [];
    return resultado.grupos
      .map((grupo) => ({
        ...grupo,
        itens: itensFiltrados.filter((item) => item.tipo === grupo.tipo),
      }))
      .filter((grupo) => grupo.itens.length > 0);
  }, [resultado, itensFiltrados]);

  const temFiltro = tipoFiltro !== "todos" || somenteMeus || busca.trim() !== "";
  const parcial = (resultado?.fontesIndisponiveis.length ?? 0) > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Qualidade de dados</h2>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Pendências calculadas agora a partir dos contratos, aditivos, empenhos, certidões, itens
            e publicações registrados — sem cadastro manual. Ao corrigir o dado de origem,
            recalcule: o item sai da fila. O prazo exibido é uma sugestão operacional em dias úteis
            (no PNCP, o limite legal do art. 94).
          </p>
        </div>
        <Button type="button" variant="outline" onClick={onRecalcular} disabled={loading}>
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          )}
          Recalcular
        </Button>
      </div>

      {loading && !resultado ? (
        <div className="space-y-3" aria-busy="true" aria-label="Calculando qualidade de dados">
          <Skeleton className="h-10 w-full max-w-lg rounded-xl" />
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Calculando a fila a partir dos registros atuais…
          </p>
        </div>
      ) : erro ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4"
        >
          <p className="flex items-start gap-2 text-sm">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
            <span>
              Não foi possível calcular a qualidade de dados agora. {erro} Nenhuma pendência foi
              descartada — tente recalcular.
            </span>
          </p>
          <Button type="button" variant="outline" onClick={onRecalcular}>
            Tentar novamente
          </Button>
        </div>
      ) : !resultado ? (
        <p className="text-sm text-muted-foreground" role="status">
          A fila ainda não foi calculada nesta tela.
        </p>
      ) : (
        <>
          {parcial && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Cálculo parcial: algumas fontes não puderam ser avaliadas (
                {resultado.fontesIndisponiveis.join("; ")}). Os itens abaixo são os que foi possível
                confirmar; a ausência de um tipo aqui não significa que ele esteja em dia.
              </span>
            </div>
          )}

          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Filtrar por tipo de pendência"
          >
            <Button
              type="button"
              size="sm"
              variant={tipoFiltro === "todos" ? "default" : "outline"}
              aria-pressed={tipoFiltro === "todos"}
              onClick={() => setTipoFiltro("todos")}
            >
              Todos os tipos ({resultado.total})
            </Button>
            {resultado.grupos.map((grupo) => (
              <Button
                key={grupo.tipo}
                type="button"
                size="sm"
                variant={tipoFiltro === grupo.tipo ? "default" : "outline"}
                aria-pressed={tipoFiltro === grupo.tipo}
                onClick={() => setTipoFiltro(tipoFiltro === grupo.tipo ? "todos" : grupo.tipo)}
              >
                {ROTULOS_QUALIDADE_DADOS[grupo.tipo].titulo} ({grupo.total})
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              variant={somenteMeus ? "default" : "ghost"}
              aria-pressed={somenteMeus}
              onClick={() => setSomenteMeus((atual) => !atual)}
            >
              Somente sob minha responsabilidade
            </Button>
          </div>

          <p className="text-sm text-muted-foreground" role="status">
            {loading
              ? "Recalculando…"
              : `Exibindo ${itensFiltrados.length} de ${resultado.total} pendência(s) calculada(s).`}
          </p>

          {resultado.total === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title={
                parcial
                  ? "Nenhuma pendência confirmada nas fontes avaliadas"
                  : "Nenhuma pendência de qualidade de dados"
              }
              description={
                parcial
                  ? "Parte das fontes não pôde ser avaliada nesta rodada; recalcule quando elas estiverem disponíveis."
                  : "Contratos, aditivos, empenhos, certidões, saldos e publicações conferem nos registros atuais."
              }
            />
          ) : itensFiltrados.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="Nenhuma pendência neste filtro"
              description="Ajuste o tipo, a busca ou o filtro de responsabilidade para ver o restante da fila."
              {...(temFiltro
                ? {
                    action: {
                      label: "Limpar filtros da fila",
                      icon: RefreshCw,
                      onClick: () => {
                        setTipoFiltro("todos");
                        setSomenteMeus(false);
                      },
                    },
                  }
                : {})}
            />
          ) : (
            gruposVisiveis.map((grupo) => {
              const limite = limites[grupo.tipo] ?? LIMITE_INICIAL_POR_GRUPO;
              const visiveis = grupo.itens.slice(0, limite);
              return (
                <section key={grupo.tipo} aria-label={grupo.titulo} className="space-y-3">
                  <div>
                    <h3 className="text-base font-semibold">
                      {grupo.titulo} ({grupo.itens.length})
                    </h3>
                    <p className="text-sm text-muted-foreground">{grupo.descricao}</p>
                  </div>
                  <div className="space-y-3">
                    {visiveis.map((item) => {
                      const motivoDesabilitada = acaoDesabilitada?.(item) ?? null;
                      return (
                        <Card key={item.id}>
                          <CardContent className="space-y-2 p-4">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <p className="text-sm font-semibold">{item.titulo}</p>
                              <Badge
                                variant={
                                  item.severidade === "alta"
                                    ? "destructive"
                                    : item.severidade === "media"
                                      ? "secondary"
                                      : "outline"
                                }
                              >
                                {item.severidade === "alta"
                                  ? "Prioridade alta"
                                  : item.severidade === "media"
                                    ? "Prioridade média"
                                    : "Prioridade baixa"}
                              </Badge>
                            </div>
                            <p className="text-sm text-muted-foreground">{item.detalhe}</p>
                            <p className="text-xs text-muted-foreground">
                              Responsável sugerido: {ROTULO_PAPEL[item.responsavel.papel]} —{" "}
                              {item.responsavel.nome} · {item.prazoRotulo}
                              {item.fornecedorNome ? ` · Fornecedor: ${item.fornecedorNome}` : ""}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <Button size="sm" variant="outline" asChild>
                                <a href={item.link.href}>
                                  {item.link.label}
                                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                                </a>
                              </Button>
                              {item.acao.href &&
                              (item.acao.kind === "gerar_minuta" ||
                                item.acao.kind === "abrir_documento") ? (
                                <Button size="sm" asChild disabled={Boolean(motivoDesabilitada)}>
                                  <a
                                    href={motivoDesabilitada ? undefined : item.acao.href}
                                    aria-disabled={Boolean(motivoDesabilitada)}
                                    title={motivoDesabilitada ?? undefined}
                                  >
                                    {item.acao.label}
                                  </a>
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  type="button"
                                  disabled={Boolean(motivoDesabilitada)}
                                  title={motivoDesabilitada ?? undefined}
                                  onClick={() => onAcao(item)}
                                >
                                  {item.acao.label}
                                </Button>
                              )}
                              {motivoDesabilitada && (
                                <span className="text-xs text-muted-foreground">
                                  {motivoDesabilitada}
                                </span>
                              )}
                            </div>
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                  {grupo.itens.length > visiveis.length && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setLimites((atual) => ({
                          ...atual,
                          [grupo.tipo]: limite + LIMITE_INICIAL_POR_GRUPO,
                        }))
                      }
                    >
                      Mostrar mais ({grupo.itens.length - visiveis.length} restante(s) neste tipo)
                    </Button>
                  )}
                </section>
              );
            })
          )}
        </>
      )}
    </div>
  );
}
