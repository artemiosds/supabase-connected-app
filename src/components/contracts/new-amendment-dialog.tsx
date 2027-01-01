import { Campo } from "@/components/contracts/form-field";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { ContractReadjustmentCalculator } from "@/components/contracts/contract-readjustment-calculator";
import { db, formalizeContractAmendment, saveAmendmentDraft } from "@/lib/db";
import { AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE, isMissingSchemaError } from "@/lib/schema-fallback";
import {
  AMENDMENT_EFFECT_KINDS,
  amendmentEffects,
  amendmentKindForEffects,
  isCancelledAmendment,
  validateAmendmentDraft,
  validateCompositeAmendment,
  type AmendmentEffect,
  type AmendmentEffectKind,
} from "@/lib/amendment-draft";
import { useFormDraft } from "@/hooks/use-form-draft";
import { saveDraft } from "@/lib/offline-draft-helper";
import { OfflineDraftBanner } from "@/components/common/offline-draft-banner";
import { dataHojeLocalISO, formatarData, formatarMoeda, numeroDecimal } from "@/lib/contratacao";
import {
  ROTULOS_TIPO_ADITIVO,
  calcularLimitesArt125,
  calcularLimiteVigenciaInstrumento,
  validarNovoAditivo,
} from "@/lib/contract-amendments";
import { sugerirProximoNumeroAditivo } from "@/lib/contract-extension-helper";
import { type FichaConformidadeFornecedor } from "@/lib/document-expiry-cockpit-helper";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  type Contrato,
  type ResumoContrato,
  type Aditivo,
} from "@/components/contracts/contract-route-types";

export function NovoAditivo(props: {
  contrato: ResumoContrato | null;
  aditivosContrato: Aditivo[];
  aditivoEditando: Aditivo | null;
  supportsDrafts: boolean;
  canCreateAmendment: boolean;
  canUpdateAmendment: boolean;
  fichaFornecedor?: FichaConformidadeFornecedor | null | undefined;
  onFechar: () => void;
  tenantId: string;
  userId: string;
  onSalvo: () => void;
}) {
  const editando = props.aditivoEditando;
  const efeitosIniciais = editando ? amendmentEffects(editando) : [];
  const [numero, setNumero] = useState(
    () =>
      editando?.number ??
      sugerirProximoNumeroAditivo(
        props.aditivosContrato.filter((item) => !isCancelledAmendment(item)),
      ),
  );
  const [tipo, setTipo] = useState(() =>
    editando ? (efeitosIniciais.length > 1 ? "composto" : editando.kind) : "prorrogacao",
  );
  const [efeitosSelecionados, setEfeitosSelecionados] = useState<
    Record<AmendmentEffectKind, boolean>
  >(() => ({
    prorrogacao: efeitosIniciais.some((efeito) => efeito.kind === "prorrogacao"),
    reajuste: efeitosIniciais.some((efeito) => efeito.kind === "reajuste"),
    acrescimo: efeitosIniciais.some((efeito) => efeito.kind === "acrescimo"),
    supressao: efeitosIniciais.some((efeito) => efeito.kind === "supressao"),
  }));
  const [novaData, setNovaData] = useState(
    () => efeitosIniciais.find((efeito) => efeito.kind === "prorrogacao")?.new_end_date ?? "",
  );
  const [dataAssinatura, setDataAssinatura] = useState(
    () => editando?.signed_at ?? dataHojeLocalISO(),
  );
  const valorInicial = (kind: AmendmentEffectKind) => {
    const efeito = efeitosIniciais.find((item) => item.kind === kind);
    return efeito?.value_change ? String(Math.abs(efeito.value_change)).replace(".", ",") : "";
  };
  const [valores, setValores] = useState<Record<"reajuste" | "acrescimo" | "supressao", string>>(
    () => ({
      reajuste: valorInicial("reajuste"),
      acrescimo: valorInicial("acrescimo"),
      supressao: valorInicial("supressao"),
    }),
  );
  const [observacoes, setObservacoes] = useState(() => editando?.notes ?? "");
  const [isReforma, setIsReforma] = useState(false);
  const [supressaoConsensual, setSupressaoConsensual] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const hoje = dataHojeLocalISO();
  const isArp = props.contrato?.instrument_type === "ata_registro_precos";
  const composto = tipo === "composto";

  // A parent refresh must not reset a term while the user is entering it.
  // The dialog is keyed by tenant, user, contract and draft, so each opening
  // has its own state. O rascunho local do navegador só guarda a digitação;
  // "Salvar em elaboração" grava o aditivo rascunho no banco (Fase 7).
  const operacaoRef = useRef(false);
  const registradoRef = useRef(false);
  const contratoId = props.contrato?.id ?? "";
  const rascunho = useMemo(
    () => ({
      numero,
      tipo,
      efeitosSelecionados,
      novaData,
      dataAssinatura,
      valores,
      observacoes,
      isReforma,
      supressaoConsensual,
    }),
    [
      numero,
      tipo,
      efeitosSelecionados,
      novaData,
      dataAssinatura,
      valores,
      observacoes,
      isReforma,
      supressaoConsensual,
    ],
  );
  const inicial = useRef(JSON.stringify(rascunho));
  const alterado = JSON.stringify(rascunho) !== inicial.current;
  const draftData = useMemo(
    () =>
      alterado
        ? rascunho
        : {
            numero: "",
            tipo: "",
            efeitosSelecionados: {
              prorrogacao: false,
              reajuste: false,
              acrescimo: false,
              supressao: false,
            },
            novaData: "",
            dataAssinatura: "",
            valores: { reajuste: "", acrescimo: "", supressao: "" },
            observacoes: "",
            isReforma: false,
            supressaoConsensual: false,
          },
    [alterado, rascunho],
  );
  const { isOnline, draftAvailable, lastSavedAt, restoreDraft, discardDraft, clearDraft } =
    useFormDraft({
      tenantId: props.tenantId,
      userId: props.userId,
      formId: editando ? `aditivo_elaboracao_${editando.id}` : "novo_aditivo",
      entityId: contratoId,
      currentData: draftData,
      debounceMs: 250,
      onRestore: (data) => {
        setNumero(data.numero);
        setTipo(data.tipo);
        setEfeitosSelecionados(data.efeitosSelecionados);
        setNovaData(data.novaData);
        setDataAssinatura(data.dataAssinatura);
        setValores(data.valores);
        setObservacoes(data.observacoes);
        setIsReforma(data.isReforma);
        setSupressaoConsensual(data.supressaoConsensual);
      },
    });

  const draftSnapshot = useRef({ alterado, rascunho });
  draftSnapshot.current = { alterado, rascunho };
  useEffect(() => {
    if (!props.userId || !contratoId) return;
    const persist = () => {
      const atual = draftSnapshot.current;
      if (atual.alterado && !registradoRef.current) {
        saveDraft(
          props.tenantId,
          props.userId,
          editando ? `aditivo_elaboracao_${editando.id}` : "novo_aditivo",
          atual.rascunho,
          contratoId,
        );
      }
    };
    window.addEventListener("pagehide", persist);
    return () => {
      window.removeEventListener("pagehide", persist);
      persist();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.tenantId, props.userId, contratoId]);

  function preservarRascunho() {
    if (!alterado) return true;
    if (
      saveDraft(
        props.tenantId,
        props.userId,
        editando ? `aditivo_elaboracao_${editando.id}` : "novo_aditivo",
        rascunho,
        contratoId,
      )
    )
      return true;
    return window.confirm("Não foi possível guardar o rascunho neste navegador. Deseja sair?");
  }

  function fechar() {
    if (!operacaoRef.current && preservarRascunho()) props.onFechar();
  }

  function montarEfeitos(): AmendmentEffect[] {
    const kinds: AmendmentEffectKind[] = composto
      ? AMENDMENT_EFFECT_KINDS.filter((kind) => efeitosSelecionados[kind])
      : (AMENDMENT_EFFECT_KINDS as readonly string[]).includes(tipo)
        ? [tipo as AmendmentEffectKind]
        : [];
    return kinds.map((kind) => {
      if (kind === "prorrogacao") {
        return { kind, value_change: null, new_end_date: novaData || null };
      }
      const texto = valores[kind].trim();
      const magnitude = texto ? numeroDecimal(texto) : Number.NaN;
      return {
        kind,
        value_change: Number.isFinite(magnitude)
          ? kind === "supressao"
            ? -Math.abs(magnitude)
            : Math.abs(magnitude)
          : null,
        new_end_date: null,
      };
    });
  }

  const efeitos = montarEfeitos();
  const valorNumerico =
    tipo === "reajuste" || tipo === "acrescimo" || tipo === "supressao"
      ? valores[tipo].trim()
        ? numeroDecimal(valores[tipo])
        : Number.NaN
      : Number.NaN;
  const limites = props.contrato
    ? calcularLimitesArt125({
        valorVigenteAtual: Number(props.contrato.total_value),
        aditivos: props.aditivosContrato,
        isReformaEdificioOuEquipamento: isReforma,
      })
    : null;
  const limiteVigencia = props.contrato
    ? calcularLimiteVigenciaInstrumento(props.contrato.start_date, props.contrato.instrument_type)
    : null;

  const valorSupressao = valores.supressao.trim() ? numeroDecimal(valores.supressao) : Number.NaN;
  const temSupressao = composto ? efeitosSelecionados.supressao : tipo === "supressao";
  const temAcrescimo = composto ? efeitosSelecionados.acrescimo : tipo === "acrescimo";
  const temReajuste = composto ? efeitosSelecionados.reajuste : tipo === "reajuste";
  const supressaoUltrapassa25 =
    temSupressao &&
    !!limites?.baseValida &&
    Number.isFinite(valorSupressao) &&
    valorSupressao > 0 &&
    limites.totalSupressoesAbs + valorSupressao > limites.valorMaximoSupressaoUnilateral + 0.01;

  const precisaValor = tipo === "acrescimo" || tipo === "supressao" || tipo === "reajuste";
  const previaValor = efeitos.reduce((soma, efeito) => soma + (efeito.value_change ?? 0), 0);
  const podeSalvarRascunho =
    props.supportsDrafts && (editando ? props.canUpdateAmendment : props.canCreateAmendment);
  const podeFormalizar = editando
    ? props.canUpdateAmendment
    : composto
      ? props.canCreateAmendment && props.canUpdateAmendment
      : props.canCreateAmendment;

  function numeroDuplicado(): boolean {
    return props.aditivosContrato.some(
      (item) =>
        item.id !== editando?.id &&
        !isCancelledAmendment(item) &&
        item.number.trim().toLocaleLowerCase("pt-BR") === numero.trim().toLocaleLowerCase("pt-BR"),
    );
  }

  async function gravarRascunho(): Promise<string | null> {
    if (!props.contrato) return null;
    const { data, error } = await saveAmendmentDraft({
      payload: {
        tenant_id: props.tenantId,
        contract_id: props.contrato.id,
        number: numero.trim(),
        kind: amendmentKindForEffects(efeitos, tipo),
        effects: efeitos,
        signed_at: dataAssinatura || null,
        notes: observacoes.trim() || null,
      },
      userId: props.userId,
      ...(editando ? { amendmentId: editando.id } : {}),
    });
    if (error) {
      toast.error(
        isMissingSchemaError(error, ["status", "effects"])
          ? AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE
          : error.message,
      );
      return null;
    }
    return data?.id ?? editando?.id ?? null;
  }

  async function salvarEmElaboracao() {
    if (!props.contrato || salvando || operacaoRef.current || !isOnline) return;
    const erro = validateAmendmentDraft({
      numero,
      effects: efeitos,
      signedAt: dataAssinatura || null,
    });
    if (erro) {
      toast.error(erro);
      return;
    }
    if (numeroDuplicado()) {
      toast.error("Já existe um termo aditivo com este número neste instrumento.");
      return;
    }
    operacaoRef.current = true;
    setSalvando(true);
    try {
      const id = await gravarRascunho();
      if (!id) return;
      registradoRef.current = true;
      clearDraft();
      toast.success(
        "Aditivo salvo em elaboração. Nenhum efeito foi aplicado ao contrato; formalize quando estiver pronto.",
      );
      props.onFechar();
      props.onSalvo();
    } finally {
      operacaoRef.current = false;
      setSalvando(false);
    }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!props.contrato || salvando || operacaoRef.current || !isOnline) return;
    if (!props.userId) {
      toast.error("Não foi possível identificar o usuário da sessão.");
      return;
    }

    // Composto ou rascunho existente: formaliza pela RPC (amendments:update),
    // que valida os efeitos e aplica tudo numa transação.
    if (composto || editando) {
      if (!props.supportsDrafts) {
        toast.error(AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE);
        return;
      }
      if (efeitos.length > 0) {
        const validacao = validateCompositeAmendment({
          contrato: {
            status: props.contrato.status,
            instrument_type: props.contrato.instrument_type,
            start_date: props.contrato.start_date,
            end_date: props.contrato.end_date,
            total_value: Number(props.contrato.total_value),
          },
          aditivosExistentes: props.aditivosContrato.filter((item) => item.id !== editando?.id),
          numero,
          effects: efeitos,
          dataAssinatura,
          observacoes,
          isReformaEdificioOuEquipamento: isReforma,
          supressaoConsensualConfirmada: supressaoConsensual,
          hoje,
        });
        if (!validacao.valido) {
          toast.error(validacao.erro ?? "Revise os efeitos do aditivo antes de formalizar.");
          return;
        }
      } else if (
        !dataAssinatura ||
        dataAssinatura > hoje ||
        observacoes.trim().length < 10 ||
        numeroDuplicado()
      ) {
        toast.error(
          "Informe número único, data de assinatura não futura e justificativa com pelo menos 10 caracteres.",
        );
        return;
      }
      operacaoRef.current = true;
      setSalvando(true);
      try {
        const id = await gravarRascunho();
        if (!id) return;
        const { error } = await formalizeContractAmendment({
          p_tenant_id: props.tenantId,
          p_amendment_id: id,
          p_signed_at: dataAssinatura,
          p_is_reforma: isReforma,
          p_supressao_consensual: supressaoConsensual,
        });
        registradoRef.current = true;
        clearDraft();
        if (error) {
          toast.error(`${error.message} O aditivo ficou salvo em elaboração para correção.`);
        } else {
          toast.success("Aditivo formalizado e efeitos aplicados ao contrato.");
        }
        props.onFechar();
        props.onSalvo();
      } finally {
        operacaoRef.current = false;
        setSalvando(false);
      }
      return;
    }

    // Registro formalizado direto (fluxo atual, inclusive sem a migration
    // da Fase 7): efeito único aplicado na inserção.
    const validacao = validarNovoAditivo({
      contrato: {
        status: props.contrato.status,
        instrument_type: props.contrato.instrument_type,
        start_date: props.contrato.start_date,
        end_date: props.contrato.end_date,
        total_value: Number(props.contrato.total_value),
      },
      aditivosExistentes: props.aditivosContrato,
      novoAditivo: {
        numero,
        tipo,
        novaData,
        dataAssinatura,
        ...(Number.isFinite(valorNumerico) ? { valorNumerico } : {}),
        observacoes,
        isReformaEdificioOuEquipamento: isReforma,
        supressaoConsensualConfirmada: supressaoConsensual,
      },
      hoje,
    });

    if (!validacao.valido) {
      toast.error(validacao.erro ?? "Revise os dados do aditivo antes de registrar.");
      return;
    }

    operacaoRef.current = true;
    setSalvando(true);
    try {
      const { error } = await db.from("contract_amendments").insert({
        tenant_id: props.tenantId,
        contract_id: props.contrato.id,
        number: numero.trim(),
        kind: tipo,
        new_end_date: tipo === "prorrogacao" ? novaData || null : null,
        value_change: validacao.valorChange,
        signed_at: dataAssinatura,
        notes: observacoes.trim(),
        created_by: props.userId,
        updated_by: props.userId,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      registradoRef.current = true;
      clearDraft();
      toast.success("Termo registrado e instrumento atualizado no ledger.");
      props.onFechar();
      props.onSalvo();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao registrar o termo aditivo.");
    } finally {
      operacaoRef.current = false;
      setSalvando(false);
    }
  }

  const tiposDisponiveis = Object.entries(ROTULOS_TIPO_ADITIVO).filter(
    ([value]) =>
      !(isArp && value === "acrescimo") && (props.supportsDrafts || value !== "composto"),
  );

  const campoValorEfeito = (kind: "reajuste" | "acrescimo" | "supressao", rotulo: string) => (
    <Campo label={rotulo}>
      <Input
        inputMode="decimal"
        value={valores[kind]}
        onChange={(e) => setValores((atual) => ({ ...atual, [kind]: e.target.value }))}
        aria-label={rotulo}
      />
    </Campo>
  );

  return (
    <Dialog open={!!props.contrato} onOpenChange={(open) => !open && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {editando ? "Aditivo em elaboração" : "Termo aditivo / Apostilamento"} —{" "}
            {isArp ? "Ata" : "Contrato"} {props.contrato?.number}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={salvar} className="grid gap-4">
          <OfflineDraftBanner
            isOnline={isOnline}
            draftDate={draftAvailable?.savedAt ?? null}
            lastSavedAt={lastSavedAt}
            onRestore={restoreDraft}
            onDiscard={discardDraft}
          />
          {!props.supportsDrafts && (
            <Alert>
              <AlertTitle>Em elaboração indisponível</AlertTitle>
              <AlertDescription className="text-xs">
                {AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE}
              </AlertDescription>
            </Alert>
          )}
          {props.fichaFornecedor && !props.fichaFornecedor.aptoParaEmpenhoPagamento && (
            <Alert className="border-amber-500/40 bg-amber-500/10">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              <AlertTitle>Regularidade fiscal pendente (Art. 92, XVI da Lei 14.133)</AlertTitle>
              <AlertDescription className="text-xs">
                Antes de formalizar o termo aditivo/prorrogação, regularize:{" "}
                <strong>{props.fichaFornecedor.resumoPendencias.slice(0, 3).join(" · ")}</strong>.{" "}
                <Link
                  to="/documentos"
                  search={{ fornecedor: props.contrato?.supplier_id ?? undefined }}
                  className="font-semibold text-primary underline"
                  onClick={(event) => {
                    if (operacaoRef.current || !preservarRascunho()) event.preventDefault();
                  }}
                >
                  Verificar documentos do fornecedor
                </Link>
              </AlertDescription>
            </Alert>
          )}
          {props.contrato && (
            <div className="space-y-1.5 rounded-md border bg-muted/30 p-3 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  Valor vigente:{" "}
                  <strong>{formatarMoeda(Number(props.contrato.total_value))}</strong>
                </span>
                <span>
                  Vigência atual: <strong>{formatarData(props.contrato.end_date)}</strong>
                </span>
              </div>
              {limites?.baseValida && !isArp && (
                <div className="space-y-0.5 border-t pt-1.5 text-xs text-muted-foreground">
                  <p>
                    Base inicial atualizada (art. 125):{" "}
                    <strong className="text-foreground">
                      {formatarMoeda(limites.valorInicialAtualizado)}
                    </strong>
                    {limites.totalReajustesApostilamentos !== 0 &&
                      ` (original ${formatarMoeda(limites.valorOriginalContrato)} + reajustes ${formatarMoeda(limites.totalReajustesApostilamentos)})`}
                  </p>
                  <p>
                    Acréscimos acumulados:{" "}
                    <strong>
                      {limites.percentualAcrescimos.toLocaleString("pt-BR", {
                        maximumFractionDigits: 2,
                      })}
                      %
                    </strong>{" "}
                    (saldo até {limites.limiteAcrescimoPct}%:{" "}
                    {formatarMoeda(limites.saldoAcrescimoDisponivel)}) · Supressões:{" "}
                    <strong>
                      {limites.percentualSupressoes.toLocaleString("pt-BR", {
                        maximumFractionDigits: 2,
                      })}
                      %
                    </strong>
                  </p>
                  <p>Acréscimos e supressões são apurados separadamente, sem compensação (TCU).</p>
                </div>
              )}
              {isArp && (
                <p className="border-t pt-1.5 text-xs text-muted-foreground">
                  Ata de Registro de Preços: limite máximo de vigência de{" "}
                  <strong>
                    {limiteVigencia?.limiteData
                      ? formatarData(limiteVigencia.limiteData)
                      : "24 meses"}
                  </strong>{" "}
                  (art. 84) e vedação de acréscimo de quantitativos (Decreto nº 11.462/2023, art.
                  23).
                </p>
              )}
              {efeitos.length > 0 && previaValor !== 0 && (
                <p className="border-t pt-1.5">
                  Valor após a formalização (prévia):{" "}
                  <strong>{formatarMoeda(Number(props.contrato.total_value) + previaValor)}</strong>
                </p>
              )}
            </div>
          )}
          <Campo label="Número do termo *">
            <Input
              required
              maxLength={60}
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
              placeholder="1º Termo Aditivo"
            />
          </Campo>
          <Campo label="Espécie / Tipo *">
            <Select
              value={tipo}
              onValueChange={(nextTipo) => {
                setTipo(nextTipo);
                setIsReforma(false);
                setSupressaoConsensual(false);
              }}
            >
              <SelectTrigger aria-label="Tipo do termo aditivo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tiposDisponiveis.map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          {composto && (
            <fieldset className="grid gap-3 rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">Efeitos do mesmo documento</legend>
              <p className="text-xs text-muted-foreground">
                Combine prorrogação, reajuste, acréscimo e supressão. Em elaboração, o efeito pode
                ficar parcial; os efeitos só são aplicados na formalização.
              </p>
              {AMENDMENT_EFFECT_KINDS.filter((kind) => !(isArp && kind === "acrescimo")).map(
                (kind) => (
                  <div key={kind} className="grid gap-2">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={efeitosSelecionados[kind]}
                        onChange={(event) =>
                          setEfeitosSelecionados((atual) => ({
                            ...atual,
                            [kind]: event.target.checked,
                          }))
                        }
                      />
                      {ROTULOS_TIPO_ADITIVO[kind]}
                    </label>
                    {efeitosSelecionados[kind] &&
                      (kind === "prorrogacao" ? (
                        <Campo
                          label={`Nova data final${limiteVigencia?.limiteData ? ` (teto legal: ${formatarData(limiteVigencia.limiteData)})` : ""}`}
                        >
                          <Input
                            type="date"
                            min={props.contrato?.end_date}
                            max={limiteVigencia?.limiteData ?? undefined}
                            value={novaData}
                            onChange={(e) => setNovaData(e.target.value)}
                            aria-label="Nova data final da prorrogação"
                          />
                        </Campo>
                      ) : (
                        campoValorEfeito(kind, `Valor — ${ROTULOS_TIPO_ADITIVO[kind]} (R$)`)
                      ))}
                  </div>
                ),
              )}
            </fieldset>
          )}
          {tipo === "prorrogacao" && (
            <Campo
              label={`Nova data final${limiteVigencia?.limiteData ? ` (teto legal: ${formatarData(limiteVigencia.limiteData)})` : ""}`}
            >
              <Input
                type="date"
                min={props.contrato?.end_date}
                max={limiteVigencia?.limiteData ?? undefined}
                value={novaData}
                onChange={(e) => setNovaData(e.target.value)}
              />
            </Campo>
          )}
          {temReajuste && props.contrato && (
            <ContractReadjustmentCalculator
              valorBase={Number(props.contrato.total_value)}
              onApply={(valorReajuste, memorialCalculo) => {
                setValores((atual) => ({
                  ...atual,
                  reajuste: valorReajuste.toFixed(2).replace(".", ","),
                }));
                setObservacoes((atual) =>
                  atual.trim() ? `${atual.trim()}\n\n${memorialCalculo}` : memorialCalculo,
                );
              }}
            />
          )}
          {precisaValor &&
            campoValorEfeito(
              tipo as "reajuste" | "acrescimo" | "supressao",
              tipo === "reajuste"
                ? "Valor do reajuste / repactuação (R$)"
                : "Valor da alteração (R$)",
            )}
          {temAcrescimo && (
            <label className="flex items-start gap-2 rounded-md border p-2.5 text-xs">
              <input
                type="checkbox"
                checked={isReforma}
                onChange={(event) => setIsReforma(event.target.checked)}
                className="mt-0.5"
              />
              <span>
                O objeto refere-se especificamente a{" "}
                <strong>reforma de edifício ou equipamento</strong> (aplica o teto excepcional de
                50% do art. 125 da Lei nº 14.133/2021).
              </span>
            </label>
          )}
          {supressaoUltrapassa25 && (
            <label className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
              <input
                type="checkbox"
                checked={supressaoConsensual}
                onChange={(event) => setSupressaoConsensual(event.target.checked)}
                className="mt-0.5"
              />
              <span>
                A supressão acumulada supera 25%. Confirmo que há{" "}
                <strong>acordo consensual formal com a contratada</strong> (art. 124, II, da Lei nº
                14.133/2021).
              </span>
            </label>
          )}
          <Campo
            label={
              props.supportsDrafts
                ? "Data da assinatura (planejada enquanto em elaboração)"
                : "Data da assinatura *"
            }
          >
            <Input
              type="date"
              value={dataAssinatura}
              onChange={(event) => setDataAssinatura(event.target.value)}
            />
          </Campo>
          <Campo label="Justificativa técnica, fundamento legal e processo (mín. 10 caracteres ao formalizar)">
            <Textarea
              rows={3}
              maxLength={2000}
              value={observacoes}
              onChange={(event) => setObservacoes(event.target.value)}
              placeholder="Informe a justificativa motivada (art. 124), referência do processo e cláusula ou índice aplicado."
            />
          </Campo>
          <DialogFooter className="flex-wrap">
            <Button type="button" variant="outline" onClick={fechar} disabled={salvando}>
              Fechar
            </Button>
            {podeSalvarRascunho && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => void salvarEmElaboracao()}
                disabled={salvando || !isOnline}
              >
                {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
                Salvar em elaboração
              </Button>
            )}
            <Button type="submit" disabled={salvando || !isOnline || !podeFormalizar}>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
              {editando || composto ? "Formalizar" : "Registrar formalizado"}
            </Button>
          </DialogFooter>
          {!podeFormalizar && (
            <p className="text-xs text-muted-foreground">
              Seu perfil não tem a permissão para{" "}
              {editando || composto
                ? "formalizar (amendments:update)"
                : "registrar (amendments:create)"}{" "}
              aditivos nesta Secretaria.
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
