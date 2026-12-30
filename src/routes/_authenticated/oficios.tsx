import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Copy,
  Download,
  FileText,
  Loader2,
  MailPlus,
  Plus,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useTenant } from "@/hooks/use-tenant";
import type { Tables } from "@/integrations/supabase/types";
import { bancoNaoConfigurado, carregarTodasAsPaginas, db } from "@/lib/db";
import { exportarCsv } from "@/lib/csv-export";
import {
  OFFICIAL_LETTER_SECTOR_SUGGESTIONS,
  OFFICIAL_LETTER_STATUSES,
  filterOfficialLetters,
  findRecentOfficialLetterDuplicate,
  formatOfficialLetterNumber,
  formatOfficialLetterReference,
  nextOfficialLetterActions,
  normalizeOfficialLetterText,
  officialLetterStatusLabel,
  type OfficialLetterStatus,
} from "@/lib/official-letters";

export const Route = createFileRoute("/_authenticated/oficios")({
  head: () => ({ meta: [{ title: "Ofícios — Primus Gestão" }] }),
  component: OficiosPage,
  validateSearch: (
    search: Record<string, unknown>,
  ): { novo?: "1"; oficio?: string; voltar?: "pendencias" } => ({
    ...(search["novo"] === 1 || search["novo"] === "1" ? { novo: "1" as const } : {}),
    ...(typeof search["oficio"] === "string" && search["oficio"]
      ? { oficio: search["oficio"] }
      : {}),
    ...(search["voltar"] === "pendencias" ? { voltar: "pendencias" as const } : {}),
  }),
});

type OfficialLetter = Tables<"official_letters">;
type OfficialLetterSequence = Tables<"official_letter_sequences">;

const CHAVE_SETOR = "primus:oficios-setor";
const CHAVE_RASCUNHO = "primus:oficio-rascunho";
const MEIOS_ENVIO = [
  "E-mail",
  "Protocolo físico",
  "Sistema eletrônico",
  "WhatsApp institucional",
  "Entrega em mãos",
];

function anoAtualSaoPaulo(): number {
  return Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
    }).format(new Date()),
  );
}

function formatarData(valor: string | null): string {
  if (!valor) return "—";
  const data = valor.includes("T") ? new Date(valor) : new Date(`${valor}T12:00:00`);
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(data);
}

function classeSituacao(status: string): string {
  switch (status) {
    case "responded":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "awaiting_response":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "cancelled":
      return "border-destructive/35 bg-destructive/10 text-destructive";
    case "sent":
      return "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300";
    default:
      return "border-primary/30 bg-primary/10 text-primary";
  }
}

function OficiosPage() {
  const { novo: novoAtalho, oficio: oficioAtalho } = Route.useSearch();
  const navigate = useNavigate();
  const { selecionado, loading: carregandoTenant } = useTenant();
  const anoCorrente = anoAtualSaoPaulo();

  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [oficios, setOficios] = useState<OfficialLetter[]>([]);
  const [sequencias, setSequencias] = useState<OfficialLetterSequence[]>([]);
  const [responsaveis, setResponsaveis] = useState<Record<string, string>>({});
  const [podeCriar, setPodeCriar] = useState(false);
  const [podeAtualizar, setPodeAtualizar] = useState(false);
  const [tenantCarregadoId, setTenantCarregadoId] = useState<string | null>(null);
  const requisicaoRef = useRef(0);

  const [anoFiltro, setAnoFiltro] = useState(anoCorrente);
  const [setorFiltro, setSetorFiltro] = useState<string>(() => {
    if (typeof window === "undefined") return "planejamento";
    return window.localStorage.getItem(CHAVE_SETOR) || "planejamento";
  });
  const [situacaoFiltro, setSituacaoFiltro] = useState("todos");
  const [busca, setBusca] = useState("");

  const [dialogNovoAberto, setDialogNovoAberto] = useState(false);
  const [setor, setSetor] = useState("Planejamento");
  const [assunto, setAssunto] = useState("");
  const [destinatario, setDestinatario] = useState("");
  const [referencia, setReferencia] = useState("");
  const [prazoResposta, setPrazoResposta] = useState("");
  const [emitindo, setEmitindo] = useState(false);
  const [emitido, setEmitido] = useState<OfficialLetter | null>(null);
  const [erroEmissao, setErroEmissao] = useState<string | null>(null);
  const [rascunhoRestaurado, setRascunhoRestaurado] = useState(false);
  const atalhoNovoConsumidoRef = useRef(false);
  const [oficioDestaqueId, setOficioDestaqueId] = useState<string | null>(null);
  const oficioAtalhoConsumidoRef = useRef<string | null>(null);

  const [acao, setAcao] = useState<{
    oficio: OfficialLetter;
    situacao: OfficialLetterStatus;
  } | null>(null);
  const [meioEnvio, setMeioEnvio] = useState("");
  const [motivoCancelamento, setMotivoCancelamento] = useState("");
  const [salvandoAcao, setSalvandoAcao] = useState(false);

  const carregar = useCallback(async () => {
    const req = ++requisicaoRef.current;
    if (!selecionado?.id) {
      setOficios([]);
      setSequencias([]);
      setResponsaveis({});
      setPodeCriar(false);
      setPodeAtualizar(false);
      setErro(null);
      setLoading(false);
      setTenantCarregadoId(null);
      return;
    }

    setLoading(true);
    setErro(null);
    try {
      const [oficiosCarregados, sequenciasCarregadas, capsRes] = await Promise.all([
        carregarTodasAsPaginas<OfficialLetter>((inicio, fim) =>
          db
            .from("official_letters")
            .select("*")
            .eq("tenant_id", selecionado.id)
            .order("issued_at", { ascending: false })
            .order("id", { ascending: false })
            .range(inicio, fim),
        ),
        carregarTodasAsPaginas<OfficialLetterSequence>((inicio, fim) =>
          db
            .from("official_letter_sequences")
            .select("*")
            .eq("tenant_id", selecionado.id)
            .order("year", { ascending: false })
            .order("sector_key", { ascending: true })
            .range(inicio, fim),
        ),
        db.rpc("get_document_capabilities", { p_tenant_id: selecionado.id }),
      ]);

      if (req !== requisicaoRef.current) return;
      if (capsRes.error) throw capsRes.error;

      const idsResponsaveis = [...new Set(oficiosCarregados.map((oficio) => oficio.issued_by))];
      let nomes: Record<string, string> = {};
      if (idsResponsaveis.length > 0) {
        const { data: perfis, error: perfisError } = await db
          .from("profiles")
          .select("id, full_name")
          .in("id", idsResponsaveis);
        if (req !== requisicaoRef.current) return;
        if (!perfisError) {
          nomes = Object.fromEntries((perfis ?? []).map((perfil) => [perfil.id, perfil.full_name]));
        }
      }

      setOficios(oficiosCarregados);
      setSequencias(sequenciasCarregadas);
      setResponsaveis(nomes);
      setPodeCriar(Boolean(capsRes.data?.[0]?.can_create));
      setPodeAtualizar(Boolean(capsRes.data?.[0]?.can_update));
      setTenantCarregadoId(selecionado.id);
    } catch (cause) {
      if (req !== requisicaoRef.current) return;
      const mensagem =
        cause instanceof Error ? cause.message : "Não foi possível carregar os ofícios.";
      setErro(
        bancoNaoConfigurado(mensagem)
          ? "O Controle de Ofícios ainda não foi liberado no banco desta Secretaria."
          : mensagem,
      );
      setTenantCarregadoId(selecionado.id);
    } finally {
      if (req === requisicaoRef.current) setLoading(false);
    }
  }, [selecionado?.id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  useEffect(() => {
    window.localStorage.setItem(CHAVE_SETOR, setorFiltro);
  }, [setorFiltro]);

  // Pendência que resolve: ?oficio=<id> abre já no ofício, com filtros
  // ajustados e a linha destacada; nenhuma situação muda sozinha.
  useEffect(() => {
    if (!oficioAtalho || loading || tenantCarregadoId !== selecionado?.id) return;
    if (oficioAtalhoConsumidoRef.current === oficioAtalho) return;
    const oficio = oficios.find((item) => item.id === oficioAtalho);
    oficioAtalhoConsumidoRef.current = oficioAtalho;
    if (!oficio) return;
    setAnoFiltro(oficio.year);
    setSetorFiltro(oficio.sector_key);
    setSituacaoFiltro("todos");
    setBusca("");
    setOficioDestaqueId(oficio.id);
    requestAnimationFrame(() => {
      document
        .getElementById(`oficio-${oficio.id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [oficioAtalho, loading, tenantCarregadoId, selecionado?.id, oficios]);

  const anos = useMemo(() => {
    const valores = new Set<number>([anoCorrente]);
    for (const oficio of oficios) valores.add(oficio.year);
    for (const sequencia of sequencias) valores.add(sequencia.year);
    return [...valores].sort((a, b) => b - a);
  }, [anoCorrente, oficios, sequencias]);

  const setores = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const nome of OFFICIAL_LETTER_SECTOR_SUGGESTIONS) {
      mapa.set(normalizeOfficialLetterText(nome), nome);
    }
    for (const sequencia of sequencias) mapa.set(sequencia.sector_key, sequencia.sector_name);
    for (const oficio of oficios) mapa.set(oficio.sector_key, oficio.sector_name);
    return [...mapa.entries()]
      .map(([key, nome]) => ({ key, nome }))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [oficios, sequencias]);

  const destinatariosUsados = useMemo(
    () =>
      [...new Set(oficios.map((oficio) => oficio.recipient))].sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
    [oficios],
  );

  const filtrados = useMemo(
    () =>
      filterOfficialLetters(oficios, {
        year: anoFiltro,
        sectorKey: setorFiltro,
        status: situacaoFiltro,
        search: busca,
      }).sort((a, b) => {
        if (a.sector_key !== b.sector_key)
          return a.sector_name.localeCompare(b.sector_name, "pt-BR");
        return b.number - a.number;
      }),
    [anoFiltro, busca, oficios, setorFiltro, situacaoFiltro],
  );

  const sequenciaSelecionada = useMemo(
    () =>
      setorFiltro === "todos"
        ? null
        : (sequencias.find(
            (sequencia) => sequencia.year === anoFiltro && sequencia.sector_key === setorFiltro,
          ) ?? null),
    [anoFiltro, sequencias, setorFiltro],
  );

  const aguardando = useMemo(
    () =>
      oficios.filter(
        (oficio) =>
          oficio.year === anoFiltro &&
          (setorFiltro === "todos" || oficio.sector_key === setorFiltro) &&
          oficio.status === "awaiting_response",
      ).length,
    [anoFiltro, oficios, setorFiltro],
  );

  const vencidosSemResposta = useMemo(() => {
    const hoje = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    return oficios.filter(
      (oficio) =>
        oficio.year === anoFiltro &&
        (setorFiltro === "todos" || oficio.sector_key === setorFiltro) &&
        oficio.status === "awaiting_response" &&
        oficio.response_due_date !== null &&
        oficio.response_due_date < hoje,
    ).length;
  }, [anoFiltro, oficios, setorFiltro]);

  const duplicadoRecente = useMemo(
    () =>
      findRecentOfficialLetterDuplicate(oficios, {
        sectorName: setor,
        subject: assunto,
        recipient: destinatario,
      }),
    [assunto, destinatario, oficios, setor],
  );

  const dadosAtuais = Boolean(selecionado?.id) && tenantCarregadoId === selecionado?.id;

  function abrirNovo() {
    const setorAtual =
      setorFiltro === "todos"
        ? "Planejamento"
        : (setores.find((item) => item.key === setorFiltro)?.nome ?? "Planejamento");
    setErroEmissao(null);
    setEmitido(null);
    // Rascunho local (só neste navegador): retoma o digitado sem consumir
    // número. Número só nasce na emissão, pela RPC existente.
    let restaurado = false;
    try {
      const bruto = window.localStorage.getItem(CHAVE_RASCUNHO);
      const rascunho = bruto
        ? (JSON.parse(bruto) as {
            tenantId?: string;
            setor?: string;
            assunto?: string;
            destinatario?: string;
            referencia?: string;
            prazoResposta?: string;
          })
        : null;
      if (rascunho && rascunho.tenantId === selecionado?.id) {
        setSetor(rascunho.setor || setorAtual);
        setAssunto(rascunho.assunto ?? "");
        setDestinatario(rascunho.destinatario ?? "");
        setReferencia(rascunho.referencia ?? "");
        setPrazoResposta(rascunho.prazoResposta ?? "");
        restaurado = Boolean(rascunho.assunto || rascunho.destinatario);
      }
    } catch {
      restaurado = false;
    }
    if (!restaurado) {
      setSetor(setorAtual);
      setAssunto("");
      setDestinatario("");
      setReferencia("");
      setPrazoResposta("");
    }
    setRascunhoRestaurado(restaurado);
    setDialogNovoAberto(true);
  }

  function descartarRascunhoOficio() {
    window.localStorage.removeItem(CHAVE_RASCUNHO);
    setRascunhoRestaurado(false);
    setAssunto("");
    setDestinatario("");
    setReferencia("");
    setPrazoResposta("");
    setErroEmissao(null);
  }

  // Atalho direto da entrada básica/busca: abre o formulário curto sem
  // passar pela lista. Sem permissão, orienta e não abre.
  useEffect(() => {
    if (novoAtalho !== "1" || atalhoNovoConsumidoRef.current) return;
    if (loading || !selecionado?.id || tenantCarregadoId !== selecionado.id) return;
    atalhoNovoConsumidoRef.current = true;
    if (podeCriar) abrirNovo();
    else toast.error("Seu perfil não possui permissão para emitir ofícios.");
    // Limpa o ?novo=1 sem navegar pelo roteador: a navegação remontava a
    // tela e fechava o formulário recém-aberto, caindo na lista.
    const url = new URL(window.location.href);
    url.searchParams.delete("novo");
    window.history.replaceState(window.history.state, "", url);
    // abrirNovo lê o estado já carregado desta renderização.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novoAtalho, loading, selecionado?.id, tenantCarregadoId, podeCriar, navigate]);

  useEffect(() => {
    if (!dialogNovoAberto || emitido || !selecionado?.id) return;
    if (!assunto && !destinatario && !referencia && !prazoResposta) return;
    window.localStorage.setItem(
      CHAVE_RASCUNHO,
      JSON.stringify({
        tenantId: selecionado.id,
        setor,
        assunto,
        destinatario,
        referencia,
        prazoResposta,
      }),
    );
  }, [
    dialogNovoAberto,
    emitido,
    selecionado?.id,
    setor,
    assunto,
    destinatario,
    referencia,
    prazoResposta,
  ]);

  async function emitirOficio() {
    if (!selecionado?.id || emitindo) return;
    if (setor.trim().length < 2 || assunto.trim().length < 3 || destinatario.trim().length < 2) {
      setErroEmissao("Informe setor, assunto e destinatário. O que você digitou foi mantido.");
      return;
    }
    setErroEmissao(null);

    setEmitindo(true);
    try {
      const { data, error } = await db.rpc("issue_official_letter", {
        p_tenant_id: selecionado.id,
        p_sector_name: setor.trim(),
        p_subject: assunto.trim(),
        p_recipient: destinatario.trim(),
        p_related_reference: referencia.trim() || null,
        p_response_due_date: prazoResposta || null,
      });
      if (error) throw error;
      if (!data) throw new Error("O banco não retornou o ofício emitido.");

      const novo = data as OfficialLetter;
      window.localStorage.removeItem(CHAVE_RASCUNHO);
      setRascunhoRestaurado(false);
      setEmitido(novo);
      setAnoFiltro(novo.year);
      setSetorFiltro(novo.sector_key);
      setSituacaoFiltro("todos");
      setBusca("");
      toast.success(`Ofício ${formatOfficialLetterReference(novo)} emitido.`);
      await carregar();
    } catch (cause) {
      // Erro preserva o digitado para corrigir e tentar de novo.
      setErroEmissao(
        cause instanceof Error
          ? `${cause.message} Confira os campos e tente novamente; nada foi apagado.`
          : "Não foi possível emitir o ofício. Confira os campos e tente novamente; nada foi apagado.",
      );
    } finally {
      setEmitindo(false);
    }
  }

  async function copiarNumero(oficio: OfficialLetter) {
    const texto = `Ofício nº ${formatOfficialLetterReference(oficio)}`;
    try {
      await navigator.clipboard.writeText(texto);
      toast.success("Número copiado.");
    } catch {
      toast.error("Não foi possível copiar automaticamente.");
    }
  }

  function abrirAcao(oficio: OfficialLetter, situacao: OfficialLetterStatus) {
    setAcao({ oficio, situacao });
    setMeioEnvio(oficio.delivery_method ?? "");
    setMotivoCancelamento("");
  }

  async function salvarAcao() {
    if (!selecionado?.id || !acao || salvandoAcao) return;
    if (
      (acao.situacao === "sent" || acao.situacao === "awaiting_response") &&
      !acao.oficio.sent_at &&
      meioEnvio.trim().length < 2
    ) {
      toast.error("Informe o meio de envio.");
      return;
    }
    if (acao.situacao === "cancelled" && motivoCancelamento.trim().length < 3) {
      toast.error("Informe o motivo do cancelamento.");
      return;
    }

    setSalvandoAcao(true);
    try {
      const { error } = await db.rpc("update_official_letter_status", {
        p_tenant_id: selecionado.id,
        p_letter_id: acao.oficio.id,
        p_status: acao.situacao,
        p_delivery_method: meioEnvio.trim() || null,
        p_cancellation_reason: motivoCancelamento.trim() || null,
      });
      if (error) throw error;
      toast.success(
        `Ofício marcado como ${officialLetterStatusLabel(acao.situacao).toLowerCase()}.`,
      );
      setAcao(null);
      await carregar();
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Não foi possível atualizar a situação.",
      );
    } finally {
      setSalvandoAcao(false);
    }
  }

  function exportar() {
    const ok = exportarCsv(
      `oficios-${anoFiltro}.csv`,
      [
        {
          header: "Número",
          value: (oficio) => formatOfficialLetterNumber(oficio.number, oficio.year),
        },
        { header: "Data de emissão", value: (oficio) => formatarData(oficio.issued_at) },
        { header: "Setor", value: (oficio) => oficio.sector_name },
        { header: "Assunto", value: (oficio) => oficio.subject },
        { header: "Destinatário", value: (oficio) => oficio.recipient },
        { header: "Referência relacionada", value: (oficio) => oficio.related_reference ?? "" },
        { header: "Responsável", value: (oficio) => responsaveis[oficio.issued_by] ?? "" },
        { header: "Situação", value: (oficio) => officialLetterStatusLabel(oficio.status) },
        { header: "Data de envio", value: (oficio) => formatarData(oficio.sent_at) },
        { header: "Meio de envio", value: (oficio) => oficio.delivery_method ?? "" },
        { header: "Prazo de resposta", value: (oficio) => formatarData(oficio.response_due_date) },
        { header: "Data da resposta", value: (oficio) => formatarData(oficio.responded_at) },
        { header: "Motivo do cancelamento", value: (oficio) => oficio.cancellation_reason ?? "" },
      ],
      filtrados,
    );
    if (ok) toast.success("Lista de ofícios exportada.");
  }

  if (carregandoTenant) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="primus-module-title">Ofícios</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Controle rápido dos números emitidos por setor, com assunto, destinatário, envio e
            resposta registrados.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportar} disabled={filtrados.length === 0}>
            <Download className="size-4" aria-hidden="true" /> Exportar CSV
          </Button>
          {podeCriar && (
            <Button onClick={abrirNovo} disabled={!selecionado}>
              <Plus className="size-4" aria-hidden="true" /> Novo ofício
            </Button>
          )}
        </div>
      </div>

      {!selecionado ? (
        <Alert>
          <AlertTitle>Selecione uma Secretaria</AlertTitle>
          <AlertDescription>
            Escolha uma Secretaria no seletor superior para controlar os ofícios.
          </AlertDescription>
        </Alert>
      ) : erro ? (
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar os ofícios</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      ) : loading || !dadosAtuais ? (
        <div className="space-y-4" aria-busy="true" aria-label="Carregando ofícios">
          <div className="grid gap-3 sm:grid-cols-3">
            {[1, 2, 3].map((item) => (
              <Skeleton key={item} className="h-28 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="rounded-2xl">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Último número usado
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold tracking-tight">
                  {setorFiltro === "todos"
                    ? "Por setor"
                    : sequenciaSelecionada
                      ? formatOfficialLetterNumber(
                          sequenciaSelecionada.last_number,
                          sequenciaSelecionada.year,
                        )
                      : "Nenhum"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {setorFiltro === "todos"
                    ? "Selecione um setor para ver sua sequência."
                    : `${setores.find((item) => item.key === setorFiltro)?.nome ?? "Setor"} · ${anoFiltro}`}
                </p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Próximo número previsto
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold tracking-tight">
                  {setorFiltro === "todos"
                    ? "Por setor"
                    : formatOfficialLetterNumber(
                        (sequenciaSelecionada?.last_number ?? 0) + 1,
                        anoFiltro,
                      )}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Confirmado somente ao emitir, para não duplicar.
                </p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <Clock3 className="size-4" aria-hidden="true" /> Aguardando resposta
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold tracking-tight">{aguardando}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {vencidosSemResposta > 0
                    ? `${vencidosSemResposta} com prazo vencido.`
                    : "Nenhum prazo vencido neste filtro."}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card className="rounded-2xl">
            <CardContent className="space-y-4 pt-6">
              <div className="grid gap-3 md:grid-cols-[130px_minmax(180px,1fr)_210px_minmax(220px,1.4fr)]">
                <div className="space-y-1.5">
                  <Label htmlFor="oficios-ano">Ano</Label>
                  <Select
                    value={String(anoFiltro)}
                    onValueChange={(valor) => setAnoFiltro(Number(valor))}
                  >
                    <SelectTrigger id="oficios-ano" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {anos.map((ano) => (
                        <SelectItem key={ano} value={String(ano)}>
                          {ano}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="oficios-setor">Setor</Label>
                  <Select value={setorFiltro} onValueChange={setSetorFiltro}>
                    <SelectTrigger id="oficios-setor" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos os setores</SelectItem>
                      {setores.map((item) => (
                        <SelectItem key={item.key} value={item.key}>
                          {item.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="oficios-situacao">Situação</Label>
                  <Select value={situacaoFiltro} onValueChange={setSituacaoFiltro}>
                    <SelectTrigger id="oficios-situacao" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todas</SelectItem>
                      {OFFICIAL_LETTER_STATUSES.map((status) => (
                        <SelectItem key={status} value={status}>
                          {officialLetterStatusLabel(status)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="oficios-busca">Buscar</Label>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="oficios-busca"
                      value={busca}
                      onChange={(event) => setBusca(event.target.value)}
                      placeholder="Número, assunto ou destinatário"
                      className="pl-9"
                    />
                  </div>
                </div>
              </div>

              {filtrados.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title="Nenhum ofício encontrado"
                  description="Ajuste os filtros ou emita o primeiro ofício deste setor. O número só é consumido na emissão."
                  {...(podeCriar
                    ? {
                        action: {
                          label: "Novo ofício",
                          onClick: abrirNovo,
                          icon: Plus,
                        },
                      }
                    : {})}
                />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border/70">
                  <table className="w-full min-w-[980px] text-left text-sm">
                    <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Número</th>
                        <th className="px-4 py-3 font-semibold">Data</th>
                        <th className="px-4 py-3 font-semibold">Setor</th>
                        <th className="px-4 py-3 font-semibold">Assunto</th>
                        <th className="px-4 py-3 font-semibold">Destinatário</th>
                        <th className="px-4 py-3 font-semibold">Responsável</th>
                        <th className="px-4 py-3 font-semibold">Situação</th>
                        <th className="px-4 py-3 font-semibold">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtrados.map((oficio) => {
                        const prazoVencido =
                          oficio.status === "awaiting_response" &&
                          oficio.response_due_date !== null &&
                          oficio.response_due_date <
                            new Intl.DateTimeFormat("en-CA", {
                              timeZone: "America/Sao_Paulo",
                              year: "numeric",
                              month: "2-digit",
                              day: "2-digit",
                            }).format(new Date());
                        return (
                          <tr
                            key={oficio.id}
                            id={`oficio-${oficio.id}`}
                            className={`border-t border-border/60 align-top ${oficioDestaqueId === oficio.id ? "bg-primary/10 outline outline-2 -outline-offset-2 outline-primary/50" : ""}`}
                          >
                            <td className="whitespace-nowrap px-4 py-3 font-semibold">
                              {formatOfficialLetterNumber(oficio.number, oficio.year)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                              {formatarData(oficio.issued_at)}
                            </td>
                            <td className="px-4 py-3">{oficio.sector_name}</td>
                            <td className="max-w-xs px-4 py-3">
                              <span className="font-medium">{oficio.subject}</span>
                              {oficio.related_reference && (
                                <span className="mt-0.5 block text-xs text-muted-foreground">
                                  {oficio.related_reference}
                                </span>
                              )}
                              {oficio.response_due_date && (
                                <span
                                  className={`mt-0.5 block text-xs ${prazoVencido ? "font-semibold text-destructive" : "text-muted-foreground"}`}
                                >
                                  Resposta até {formatarData(oficio.response_due_date)}
                                  {prazoVencido ? " · vencido" : ""}
                                </span>
                              )}
                              {oficio.status === "cancelled" && oficio.cancellation_reason && (
                                <span className="mt-0.5 block text-xs text-muted-foreground">
                                  Motivo: {oficio.cancellation_reason}
                                </span>
                              )}
                            </td>
                            <td className="max-w-[220px] px-4 py-3">{oficio.recipient}</td>
                            <td className="px-4 py-3 text-muted-foreground">
                              {responsaveis[oficio.issued_by] ?? "—"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3">
                              <Badge
                                variant="outline"
                                className={`rounded-full ${classeSituacao(oficio.status)}`}
                              >
                                {officialLetterStatusLabel(oficio.status)}
                              </Badge>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex max-w-[260px] flex-wrap gap-1.5">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => void copiarNumero(oficio)}
                                >
                                  <Copy className="size-3.5" aria-hidden="true" /> Copiar
                                </Button>
                                {podeAtualizar &&
                                  nextOfficialLetterActions(oficio.status).map((situacao) => (
                                    <Button
                                      key={situacao}
                                      size="sm"
                                      variant={situacao === "cancelled" ? "ghost" : "outline"}
                                      className={
                                        situacao === "cancelled"
                                          ? "text-destructive hover:text-destructive"
                                          : undefined
                                      }
                                      onClick={() => abrirAcao(oficio, situacao)}
                                    >
                                      {officialLetterStatusLabel(situacao)}
                                    </Button>
                                  ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                {filtrados.length} ofício(s) neste filtro. Número cancelado permanece no histórico e
                nunca é reutilizado.
              </p>
            </CardContent>
          </Card>
        </>
      )}

      <Dialog
        open={dialogNovoAberto}
        onOpenChange={(aberto) => !emitindo && setDialogNovoAberto(aberto)}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          {emitido ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <CheckCircle2 className="size-5 text-emerald-600" aria-hidden="true" />
                  Ofício emitido
                </DialogTitle>
                <DialogDescription>
                  Use este número no documento. Ele já ficou registrado no controle.
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-2xl border border-primary/20 bg-primary/5 px-4 py-6 text-center">
                <p className="text-sm text-muted-foreground">Ofício nº</p>
                <p className="mt-1 text-3xl font-bold tracking-tight">
                  {formatOfficialLetterReference(emitido)}
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  {emitido.subject} · {emitido.recipient}
                </p>
              </div>
              <DialogFooter className="flex-col gap-2 sm:flex-col sm:items-stretch">
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => void copiarNumero(emitido)}>
                    <Copy className="size-4" aria-hidden="true" /> Copiar número
                  </Button>
                  {podeAtualizar && (
                    <>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setDialogNovoAberto(false);
                          abrirAcao(emitido, "sent");
                        }}
                      >
                        Marcar como enviado
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setDialogNovoAberto(false);
                          abrirAcao(emitido, "awaiting_response");
                        }}
                      >
                        Aguardar resposta
                      </Button>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={abrirNovo}>
                    Emitir outro
                  </Button>
                  <Button onClick={() => setDialogNovoAberto(false)}>Concluir</Button>
                </div>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Novo ofício</DialogTitle>
                <DialogDescription>
                  Setor já preenchido pelo último usado. Informe destinatário e assunto e pegue o
                  número — ele só é consumido na emissão.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                {rascunhoRestaurado && (
                  <Alert>
                    <AlertTitle>Rascunho recuperado neste navegador</AlertTitle>
                    <AlertDescription className="flex flex-wrap items-center gap-2">
                      <span>Confira os dados antes de emitir. Nenhum número foi consumido.</span>
                      <Button size="sm" variant="outline" onClick={descartarRascunhoOficio}>
                        Descartar rascunho
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}
                {erroEmissao && (
                  <Alert variant="destructive">
                    <AlertTitle>Não foi possível emitir</AlertTitle>
                    <AlertDescription>{erroEmissao}</AlertDescription>
                  </Alert>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="novo-oficio-setor">Setor</Label>
                  <Input
                    id="novo-oficio-setor"
                    value={setor}
                    onChange={(event) => setSetor(event.target.value)}
                    list="oficios-setores-sugeridos"
                    autoComplete="off"
                  />
                  <datalist id="oficios-setores-sugeridos">
                    {setores.map((item) => (
                      <option key={item.key} value={item.nome} />
                    ))}
                  </datalist>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="novo-oficio-destinatario">Destinatário</Label>
                  <Input
                    id="novo-oficio-destinatario"
                    value={destinatario}
                    onChange={(event) => setDestinatario(event.target.value)}
                    list="oficios-destinatarios-usados"
                    placeholder="Órgão, setor, empresa ou pessoa"
                    autoComplete="off"
                  />
                  <datalist id="oficios-destinatarios-usados">
                    {destinatariosUsados.map((nome) => (
                      <option key={nome} value={nome} />
                    ))}
                  </datalist>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="novo-oficio-assunto">Assunto</Label>
                  <Input
                    id="novo-oficio-assunto"
                    value={assunto}
                    onChange={(event) => setAssunto(event.target.value)}
                    placeholder="Ex.: Solicitação de documentos do contrato"
                  />
                </div>
                <details
                  className="rounded-xl border p-3"
                  open={Boolean(referencia || prazoResposta)}
                >
                  <summary className="cursor-pointer text-sm font-medium">
                    Mais informações (opcional)
                  </summary>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="novo-oficio-referencia">
                        Referência relacionada (opcional)
                      </Label>
                      <Input
                        id="novo-oficio-referencia"
                        value={referencia}
                        onChange={(event) => setReferencia(event.target.value)}
                        placeholder="Processo, contrato ou fornecedor"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="novo-oficio-prazo">Prazo de resposta (opcional)</Label>
                      <Input
                        id="novo-oficio-prazo"
                        type="date"
                        value={prazoResposta}
                        onChange={(event) => setPrazoResposta(event.target.value)}
                      />
                    </div>
                  </div>
                </details>
                {duplicadoRecente && (
                  <Alert>
                    <AlertTriangle className="size-4" aria-hidden="true" />
                    <AlertTitle>Possível duplicidade recente</AlertTitle>
                    <AlertDescription>
                      Já existe o Ofício nº {formatOfficialLetterReference(duplicadoRecente)} com o
                      mesmo assunto e destinatário nos últimos 30 dias. Confira antes de emitir
                      outro.
                    </AlertDescription>
                  </Alert>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialogNovoAberto(false)}>
                  Cancelar
                </Button>
                <Button onClick={() => void emitirOficio()} disabled={emitindo}>
                  {emitindo ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <MailPlus className="size-4" aria-hidden="true" />
                  )}
                  Emitir e pegar número
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(acao)}
        onOpenChange={(aberto) => !salvandoAcao && !aberto && setAcao(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {acao
                ? `Marcar como ${officialLetterStatusLabel(acao.situacao).toLowerCase()}`
                : "Atualizar ofício"}
            </DialogTitle>
            <DialogDescription>
              {acao
                ? `Ofício nº ${formatOfficialLetterReference(acao.oficio)} — ${acao.oficio.subject}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {acao && (acao.situacao === "sent" || acao.situacao === "awaiting_response") && (
            <div className="space-y-1.5">
              <Label htmlFor="oficio-meio-envio">Meio de envio</Label>
              <Input
                id="oficio-meio-envio"
                value={meioEnvio}
                onChange={(event) => setMeioEnvio(event.target.value)}
                list="oficios-meios-envio"
                placeholder="Ex.: E-mail"
                autoComplete="off"
              />
              <datalist id="oficios-meios-envio">
                {MEIOS_ENVIO.map((meio) => (
                  <option key={meio} value={meio} />
                ))}
              </datalist>
            </div>
          )}
          {acao?.situacao === "cancelled" && (
            <div className="space-y-1.5">
              <Label htmlFor="oficio-motivo-cancelamento">Motivo do cancelamento</Label>
              <Textarea
                id="oficio-motivo-cancelamento"
                value={motivoCancelamento}
                onChange={(event) => setMotivoCancelamento(event.target.value)}
                placeholder="Explique por que este número não será usado."
                rows={4}
              />
              <p className="text-xs text-muted-foreground">
                O número continuará no histórico e nunca será reutilizado.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAcao(null)} disabled={salvandoAcao}>
              Voltar
            </Button>
            <Button
              variant={acao?.situacao === "cancelled" ? "destructive" : "default"}
              onClick={() => void salvarAcao()}
              disabled={salvandoAcao}
            >
              {salvandoAcao && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
