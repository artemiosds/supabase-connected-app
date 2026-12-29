import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Bell,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FileText,
  History,
  Loader2,
  Receipt,
  RefreshCw,
  ScrollText,
  Search,
  ShieldCheck,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  carregarTodasAsPaginas,
  db,
  listContractExpiryAlertDeliveries,
  loadContractAmendments,
} from "@/lib/db";
import { isMissingSchemaError } from "@/lib/schema-fallback";
import {
  buildContractTimeline,
  filterContractTimeline,
  formatarDataHoraEvento,
  groupContractTimelineByMonth,
  ROTULOS_TIPO_LINHA_TEMPO,
  type ContractTimelineEvent,
  type ContractTimelineInput,
  type ContractTimelineKind,
  type TimelineGeneratedDocumentRow,
} from "@/lib/contract-timeline";

const ICONES: Record<ContractTimelineKind, LucideIcon> = {
  contrato: ScrollText,
  aditivo: FilePlus2,
  minuta: FileText,
  empenho: Receipt,
  ordem: Truck,
  certidao: ShieldCheck,
  alerta: Bell,
  auditoria: History,
};

type DadosLinhaTempo = Omit<
  ContractTimelineInput,
  "showTestData" | "canOpenDocuments" | "canOpenSupplier" | "actorNames"
> & { actorNames: Map<string, string> };

type ResultadoFonte<T> = { rows: T[]; indisponivel?: string };

async function fonte<T>(
  rotulo: string,
  consultar: () => Promise<T[]>,
  mensagemMigration?: { identificadores: string[]; mensagem: string },
): Promise<ResultadoFonte<T>> {
  try {
    return { rows: await consultar() };
  } catch (error) {
    if (mensagemMigration && isMissingSchemaError(error, mensagemMigration.identificadores)) {
      return { rows: [], indisponivel: mensagemMigration.mensagem };
    }
    return { rows: [], indisponivel: `${rotulo} (erro ao carregar)` };
  }
}

function emBlocos<T>(valores: T[], tamanho = 200): T[][] {
  const blocos: T[][] = [];
  for (let inicio = 0; inicio < valores.length; inicio += tamanho) {
    blocos.push(valores.slice(inicio, inicio + tamanho));
  }
  return blocos;
}

/**
 * Linha do tempo única do contrato (Fase 3): seção no cartão do contrato que
 * agrega, somente leitura, contrato, aditivos, minutas vinculadas, empenhos,
 * ordens, certidões do fornecedor, alertas enviados e auditoria. Cada fonte
 * falha de forma independente (migration pendente degrada só aquela fonte);
 * permissões continuam sendo as do banco (RLS/RPC) e dados de teste seguem a
 * alternância global da tela.
 */
export function ContractTimelinePanel(props: {
  tenantId: string;
  contractId: string;
  contractNumber: string;
  supplierId: string | null;
  supplierName: string | null;
  showTestData: boolean;
  canOpenDocuments: boolean;
  canOpenSupplier: boolean;
  /** Abre a seção original no cartão (aditivos, empenhos, itens/ordens). */
  onOpenOriginal: (kind: ContractTimelineKind) => void;
}) {
  const [dados, setDados] = useState<DadosLinhaTempo | null>(null);
  const [fontesIndisponiveis, setFontesIndisponiveis] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(false);
  const [recarregar, setRecarregar] = useState(0);
  const [tipo, setTipo] = useState<ContractTimelineKind | "todos">("todos");
  const [busca, setBusca] = useState("");
  const [gruposRecolhidos, setGruposRecolhidos] = useState<Record<string, boolean>>({});
  const requisicaoRef = useRef(0);
  const escopo = `${props.tenantId}:${props.contractId}`;

  const carregar = useCallback(async () => {
    const requisicao = ++requisicaoRef.current;
    setLoading(true);
    setErro(false);
    setDados(null);
    setFontesIndisponiveis([]);
    const tenantId = props.tenantId;
    const contractId = props.contractId;
    try {
      const { data: contrato, error: erroContrato } = await db
        .from("contracts")
        .select(
          "id,number,object,instrument_type,supplier_id,total_value,start_date,end_date,status,created_at,created_by",
        )
        .eq("tenant_id", tenantId)
        .eq("id", contractId)
        .maybeSingle();
      if (requisicao !== requisicaoRef.current) return;
      if (erroContrato || !contrato) throw erroContrato ?? new Error("contrato indisponível");

      const aditivos = await fonte("aditivos", () =>
        loadContractAmendments({ tenantId, contractId }).then((resultado) => resultado.data),
      );
      if (requisicao !== requisicaoRef.current) return;
      const amendmentIds = aditivos.rows.map((item) => item.id);

      const [minutas, empenhos, itens, certidoes, alertas] = await Promise.all([
        fonte<TimelineGeneratedDocumentRow>(
          "minutas geradas",
          async () => {
            const porContrato = await carregarTodasAsPaginas<TimelineGeneratedDocumentRow>(
              (inicio, fim) =>
                db
                  .from("generated_documents")
                  .select(
                    "id,title,status,document_type,amendment_id,created_at,created_by,signed_at",
                  )
                  .eq("tenant_id", tenantId)
                  .eq("contract_id", contractId)
                  .order("created_at", { ascending: false })
                  .order("id", { ascending: false })
                  .range(inicio, fim),
            );
            const porAditivo: TimelineGeneratedDocumentRow[] = [];
            for (const bloco of emBlocos(amendmentIds)) {
              porAditivo.push(
                ...(await carregarTodasAsPaginas<TimelineGeneratedDocumentRow>((inicio, fim) =>
                  db
                    .from("generated_documents")
                    .select(
                      "id,title,status,document_type,amendment_id,created_at,created_by,signed_at",
                    )
                    .eq("tenant_id", tenantId)
                    .in("amendment_id", bloco)
                    .order("created_at", { ascending: false })
                    .order("id", { ascending: false })
                    .range(inicio, fim),
                )),
              );
            }
            const unicas = new Map<string, TimelineGeneratedDocumentRow>();
            for (const doc of [...porContrato, ...porAditivo]) unicas.set(doc.id, doc);
            return [...unicas.values()];
          },
          {
            identificadores: ["amendment_id"],
            mensagem: "minutas vinculadas ao aditivo (aguardando migration do vínculo)",
          },
        ).then(async (resultado) => {
          // Sem a coluna do vínculo, ainda dá para mostrar as minutas do contrato.
          if (!resultado.indisponivel?.includes("aguardando migration")) return resultado;
          const degradado = await fonte<TimelineGeneratedDocumentRow>("minutas geradas", () =>
            carregarTodasAsPaginas((inicio, fim) =>
              db
                .from("generated_documents")
                .select("id,title,status,document_type,created_at,created_by,signed_at")
                .eq("tenant_id", tenantId)
                .eq("contract_id", contractId)
                .order("created_at", { ascending: false })
                .order("id", { ascending: false })
                .range(inicio, fim),
            ).then((rows) => rows.map((row) => ({ ...row, amendment_id: null }))),
          );
          return { rows: degradado.rows, indisponivel: resultado.indisponivel };
        }),
        fonte(
          "empenhos",
          () =>
            carregarTodasAsPaginas((inicio, fim) =>
              db
                .from("contract_commitments")
                .select(
                  "id,number,amount,issued_on,status,notes,created_at,created_by,cancelled_at,cancelled_by,cancellation_reason",
                )
                .eq("tenant_id", tenantId)
                .eq("contract_id", contractId)
                .order("issued_on", { ascending: false })
                .order("id", { ascending: false })
                .range(inicio, fim),
            ),
          {
            identificadores: ["contract_commitments"],
            mensagem: "empenhos (aguardando migration do saldo financeiro)",
          },
        ),
        fonte("itens e ordens", () =>
          carregarTodasAsPaginas((inicio, fim) =>
            db
              .from("contract_items")
              .select("id,line_number,description,unit")
              .eq("tenant_id", tenantId)
              .eq("contract_id", contractId)
              .order("line_number")
              .order("id")
              .range(inicio, fim),
          ),
        ),
        props.supplierId
          ? fonte("certidões do fornecedor", () =>
              carregarTodasAsPaginas((inicio, fim) =>
                db
                  .from("supplier_documents")
                  .select(
                    "id,supplier_id,title,document_type,issue_date,expires_at,status,created_at,created_by",
                  )
                  .eq("tenant_id", tenantId)
                  .eq("supplier_id", props.supplierId as string)
                  .order("created_at", { ascending: false })
                  .order("id", { ascending: false })
                  .range(inicio, fim),
              ),
            )
          : Promise.resolve({ rows: [] } as ResultadoFonte<never>),
        fonte(
          "alertas enviados",
          async () => {
            const { data, error } = await listContractExpiryAlertDeliveries({
              p_tenant_id: tenantId,
              p_contract_id: contractId,
            });
            if (error) throw error;
            return data ?? [];
          },
          {
            identificadores: ["list_contract_expiry_alert_deliveries"],
            mensagem: "alertas enviados (aguardando migration da Fase 3)",
          },
        ),
      ]);
      if (requisicao !== requisicaoRef.current) return;

      const movimentacoes = itens.rows.length
        ? await fonte("ordens de fornecimento/serviço", async () => {
            const rows = [];
            for (const bloco of emBlocos(itens.rows.map((item) => item.id))) {
              rows.push(
                ...(await carregarTodasAsPaginas((inicio, fim) =>
                  db
                    .from("contract_item_movements")
                    .select(
                      "id,contract_item_id,movement_type,quantity,unit_value_snapshot,reason,reference_number,created_at,created_by",
                    )
                    .eq("tenant_id", tenantId)
                    .in("contract_item_id", bloco)
                    .order("created_at", { ascending: false })
                    .order("id", { ascending: false })
                    .range(inicio, fim),
                )),
              );
            }
            return rows;
          })
        : { rows: [] };
      if (requisicao !== requisicaoRef.current) return;

      const idsAuditaveis = [
        contractId,
        ...amendmentIds,
        ...minutas.rows.map((doc) => doc.id),
        ...empenhos.rows.map((item) => item.id),
        ...itens.rows.map((item) => item.id),
        ...movimentacoes.rows.map((item) => item.id),
        ...certidoes.rows.map((doc) => doc.id),
      ];
      const auditoria = await fonte("auditoria", async () => {
        const rows = [];
        for (const bloco of emBlocos([...new Set(idsAuditaveis)])) {
          rows.push(
            ...(await carregarTodasAsPaginas((inicio, fim) =>
              db
                .from("audit_events")
                .select("id,action,actor_id,created_at,details,entity,entity_id")
                .eq("tenant_id", tenantId)
                .in("entity", [
                  "contracts",
                  "contract_amendments",
                  "generated_documents",
                  "contract_commitments",
                  "contract_items",
                  "contract_item_movements",
                  "supplier_documents",
                ])
                .in("entity_id", bloco)
                .order("created_at", { ascending: false })
                .order("id", { ascending: false })
                .range(inicio, fim),
            )),
          );
        }
        return rows;
      });
      if (requisicao !== requisicaoRef.current) return;

      // Nomes de autores/destinatários pelas rotas já existentes (vínculos da
      // Secretaria e perfis); quem não resolve degrada para rótulo genérico.
      const actorIds = [
        ...new Set(
          [
            contrato.created_by,
            ...aditivos.rows.map((item) => item.created_by),
            ...minutas.rows.map((doc) => doc.created_by),
            ...empenhos.rows.flatMap((item) => [item.created_by, item.cancelled_by]),
            ...movimentacoes.rows.map((item) => item.created_by),
            ...certidoes.rows.map((doc) => doc.created_by),
            ...alertas.rows.map((item) => item.recipient_user_id),
            ...auditoria.rows.map((item) => item.actor_id),
          ].filter((id): id is string => Boolean(id)),
        ),
      ];
      const actorNames = new Map<string, string>();
      for (const bloco of emBlocos(actorIds, 100)) {
        const { data: membros } = await db
          .from("tenant_memberships")
          .select("user_id,profiles(full_name)")
          .eq("tenant_id", tenantId)
          .eq("status", "active")
          .in("user_id", bloco);
        for (const membro of membros ?? []) {
          const nome = membro.profiles?.full_name?.trim();
          if (nome) actorNames.set(membro.user_id, nome);
        }
        const restantes = bloco.filter((id) => !actorNames.has(id));
        if (restantes.length > 0) {
          const { data: perfis } = await db
            .from("profiles")
            .select("id,full_name")
            .in("id", restantes);
          for (const perfil of perfis ?? []) {
            if (perfil.full_name?.trim()) actorNames.set(perfil.id, perfil.full_name.trim());
          }
        }
      }
      if (requisicao !== requisicaoRef.current) return;

      setFontesIndisponiveis(
        [aditivos, minutas, empenhos, itens, certidoes, alertas, movimentacoes, auditoria]
          .map((resultado) => resultado.indisponivel)
          .filter((mensagem): mensagem is string => Boolean(mensagem)),
      );
      setDados({
        contract: contrato,
        supplierName: props.supplierName,
        amendments: aditivos.rows,
        generatedDocuments: minutas.rows,
        commitments: empenhos.rows,
        contractItems: itens.rows,
        movements: movimentacoes.rows,
        supplierDocuments: certidoes.rows,
        alertDeliveries: alertas.rows,
        auditEvents: auditoria.rows,
        actorNames,
      });
    } catch {
      if (requisicao !== requisicaoRef.current) return;
      setErro(true);
    } finally {
      if (requisicao === requisicaoRef.current) setLoading(false);
    }
    // supplierName entra só como rótulo; recarregar por ele não é necessário.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escopo, recarregar]);

  useEffect(() => {
    setTipo("todos");
    setBusca("");
    setGruposRecolhidos({});
    void carregar();
  }, [carregar]);

  useEffect(() => {
    setGruposRecolhidos({});
  }, [tipo, busca]);

  const eventos = useMemo(
    () =>
      dados
        ? buildContractTimeline({
            ...dados,
            showTestData: props.showTestData,
            canOpenDocuments: props.canOpenDocuments,
            canOpenSupplier: props.canOpenSupplier,
          })
        : [],
    [dados, props.showTestData, props.canOpenDocuments, props.canOpenSupplier],
  );
  const contagemPorTipo = useMemo(() => {
    const contagem = new Map<ContractTimelineKind, number>();
    for (const evento of eventos) contagem.set(evento.kind, (contagem.get(evento.kind) ?? 0) + 1);
    return contagem;
  }, [eventos]);
  const filtrados = useMemo(
    () => filterContractTimeline(eventos, tipo, busca),
    [eventos, tipo, busca],
  );
  const grupos = useMemo(() => groupContractTimelineByMonth(filtrados), [filtrados]);

  const renderEvento = (evento: ContractTimelineEvent) => {
    const Icone = ICONES[evento.kind];
    return (
      <li key={evento.id} className="border-l-2 border-primary/30 py-2 pl-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="text-xs">
                <Icone className="mr-1 h-3 w-3" aria-hidden="true" />
                {ROTULOS_TIPO_LINHA_TEMPO[evento.kind]}
              </Badge>
              <span className="text-xs text-muted-foreground">
                {formatarDataHoraEvento(evento)}
              </span>
            </div>
            <p className="mt-1 break-words text-sm">{evento.summary}</p>
            {(evento.actorName || evento.actorId) && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                por {evento.actorName ?? "usuário do sistema"}
              </p>
            )}
          </div>
          {evento.link &&
            (evento.link.destino === "rota" ? (
              <Button size="sm" variant="outline" className="shrink-0 text-sm" asChild>
                <Link to={evento.link.to as never} search={(evento.link.search ?? {}) as never}>
                  {evento.link.label}
                </Link>
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                className="shrink-0 text-sm"
                onClick={() => props.onOpenOriginal(evento.kind)}
              >
                {evento.link.label}
              </Button>
            ))}
        </div>
      </li>
    );
  };

  return (
    <section
      aria-label={`Linha do tempo do contrato ${props.contractNumber}`}
      className="space-y-3 rounded-lg border bg-muted/20 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">Linha do tempo</h3>
        <Button
          size="sm"
          variant="ghost"
          className="text-sm"
          disabled={loading}
          onClick={() => setRecarregar((atual) => atual + 1)}
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          )}
          Atualizar
        </Button>
      </div>

      {loading ? (
        <div
          className="space-y-2"
          aria-busy="true"
          aria-label="Carregando linha do tempo do contrato"
        >
          <Skeleton className="h-10 w-full max-w-md rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : erro ? (
        <div role="alert" className="space-y-2">
          <p className="text-sm">Não foi possível carregar a linha do tempo deste contrato.</p>
          <Button
            size="sm"
            variant="outline"
            className="text-sm"
            onClick={() => setRecarregar((atual) => atual + 1)}
          >
            Tentar novamente
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 w-full max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                className="pl-9 text-sm"
                aria-label="Buscar na linha do tempo"
                placeholder="Buscar por número, título, autor…"
                value={busca}
                onChange={(event) => setBusca(event.target.value)}
              />
            </div>
            <Select
              value={tipo}
              onValueChange={(value) => setTipo(value as ContractTimelineKind | "todos")}
            >
              <SelectTrigger
                className="w-full text-sm sm:w-[260px]"
                aria-label="Filtrar linha do tempo por tipo"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os tipos ({eventos.length})</SelectItem>
                {(Object.keys(ROTULOS_TIPO_LINHA_TEMPO) as ContractTimelineKind[])
                  .filter((kind) => (contagemPorTipo.get(kind) ?? 0) > 0)
                  .map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {ROTULOS_TIPO_LINHA_TEMPO[kind]} ({contagemPorTipo.get(kind)})
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {filtrados.length} de {eventos.length} evento(s), mais recente primeiro.
            </p>
          </div>

          {fontesIndisponiveis.length > 0 && (
            <p className="rounded-md border bg-background p-3 text-sm text-muted-foreground">
              Parte da linha do tempo não carregou: {fontesIndisponiveis.join("; ")}. O restante
              está atualizado.
            </p>
          )}

          {eventos.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum evento foi encontrado para este contrato.
            </p>
          ) : filtrados.length === 0 ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Nenhum evento corresponde ao filtro e à busca aplicados.
              </p>
              <Button
                size="sm"
                variant="outline"
                className="text-sm"
                onClick={() => {
                  setTipo("todos");
                  setBusca("");
                }}
              >
                Limpar filtro e busca
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {grupos.map((grupo, indice) => {
                const recolhido = gruposRecolhidos[grupo.key] ?? indice > 0;
                const conteudoId = `linha-tempo-${props.contractId}-${grupo.key}`;
                return (
                  <div key={grupo.key} className="rounded-md border bg-background">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-2 rounded-md p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-expanded={!recolhido}
                      aria-controls={conteudoId}
                      onClick={() =>
                        setGruposRecolhidos((atual) => ({ ...atual, [grupo.key]: !recolhido }))
                      }
                    >
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        {recolhido ? (
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        )}
                        {grupo.label}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {grupo.events.length} evento(s)
                      </span>
                    </button>
                    {!recolhido && (
                      <ol id={conteudoId} className="space-y-1 px-3 pb-3">
                        {grupo.events.map(renderEvento)}
                      </ol>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            Eventos referenciam os objetos originais, sem duplicar dados. A auditoria aparece para
            quem tem permissão de auditoria nesta Secretaria.
          </p>
        </>
      )}
    </section>
  );
}
