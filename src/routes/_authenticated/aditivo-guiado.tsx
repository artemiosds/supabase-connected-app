import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, FileText, Loader2, Save, Search } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { OfflineDraftBanner } from "@/components/common/offline-draft-banner";
import { useAuth } from "@/hooks/use-auth";
import { useContractCapabilities } from "@/hooks/use-contract-capabilities";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useSupplierOptions } from "@/hooks/use-supplier-options";
import { useTenant } from "@/hooks/use-tenant";
import { useTestDataVisibility } from "@/hooks/use-test-data-visibility";
import {
  AMENDMENT_EFFECT_KINDS,
  amendmentEffects,
  amendmentKindForEffects,
  describeAmendmentEffects,
  isDraftAmendment,
  type AmendmentEffectKind,
} from "@/lib/amendment-draft";
import { isCommercialModuleEnabled } from "@/lib/commercial-access";
import { dataHojeLocalISO, formatarData, formatarMoeda } from "@/lib/contratacao";
import { calcularLimitesArt125, ROTULOS_TIPO_ADITIVO } from "@/lib/contract-amendments";
import { sugerirProximoNumeroAditivo } from "@/lib/contract-extension-helper";
import { calculateContractFinancialBalance } from "@/lib/contract-financial-balance";
import {
  carregarTodasAsPaginas,
  db,
  loadContractAmendments,
  saveAmendmentDraft,
  type ContractAmendmentRow,
} from "@/lib/db";
import {
  buildGuidedEffects,
  guidedAmendmentPreview,
  validateGuidedAmendment,
  type GuidedAmendmentInput,
  type GuidedValueMode,
} from "@/lib/guided-amendment";
import { AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE, isMissingSchemaError } from "@/lib/schema-fallback";
import { isTestContract, partitionTestData, testSupplierIdSet } from "@/lib/test-data-visibility";

// Fase 2 do Modo Básico — aditivo guiado em 4 passos. É só a frente
// simples: grava o mesmo aditivo em elaboração, com as mesmas permissões
// (amendments:create/update), limites legais e vínculo único de minuta do
// sistema completo. Formalizar continua ação separada na Central de
// aditivos; nada aqui aplica efeito ao contrato.

export const Route = createFileRoute("/_authenticated/aditivo-guiado")({
  head: () => ({ meta: [{ title: "Fazer aditivo — Primus Gestão" }] }),
  component: AditivoGuiado,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search["contrato"] === "string" && search["contrato"]
      ? { contrato: search["contrato"] }
      : {}),
    ...(typeof search["aditivo"] === "string" && search["aditivo"]
      ? { aditivo: search["aditivo"] }
      : {}),
  }),
});

type ContratoGuiado = {
  id: string;
  number: string;
  object: string;
  supplier_id: string | null;
  instrument_type: string;
  total_value: number;
  start_date: string;
  end_date: string;
  manager_name: string | null;
  inspector_name: string | null;
  status: string;
};

type Empenho = { contract_id: string; amount: number; status: string };
type Minuta = { id: string; amendment_id: string; status: string };

const normalizar = (texto: string) =>
  texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("pt-BR");

const nomeInstrumento = (contrato: Pick<ContratoGuiado, "instrument_type">) =>
  contrato.instrument_type === "ata_registro_precos" ? "Ata" : "Contrato";

const DESCRICAO_EFEITO: Record<AmendmentEffectKind, string> = {
  prorrogacao: "Estender a vigência até uma nova data final.",
  acrescimo: "Aumentar o valor do contrato.",
  supressao: "Diminuir o valor do contrato.",
  reajuste: "Atualizar o valor por índice ou repactuação.",
};

function AditivoGuiado() {
  const { contrato: contratoParam, aditivo: aditivoParam } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { session } = useAuth();
  const { selecionado, loading: carregandoTenant } = useTenant();
  const { capabilities } = useContractCapabilities(selecionado?.id);
  const { loadOptions } = useSupplierOptions(session?.user.id);
  const { showTestData, setShowTestData } = useTestDataVisibility();

  const [contratos, setContratos] = useState<ContratoGuiado[]>([]);
  const [fornecedores, setFornecedores] = useState<
    Array<{ id: string; legal_name: string; trade_name: string | null }>
  >([]);
  const [aditivos, setAditivos] = useState<ContractAmendmentRow[]>([]);
  const [empenhos, setEmpenhos] = useState<Empenho[]>([]);
  const [minutas, setMinutas] = useState<Minuta[]>([]);
  const [suportaRascunho, setSuportaRascunho] = useState(true);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState<string | null>(null);

  const [passo, setPasso] = useState(1);
  const [busca, setBusca] = useState("");
  const [contratoId, setContratoId] = useState("");
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [salvoId, setSalvoId] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erroPasso, setErroPasso] = useState<string | null>(null);
  const inicializadoRef = useRef<string | null>(null);

  const [form, setForm] = useState<GuidedAmendmentInput>({
    numero: "",
    efeitosSelecionados: [],
    novaData: "",
    valores: {},
    modos: {},
    justificativa: "",
    dataAssinatura: "",
    isReforma: false,
    supressaoConsensual: false,
  });

  const tenantId = selecionado?.id;
  const userId = session?.user.id ?? "";
  const moduloContratos = selecionado
    ? isCommercialModuleEnabled(selecionado.enabled_modules, "contratos")
    : false;
  const moduloDocumentos = selecionado
    ? isCommercialModuleEnabled(selecionado.enabled_modules, "documentos")
    : false;
  // null = capacidade desconhecida: não esconder por incerteza; o banco decide.
  const podeCriar = capabilities === null || capabilities.amendmentsCreate;
  const podeEditar = capabilities === null || capabilities.amendmentsUpdate;
  const podeGerarMinuta =
    moduloDocumentos && (capabilities === null || capabilities.documentsGenerate);

  useEffect(() => {
    inicializadoRef.current = null;
    setContratoId("");
    setEditandoId(null);
    setSalvoId(null);
    setPasso(1);
    setErroPasso(null);
    if (!tenantId || !userId) {
      setCarregando(false);
      return;
    }
    let ativo = true;
    setCarregando(true);
    setErroCarga(null);
    void (async () => {
      try {
        const [contratosRows, fornecedoresRows, aditivosRows, empenhosRows, minutasRows] =
          await Promise.all([
            carregarTodasAsPaginas<ContratoGuiado>((inicio, fim) =>
              db
                .from("contracts")
                .select(
                  "id,number,object,supplier_id,instrument_type,total_value,start_date,end_date,manager_name,inspector_name,status",
                )
                .eq("tenant_id", tenantId)
                .order("end_date", { ascending: true })
                .order("id")
                .range(inicio, fim),
            ),
            loadOptions(tenantId),
            loadContractAmendments({ tenantId }),
            carregarTodasAsPaginas<Empenho>((inicio, fim) =>
              db
                .from("contract_commitments")
                .select("contract_id,amount,status")
                .eq("tenant_id", tenantId)
                .order("id")
                .range(inicio, fim),
            ).catch(() => [] as Empenho[]),
            carregarTodasAsPaginas<Minuta>((inicio, fim) =>
              db
                .from("generated_documents")
                .select("id,amendment_id,status")
                .eq("tenant_id", tenantId)
                .not("amendment_id", "is", null)
                .order("id")
                .range(inicio, fim),
            ).catch(() => [] as Minuta[]),
          ]);
        if (!ativo) return;
        setContratos(contratosRows);
        setFornecedores(fornecedoresRows);
        setAditivos(aditivosRows.data);
        setSuportaRascunho(aditivosRows.supportsDrafts);
        setEmpenhos(empenhosRows);
        setMinutas(minutasRows);
      } catch (error) {
        if (ativo) {
          setErroCarga(
            error instanceof Error ? error.message : "Não foi possível carregar os contratos.",
          );
        }
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [tenantId, userId, loadOptions]);

  const idsTeste = useMemo(() => testSupplierIdSet(fornecedores), [fornecedores]);
  const contratosVisiveis = useMemo(() => {
    const particao = partitionTestData(contratos, (contrato) => isTestContract(contrato, idsTeste));
    return showTestData ? contratos : particao.visible;
  }, [contratos, idsTeste, showTestData]);
  const nomeFornecedor = (contrato: ContratoGuiado) => {
    const fornecedor = fornecedores.find((item) => item.id === contrato.supplier_id);
    return fornecedor?.trade_name || fornecedor?.legal_name || "Fornecedor não informado";
  };
  const contrato = contratos.find((item) => item.id === contratoId) ?? null;
  const aditivosContrato = useMemo(
    () => aditivos.filter((item) => item.contract_id === contratoId),
    [aditivos, contratoId],
  );
  const empenhosContrato = useMemo(
    () => empenhos.filter((item) => item.contract_id === contratoId),
    [empenhos, contratoId],
  );
  const minutaExistente = useMemo(() => {
    const alvo = salvoId ?? editandoId;
    return alvo
      ? (minutas.find((item) => item.amendment_id === alvo && item.status !== "cancelled") ?? null)
      : null;
  }, [minutas, salvoId, editandoId]);

  const rascunhosRetomaveis = useMemo(
    () =>
      aditivos
        .filter(
          (item) =>
            isDraftAmendment(item) &&
            contratosVisiveis.some((contratoItem) => contratoItem.id === item.contract_id),
        )
        .slice(0, 5),
    [aditivos, contratosVisiveis],
  );

  function preencherDoRascunho(aditivo: ContractAmendmentRow) {
    const efeitos = amendmentEffects(aditivo);
    setContratoId(aditivo.contract_id);
    setEditandoId(aditivo.id);
    setSalvoId(null);
    setForm({
      numero: aditivo.number,
      efeitosSelecionados: efeitos.map((efeito) => efeito.kind),
      novaData: efeitos.find((efeito) => efeito.kind === "prorrogacao")?.new_end_date ?? "",
      valores: Object.fromEntries(
        efeitos
          .filter((efeito) => efeito.kind !== "prorrogacao" && efeito.value_change)
          .map((efeito) => [
            efeito.kind,
            String(Math.abs(efeito.value_change ?? 0)).replace(".", ","),
          ]),
      ),
      modos: {},
      justificativa: aditivo.notes ?? "",
      dataAssinatura: aditivo.signed_at ?? "",
      isReforma: false,
      supressaoConsensual: false,
    });
    setPasso(2);
    setErroPasso(null);
  }

  // Atalho da entrada/central: ?contrato= pré-seleciona; ?aditivo= retoma.
  useEffect(() => {
    if (carregando || !tenantId || inicializadoRef.current === tenantId) return;
    if (!aditivoParam && !contratoParam) {
      inicializadoRef.current = tenantId;
      return;
    }
    inicializadoRef.current = tenantId;
    if (aditivoParam) {
      const aditivo = aditivos.find((item) => item.id === aditivoParam);
      if (aditivo && isDraftAmendment(aditivo)) {
        const dono = contratos.find((item) => item.id === aditivo.contract_id);
        if (dono && isTestContract(dono, idsTeste)) setShowTestData(true);
        preencherDoRascunho(aditivo);
        return;
      }
      toast.error("O aditivo em elaboração solicitado não está disponível nesta Secretaria.");
    }
    if (contratoParam) {
      const alvo = contratos.find((item) => item.id === contratoParam);
      if (alvo) {
        if (isTestContract(alvo, idsTeste)) setShowTestData(true);
        setContratoId(alvo.id);
        setPasso(2);
      } else {
        toast.error("O contrato solicitado não está disponível nesta Secretaria.");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregando, tenantId, aditivoParam, contratoParam]);

  // Sugere o próximo número ao escolher o contrato (editável no passo 3).
  useEffect(() => {
    if (!contratoId || editandoId) return;
    setForm((atual) =>
      atual.numero
        ? atual
        : {
            ...atual,
            numero: sugerirProximoNumeroAditivo(
              aditivos.filter((item) => item.contract_id === contratoId),
            ),
          },
    );
  }, [contratoId, editandoId, aditivos]);

  // Rascunho local do navegador: erro ou saída não apaga o digitado.
  const dadosLocais = useMemo(
    () =>
      contratoId && (form.efeitosSelecionados.length > 0 || form.justificativa.trim())
        ? {
            contratoId,
            editandoId: editandoId ?? "",
            numero: form.numero,
            efeitosSelecionados: form.efeitosSelecionados,
            novaData: form.novaData,
            valores: form.valores,
            modos: form.modos,
            justificativa: form.justificativa,
            dataAssinatura: form.dataAssinatura,
            isReforma: form.isReforma,
            supressaoConsensual: form.supressaoConsensual,
          }
        : { contratoId: "", numero: "", justificativa: "" },
    [contratoId, editandoId, form],
  );
  const { isOnline, draftAvailable, lastSavedAt, restoreDraft, discardDraft, clearDraft } =
    useFormDraft({
      tenantId: tenantId ?? "",
      userId,
      formId: "aditivo_guiado",
      currentData: dadosLocais as Record<string, unknown>,
      debounceMs: 300,
      onRestore: (data) => {
        const restaurado = data as typeof dadosLocais & Partial<GuidedAmendmentInput>;
        if (restaurado.contratoId) setContratoId(restaurado.contratoId);
        setEditandoId(restaurado.editandoId || null);
        setForm((atual) => ({
          ...atual,
          numero: restaurado.numero ?? atual.numero,
          efeitosSelecionados: restaurado.efeitosSelecionados ?? atual.efeitosSelecionados,
          novaData: restaurado.novaData ?? "",
          valores: restaurado.valores ?? {},
          modos: restaurado.modos ?? {},
          justificativa: restaurado.justificativa ?? "",
          dataAssinatura: restaurado.dataAssinatura ?? "",
          isReforma: Boolean(restaurado.isReforma),
          supressaoConsensual: Boolean(restaurado.supressaoConsensual),
        }));
        setPasso(2);
      },
    });

  const efeitos = contrato ? buildGuidedEffects(form, Number(contrato.total_value)) : [];
  const previa = contrato
    ? guidedAmendmentPreview({ contrato, effects: efeitos, commitments: empenhosContrato })
    : null;
  const validacao = contrato
    ? validateGuidedAmendment({
        contrato,
        aditivosExistentes: aditivosContrato.filter((item) => item.id !== editandoId),
        input: form,
        editandoId,
        aditivosDoContrato: aditivosContrato,
        hoje: dataHojeLocalISO(),
      })
    : null;
  const limites = contrato
    ? calcularLimitesArt125({
        valorVigenteAtual: Number(contrato.total_value),
        aditivos: aditivosContrato,
        isReformaEdificioOuEquipamento: form.isReforma,
      })
    : null;
  const saldoContrato = (item: ContratoGuiado) =>
    calculateContractFinancialBalance({
      currentContractValue: Number(item.total_value),
      commitments: empenhos.filter((empenho) => empenho.contract_id === item.id),
    }).availableValue;

  const contratosFiltrados = contratosVisiveis
    .filter((item) => item.status !== "arquivado" && item.status !== "rescindido")
    .filter((item) => {
      const termo = normalizar(busca.trim());
      if (!termo) return true;
      return normalizar(`${item.number} ${item.object} ${nomeFornecedor(item)}`).includes(termo);
    })
    .slice(0, 20);

  function avancar() {
    setErroPasso(null);
    if (passo === 1) {
      if (!contrato) {
        setErroPasso("Escolha o contrato para continuar.");
        return;
      }
      setPasso(2);
      return;
    }
    if (passo === 2) {
      if (form.efeitosSelecionados.length === 0) {
        setErroPasso("Escolha o que vai mudar: prorrogação, acréscimo, supressão ou reajuste.");
        return;
      }
      setPasso(3);
      return;
    }
    if (passo === 3) {
      const incompleto = efeitos.find(
        (efeito) =>
          (efeito.kind === "prorrogacao" && !efeito.new_end_date) ||
          (efeito.kind !== "prorrogacao" && !efeito.value_change),
      );
      if (incompleto) {
        setErroPasso(
          incompleto.kind === "prorrogacao"
            ? "Informe a nova data final da prorrogação para conferir o antes/depois."
            : `Informe o valor ou percentual de ${ROTULOS_TIPO_ADITIVO[incompleto.kind]} para conferir o antes/depois.`,
        );
        return;
      }
      if (!form.numero.trim()) {
        setErroPasso("Informe o número do termo (a sugestão pode ser ajustada).");
        return;
      }
      setPasso(4);
    }
  }

  async function salvar(gerarMinuta: boolean) {
    if (!contrato || !tenantId || salvando) return;
    if (!userId) {
      setErroPasso("Não foi possível identificar o usuário da sessão. Entre novamente.");
      return;
    }
    if (validacao && !validacao.podeSalvar) {
      setErroPasso(validacao.erro);
      return;
    }
    setSalvando(true);
    setErroPasso(null);
    try {
      const { data, error } = await saveAmendmentDraft({
        payload: {
          tenant_id: tenantId,
          contract_id: contrato.id,
          number: form.numero.trim(),
          kind: amendmentKindForEffects(efeitos),
          effects: efeitos,
          signed_at: form.dataAssinatura || null,
          notes: form.justificativa.trim() || null,
        },
        userId,
        ...(editandoId ? { amendmentId: editandoId } : {}),
      });
      if (error || !data) {
        // Erro orienta e preserva tudo o que foi digitado.
        setErroPasso(
          error && isMissingSchemaError(error, ["status", "effects"])
            ? AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE
            : `${error?.message ?? "Não foi possível salvar."} Nada foi perdido: confira e tente de novo.`,
        );
        return;
      }
      clearDraft();
      setSalvoId(data.id);
      setEditandoId(data.id);
      toast.success("Aditivo salvo em elaboração. Nenhum efeito foi aplicado ao contrato.");
      if (gerarMinuta) {
        void navigate({ to: "/documentos", search: { aditivo: data.id } as never });
      }
    } finally {
      setSalvando(false);
    }
  }

  if (carregandoTenant || carregando) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
      </div>
    );
  }

  const semPermissao = editandoId ? !podeEditar : !podeCriar;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 pb-10">
      <header className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link to="/painel">
            <ArrowLeft className="size-4" aria-hidden />
            Voltar ao início
          </Link>
        </Button>
        <h1 className="text-3xl font-bold tracking-tight">Fazer aditivo</h1>
        <p className="text-base text-muted-foreground">
          Passo {passo} de 4 —{" "}
          {["Qual contrato?", "O que vai mudar?", "Informe só a mudança", "Confira"][passo - 1]}
        </p>
        <div className="flex gap-1.5" aria-hidden>
          {[1, 2, 3, 4].map((item) => (
            <span
              key={item}
              className={`h-1.5 flex-1 rounded-full ${item <= passo ? "bg-primary" : "bg-muted"}`}
            />
          ))}
        </div>
      </header>

      {!selecionado ? (
        <Alert>
          <AlertTitle>Nenhuma Secretaria selecionada</AlertTitle>
          <AlertDescription>Selecione uma Secretaria vinculada para continuar.</AlertDescription>
        </Alert>
      ) : !moduloContratos ? (
        <Alert>
          <AlertTitle>Módulo de contratos desligado</AlertTitle>
          <AlertDescription>
            O módulo de contratos não está habilitado nesta Secretaria.
          </AlertDescription>
        </Alert>
      ) : erroCarga ? (
        <Alert>
          <AlertTitle>Não foi possível carregar</AlertTitle>
          <AlertDescription>{erroCarga}</AlertDescription>
        </Alert>
      ) : (
        <>
          {!suportaRascunho && (
            <Alert>
              <AlertTitle>Em elaboração indisponível</AlertTitle>
              <AlertDescription>{AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE}</AlertDescription>
            </Alert>
          )}
          {semPermissao && (
            <Alert>
              <AlertTitle>Sem permissão para aditivo</AlertTitle>
              <AlertDescription>
                Seu perfil não tem a permissão de {editandoId ? "editar" : "criar"} aditivos nesta
                Secretaria. Você pode conferir os dados, mas salvar será recusado.
              </AlertDescription>
            </Alert>
          )}
          <OfflineDraftBanner
            isOnline={isOnline}
            draftDate={draftAvailable?.savedAt ?? null}
            lastSavedAt={lastSavedAt}
            onRestore={restoreDraft}
            onDiscard={discardDraft}
          />
          {erroPasso && (
            <Alert className="border-destructive/40">
              <AlertTitle>Confira antes de continuar</AlertTitle>
              <AlertDescription>{erroPasso}</AlertDescription>
            </Alert>
          )}

          {passo === 1 && (
            <section className="space-y-4" aria-label="Escolher contrato">
              {rascunhosRetomaveis.length > 0 && (
                <div className="space-y-2">
                  <h2 className="text-lg font-semibold">Continuar de onde parou</h2>
                  <ul className="divide-y rounded-2xl border bg-card">
                    {rascunhosRetomaveis.map((aditivo) => {
                      const dono = contratos.find((item) => item.id === aditivo.contract_id);
                      return (
                        <li key={aditivo.id}>
                          <button
                            type="button"
                            className="flex w-full flex-wrap items-center justify-between gap-2 px-5 py-4 text-left hover:bg-primary/[0.03] focus-visible:outline-2 focus-visible:outline-ring"
                            onClick={() => preencherDoRascunho(aditivo)}
                          >
                            <span>
                              <span className="block font-semibold">
                                {aditivo.number} — {dono ? nomeInstrumento(dono) : "Contrato"}{" "}
                                {dono?.number ?? ""}
                              </span>
                              <span className="block text-sm text-muted-foreground">
                                {describeAmendmentEffects(amendmentEffects(aditivo)).join(" · ") ||
                                  "Em elaboração"}
                              </span>
                            </span>
                            <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="busca-contrato">Buscar por número, fornecedor ou objeto</Label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <Input
                    id="busca-contrato"
                    className="pl-9"
                    value={busca}
                    onChange={(event) => setBusca(event.target.value)}
                    placeholder="Ex.: 012/2026 ou nome do fornecedor"
                  />
                </div>
              </div>
              {contratosFiltrados.length === 0 ? (
                <p className="rounded-2xl border bg-card px-5 py-4 text-sm text-muted-foreground">
                  Nenhum contrato encontrado. Ajuste a busca ou confira se o contrato já foi
                  cadastrado.
                </p>
              ) : (
                <ul className="divide-y rounded-2xl border bg-card">
                  {contratosFiltrados.map((item) => {
                    const saldo = saldoContrato(item);
                    const selecionadoItem = item.id === contratoId;
                    const encerrado = item.status === "encerrado";
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          aria-pressed={selecionadoItem}
                          disabled={encerrado}
                          className={`w-full px-5 py-4 text-left focus-visible:outline-2 focus-visible:outline-ring ${
                            encerrado
                              ? "cursor-not-allowed opacity-60"
                              : selecionadoItem
                                ? "bg-primary/[0.06]"
                                : "hover:bg-primary/[0.03]"
                          }`}
                          onClick={() => {
                            if (item.id !== contratoId) {
                              // Trocar de contrato não carrega número/efeitos do anterior.
                              setForm({
                                numero: "",
                                efeitosSelecionados: [],
                                novaData: "",
                                valores: {},
                                modos: {},
                                justificativa: "",
                                dataAssinatura: "",
                                isReforma: false,
                                supressaoConsensual: false,
                              });
                            }
                            setContratoId(item.id);
                            setEditandoId(null);
                            setSalvoId(null);
                            setErroPasso(null);
                          }}
                        >
                          <span className="block font-semibold">
                            {nomeInstrumento(item)} {item.number} — {nomeFornecedor(item)}
                          </span>
                          <span className="block truncate text-sm text-muted-foreground">
                            {item.object}
                          </span>
                          <span className="mt-1 block text-sm">
                            Vigência até {formatarData(item.end_date)} · Valor{" "}
                            {formatarMoeda(Number(item.total_value))} · Saldo{" "}
                            {saldo === null
                              ? "ainda não calculado (faltam empenhos)"
                              : formatarMoeda(saldo)}
                            {item.manager_name || item.inspector_name
                              ? ` · Responsável: ${item.manager_name || item.inspector_name}`
                              : ""}
                            {encerrado
                              ? " · Encerrado — não recebe novo aditivo neste fluxo"
                              : item.status === "suspenso"
                                ? " · Suspenso — confira antes de formalizar"
                                : ""}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {passo === 2 && contrato && (
            <section className="space-y-4" aria-label="O que vai mudar">
              <p className="rounded-2xl border bg-card px-5 py-4 text-sm">
                {nomeInstrumento(contrato)} <strong>{contrato.number}</strong> —{" "}
                {nomeFornecedor(contrato)} · vigência até {formatarData(contrato.end_date)} ·{" "}
                {formatarMoeda(Number(contrato.total_value))}
              </p>
              <fieldset className="grid gap-3">
                <legend className="text-lg font-semibold">O que vai mudar?</legend>
                <p className="text-sm text-muted-foreground">
                  Marque uma ou mais mudanças do mesmo termo. Combinar gera um aditivo composto.
                </p>
                {AMENDMENT_EFFECT_KINDS.map((kind) => {
                  const vedado =
                    kind === "acrescimo" && contrato.instrument_type === "ata_registro_precos";
                  const marcado = form.efeitosSelecionados.includes(kind);
                  return (
                    <label
                      key={kind}
                      className={`flex items-start gap-3 rounded-2xl border bg-card px-5 py-4 ${
                        vedado ? "opacity-60" : "cursor-pointer"
                      } ${marcado ? "border-primary/50" : ""}`}
                    >
                      <input
                        type="checkbox"
                        className="mt-1 size-4"
                        checked={marcado}
                        disabled={vedado}
                        onChange={(event) =>
                          setForm((atual) => ({
                            ...atual,
                            efeitosSelecionados: event.target.checked
                              ? [...atual.efeitosSelecionados, kind]
                              : atual.efeitosSelecionados.filter((item) => item !== kind),
                          }))
                        }
                      />
                      <span>
                        <span className="block font-semibold">{ROTULOS_TIPO_ADITIVO[kind]}</span>
                        <span className="block text-sm text-muted-foreground">
                          {vedado ? "Vedado em Ata de Registro de Preços." : DESCRICAO_EFEITO[kind]}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            </section>
          )}

          {passo === 3 && contrato && (
            <section className="space-y-4" aria-label="Informe só a mudança">
              {form.efeitosSelecionados.includes("prorrogacao") && (
                <div className="space-y-2 rounded-2xl border bg-card px-5 py-4">
                  <Label htmlFor="nova-data">
                    Nova data final (vigência atual até {formatarData(contrato.end_date)})
                  </Label>
                  <Input
                    id="nova-data"
                    type="date"
                    min={contrato.end_date}
                    value={form.novaData}
                    onChange={(event) =>
                      setForm((atual) => ({ ...atual, novaData: event.target.value }))
                    }
                  />
                </div>
              )}
              {(["acrescimo", "supressao", "reajuste"] as const)
                .filter((kind) => form.efeitosSelecionados.includes(kind))
                .map((kind) => {
                  const modo: GuidedValueMode = form.modos[kind] ?? "valor";
                  const efeito = efeitos.find((item) => item.kind === kind);
                  return (
                    <div key={kind} className="space-y-2 rounded-2xl border bg-card px-5 py-4">
                      <Label htmlFor={`valor-${kind}`}>{ROTULOS_TIPO_ADITIVO[kind]}</Label>
                      <div className="flex flex-wrap gap-2">
                        <Input
                          id={`valor-${kind}`}
                          inputMode="decimal"
                          className="min-w-40 flex-1"
                          value={form.valores[kind] ?? ""}
                          onChange={(event) =>
                            setForm((atual) => ({
                              ...atual,
                              valores: { ...atual.valores, [kind]: event.target.value },
                            }))
                          }
                          placeholder={modo === "valor" ? "Ex.: 10.000,00" : "Ex.: 5"}
                        />
                        <div
                          className="flex overflow-hidden rounded-md border"
                          role="group"
                          aria-label={`Modo do ${kind}`}
                        >
                          {(["valor", "percentual"] as const).map((opcao) => (
                            <button
                              key={opcao}
                              type="button"
                              aria-pressed={modo === opcao}
                              className={`px-3 py-2 text-sm ${
                                modo === opcao
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-card hover:bg-muted"
                              }`}
                              onClick={() =>
                                setForm((atual) => ({
                                  ...atual,
                                  modos: { ...atual.modos, [kind]: opcao },
                                }))
                              }
                            >
                              {opcao === "valor" ? "R$" : "%"}
                            </button>
                          ))}
                        </div>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {modo === "percentual"
                          ? `Percentual sobre o valor vigente de ${formatarMoeda(Number(contrato.total_value))}.`
                          : "Valor da mudança, sem sinal."}
                        {efeito?.value_change
                          ? ` Resultado: ${formatarMoeda(Math.abs(efeito.value_change))}.`
                          : ""}
                      </p>
                      {kind === "acrescimo" && limites?.baseValida && (
                        <p className="text-sm text-muted-foreground">
                          Limite legal de acréscimo: saldo disponível de{" "}
                          {formatarMoeda(limites.saldoAcrescimoDisponivel)} (
                          {limites.limiteAcrescimoPct}% do valor inicial atualizado, sem compensar
                          supressões).
                        </p>
                      )}
                    </div>
                  );
                })}
              {form.efeitosSelecionados.includes("acrescimo") && (
                <label className="flex items-start gap-3 rounded-2xl border bg-card px-5 py-4 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4"
                    checked={form.isReforma}
                    onChange={(event) =>
                      setForm((atual) => ({ ...atual, isReforma: event.target.checked }))
                    }
                  />
                  <span>
                    O objeto é <strong>reforma de edifício ou equipamento</strong> (teto excepcional
                    de 50% do art. 125).
                  </span>
                </label>
              )}
              {form.efeitosSelecionados.includes("supressao") && (
                <label className="flex items-start gap-3 rounded-2xl border bg-card px-5 py-4 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4"
                    checked={form.supressaoConsensual}
                    onChange={(event) =>
                      setForm((atual) => ({
                        ...atual,
                        supressaoConsensual: event.target.checked,
                      }))
                    }
                  />
                  <span>
                    Se a supressão acumulada passar de 25%, confirmo o{" "}
                    <strong>acordo consensual formal com a contratada</strong>.
                  </span>
                </label>
              )}
              <div className="grid gap-4 rounded-2xl border bg-card px-5 py-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="numero-termo">Número do termo</Label>
                  <Input
                    id="numero-termo"
                    maxLength={60}
                    value={form.numero}
                    onChange={(event) =>
                      setForm((atual) => ({ ...atual, numero: event.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="data-assinatura">
                    Data de assinatura planejada (necessária para formalizar)
                  </Label>
                  <Input
                    id="data-assinatura"
                    type="date"
                    value={form.dataAssinatura}
                    onChange={(event) =>
                      setForm((atual) => ({ ...atual, dataAssinatura: event.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="justificativa">
                    Justificativa e fundamento (necessários para formalizar)
                  </Label>
                  <Textarea
                    id="justificativa"
                    rows={3}
                    maxLength={2000}
                    value={form.justificativa}
                    onChange={(event) =>
                      setForm((atual) => ({ ...atual, justificativa: event.target.value }))
                    }
                    placeholder="Motivo da mudança, processo e fundamento."
                  />
                </div>
                <p className="text-sm text-muted-foreground sm:col-span-2">
                  Você pode salvar em elaboração sem justificativa e data de assinatura, mas elas
                  serão exigidas antes de formalizar.
                </p>
              </div>
            </section>
          )}

          {passo === 4 && contrato && previa && validacao && (
            <section className="space-y-4" aria-label="Confira">
              {salvoId ? (
                <Alert>
                  <CheckCircle2 className="h-4 w-4" aria-hidden />
                  <AlertTitle>Aditivo salvo em elaboração</AlertTitle>
                  <AlertDescription>
                    Nenhum efeito foi aplicado ao contrato. Gere a minuta agora ou formalize depois
                    na Central de aditivos, com a permissão própria.
                  </AlertDescription>
                </Alert>
              ) : null}
              <div className="overflow-hidden rounded-2xl border bg-card">
                <dl className="divide-y text-sm">
                  <div className="flex flex-wrap justify-between gap-2 px-5 py-3">
                    <dt className="text-muted-foreground">Contrato</dt>
                    <dd className="font-semibold">
                      {nomeInstrumento(contrato)} {contrato.number} — {nomeFornecedor(contrato)}
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 px-5 py-3">
                    <dt className="text-muted-foreground">Termo</dt>
                    <dd className="font-semibold">
                      {form.numero} ·{" "}
                      {efeitos.length > 1
                        ? "Aditivo composto"
                        : ROTULOS_TIPO_ADITIVO[efeitos[0]?.kind ?? ""]}
                    </dd>
                  </div>
                  <div className="px-5 py-3">
                    <dt className="text-muted-foreground">Mudança</dt>
                    <dd className="mt-1 font-medium">
                      {describeAmendmentEffects(efeitos).join(" · ")}
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 px-5 py-3">
                    <dt className="text-muted-foreground">Valor</dt>
                    <dd>
                      {formatarMoeda(previa.valorAntes)} →{" "}
                      <strong>{formatarMoeda(previa.valorDepois)}</strong>
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 px-5 py-3">
                    <dt className="text-muted-foreground">Vigência</dt>
                    <dd>
                      {formatarData(previa.vigenciaAntes)} →{" "}
                      <strong>{formatarData(previa.vigenciaDepois)}</strong>
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 px-5 py-3">
                    <dt className="text-muted-foreground">Saldo disponível</dt>
                    <dd>
                      {previa.saldoAntes === null || previa.saldoDepois === null
                        ? "Ainda não calculado — faltam empenhos registrados"
                        : `${formatarMoeda(previa.saldoAntes)} → ${formatarMoeda(previa.saldoDepois)}`}
                    </dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 px-5 py-3">
                    <dt className="text-muted-foreground">Responsável</dt>
                    <dd>{contrato.manager_name || contrato.inspector_name || "Não informado"}</dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 px-5 py-3">
                    <dt className="text-muted-foreground">Minuta</dt>
                    <dd>
                      {minutaExistente
                        ? "Já existe minuta vinculada a este aditivo"
                        : "Será gerada de modelo aprovado, vinculada a este aditivo"}
                    </dd>
                  </div>
                </dl>
              </div>
              {validacao.preChecagemLegalOk ? (
                <p className="rounded-2xl border bg-card px-5 py-4 text-sm">
                  Pré-checagem legal aprovada: limites, vigência e justificativa conferem. A
                  formalização repete a validação no banco.
                </p>
              ) : validacao.pendenciasFormalizacao.length > 0 ? (
                <div className="rounded-2xl border bg-card px-5 py-4 text-sm">
                  <p className="font-semibold">Para formalizar depois, ainda falta:</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
                    {[...new Set(validacao.pendenciasFormalizacao)].map((pendencia) => (
                      <li key={pendencia}>{pendencia}</li>
                    ))}
                  </ul>
                  <p className="mt-2 text-muted-foreground">
                    Salvar em elaboração já é possível; nada é aplicado ao contrato.
                  </p>
                </div>
              ) : null}
            </section>
          )}

          <nav className="flex flex-wrap items-center gap-3" aria-label="Passos do aditivo">
            {passo > 1 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setErroPasso(null);
                  setPasso((atual) => atual - 1);
                }}
                disabled={salvando}
              >
                <ArrowLeft className="size-4" aria-hidden />
                Voltar
              </Button>
            )}
            {passo < 4 ? (
              <Button type="button" onClick={avancar} className="min-h-11">
                Continuar
                <ArrowRight className="size-4" aria-hidden />
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  onClick={() => void salvar(false)}
                  disabled={salvando || !suportaRascunho || semPermissao || !isOnline}
                  className="min-h-11"
                >
                  {salvando ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <Save className="size-4" aria-hidden />
                  )}
                  Salvar em elaboração
                </Button>
                {minutaExistente ? (
                  <Button asChild variant="secondary" className="min-h-11">
                    <Link to="/documentos" search={{ documento: minutaExistente.id } as never}>
                      <FileText className="size-4" aria-hidden />
                      Abrir minuta vinculada
                    </Link>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void salvar(true)}
                    disabled={
                      salvando || !suportaRascunho || semPermissao || !podeGerarMinuta || !isOnline
                    }
                    className="min-h-11"
                  >
                    <FileText className="size-4" aria-hidden />
                    Salvar e gerar minuta
                  </Button>
                )}
                {salvoId && (
                  <Button asChild variant="ghost" className="min-h-11">
                    <Link to="/contratos" search={{ aba: "aditivos" } as never}>
                      Ver na Central de aditivos
                    </Link>
                  </Button>
                )}
              </>
            )}
          </nav>
          {passo === 4 && !podeGerarMinuta && !minutaExistente && (
            <p className="text-sm text-muted-foreground">
              Gerar minuta exige o módulo de documentos e a permissão própria de geração; salvar em
              elaboração continua disponível.
            </p>
          )}
        </>
      )}
    </div>
  );
}
