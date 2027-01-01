import { Campo } from "@/components/contracts/form-field";
import { SupplierSelect, type SupplierOption } from "@/components/supplier-select";
import { AssigneeSelect, useAssignees } from "@/components/assignee-select";
import { useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { syncContractQuotes } from "@/lib/contract-quote-sync";
import { mensagemConflitoEdicao } from "@/lib/optimistic-lock";
import { camposContratoSubstituidos, sugerirDadosContrato } from "@/lib/contract-process-prefill";
import { useFormDraft } from "@/hooks/use-form-draft";
import { OfflineDraftBanner } from "@/components/common/offline-draft-banner";
import { MODALIDADES, numeroDecimal, paraCaixaAlta } from "@/lib/contratacao";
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
  type ContratoForm,
  type ProcessoOpcao,
  CONTRATO_FORM_VAZIO,
} from "@/components/contracts/contract-route-types";

export function NovoContrato(props: {
  aberto: boolean;
  contrato: Contrato | null;
  hasAditivos: boolean;
  onFechar: () => void;
  tenantId: string;
  userId: string;
  fornecedores: SupplierOption[];
  initialSupplierId: string;
  initialProcessId?: string;
  processos: ProcessoOpcao[];
  onSalvo: () => void;
}) {
  const members = useAssignees(props.aberto ? props.tenantId : undefined);
  const [f, setF] = useState<ContratoForm>(CONTRATO_FORM_VAZIO);
  const [salvando, setSalvando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const operacaoRef = useRef(false);
  const contextoRef = useRef({ tenantId: props.tenantId, userId: props.userId });
  contextoRef.current = { tenantId: props.tenantId, userId: props.userId };
  const vinculosAlterados =
    !!props.contrato &&
    (f.process_id !== (props.contrato.process_id ?? "") ||
      f.supplier_id !== (props.contrato.supplier_id ?? ""));
  const formId = props.contrato
    ? `editar_contrato_${props.contrato.id}`
    : props.initialSupplierId
      ? `novo_contrato_fornecedor_${props.initialSupplierId}`
      : "novo_contrato";
  const { isOnline, draftAvailable, lastSavedAt, restoreDraft, discardDraft, clearDraft } =
    useFormDraft({
      tenantId: props.aberto ? props.tenantId : "",
      userId: props.aberto ? props.userId : "",
      formId,
      currentData: f,
      onRestore: (recuperado) => {
        objetoAutomatico.current = "";
        setF(recuperado);
        toast.info("Rascunho de contrato recuperado com sucesso.");
      },
    });
  const objetoAutomatico = useRef("");
  const set = (k: keyof ContratoForm) => (v: string) => setF((current) => ({ ...current, [k]: v }));
  function vincularProcesso(value: string) {
    const process_id = value === "sem_processo" ? "" : value;
    const origem = props.processos.find((item) => item.id === process_id);
    const sugestao = sugerirDadosContrato(origem, MODALIDADES);
    const preencher =
      !props.contrato && (!f.object.trim() || f.object === objetoAutomatico.current);
    objetoAutomatico.current = preencher ? (sugestao?.object ?? "") : "";
    const object = preencher ? objetoAutomatico.current : f.object;
    setF((current) => ({
      ...current,
      process_id,
      object,
      ...(!props.contrato && sugestao?.supplier_id && !current.supplier_id
        ? { supplier_id: sugestao.supplier_id }
        : {}),
      ...(!props.contrato && sugestao?.total_value && !current.total_value
        ? { total_value: sugestao.total_value }
        : {}),
      ...(!props.contrato && sugestao?.modality ? { modality: sugestao.modality } : {}),
    }));
  }

  function vincularPessoa(papel: "manager" | "inspector", uid: string) {
    const chave = `${papel}_user_id` as const;
    const nome = `${papel}_name` as const;
    const perfil = (id: string) => members?.find((m) => m.user_id === id)?.profiles?.full_name;
    setF((atual) => {
      const anterior = perfil(atual[chave]);
      const preencher = !atual[nome].trim() || (!!anterior && atual[nome] === anterior);
      return {
        ...atual,
        [chave]: uid,
        [nome]: preencher ? (perfil(uid)?.slice(0, 180) ?? "") : atual[nome],
      };
    });
  }

  const processoVinculado = props.processos.find((item) => item.id === f.process_id);
  const sugestaoProcesso = sugerirDadosContrato(processoVinculado, MODALIDADES);

  useEffect(() => {
    if (!props.aberto) return;
    objetoAutomatico.current = "";
    const contrato = props.contrato;
    setF(
      contrato
        ? {
            number: contrato.number,
            object: contrato.object,
            supplier_id: contrato.supplier_id ?? "",
            process_id: contrato.process_id ?? "",
            modality: contrato.modality,
            instrument_type: contrato.instrument_type,
            total_value: String(Number(contrato.total_value)),
            start_date: contrato.start_date,
            end_date: contrato.end_date,
            manager_name: contrato.manager_name ?? "",
            manager_user_id: contrato.manager_user_id ?? "",
            inspector_name: contrato.inspector_name ?? "",
            inspector_user_id: contrato.inspector_user_id ?? "",
            ordinance: contrato.ordinance ?? "",
            status: contrato.status,
            notes: contrato.notes ?? "",
          }
        : (() => {
            const origem = props.processos.find((item) => item.id === props.initialProcessId);
            const sugestao = sugerirDadosContrato(origem, MODALIDADES);
            return {
              ...CONTRATO_FORM_VAZIO,
              supplier_id: props.initialSupplierId || sugestao?.supplier_id || "",
              process_id: origem?.id ?? "",
              object: sugestao?.object ?? "",
              modality: sugestao?.modality ?? CONTRATO_FORM_VAZIO.modality,
              total_value: sugestao?.total_value ?? "",
            };
          })(),
    );
    // props.processos fora das dependências: pré-preenchimento só na abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.aberto, props.contrato, props.initialSupplierId, props.initialProcessId]);

  function contextoValido() {
    return (
      !!props.userId &&
      contextoRef.current.tenantId === props.tenantId &&
      contextoRef.current.userId === props.userId
    );
  }

  async function sincronizarContrato(
    contractId: string,
    processId: string,
    supplierId: string,
    aposSalvar: boolean,
  ) {
    const prefixo = aposSalvar
      ? "Contrato salvo, mas cotações pendentes: "
      : "Não foi possível concluir a sincronização: ";
    if (!contextoValido()) {
      toast.warning(prefixo + "A Secretaria ou a sessão mudou. Reabra o contrato.");
      return;
    }

    const result = await syncContractQuotes({
      supabase: db,
      tenantId: props.tenantId,
      contractId,
      processId,
      supplierId,
      userId: props.userId,
    });
    if (!result.success) {
      const parcial = result.linkedCount > 0 ? ` (${result.linkedCount} já vinculada(s))` : "";
      toast.warning(prefixo + (result.errorMessage ?? "Falha na consulta.") + parcial);
    } else if (!aposSalvar || result.linkedCount > 0) {
      toast.success(
        result.linkedCount > 0
          ? `${result.linkedCount} cotação(ões) de referência vinculada(s).`
          : "Nenhuma nova cotação elegível para vincular.",
      );
    }
  }

  async function sincronizarManualmente() {
    const contrato = props.contrato;
    if (
      operacaoRef.current ||
      !contrato?.process_id ||
      !contrato.supplier_id ||
      vinculosAlterados ||
      !isOnline
    ) {
      return;
    }

    operacaoRef.current = true;
    setSincronizando(true);
    try {
      await sincronizarContrato(contrato.id, contrato.process_id, contrato.supplier_id, false);
    } finally {
      operacaoRef.current = false;
      setSincronizando(false);
    }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (salvando || sincronizando || operacaoRef.current) return;
    if (!props.userId) {
      toast.error("Não foi possível identificar o usuário da sessão.");
      return;
    }
    if (f.end_date < f.start_date) {
      toast.error("A data final deve ser igual ou posterior à data inicial.");
      return;
    }
    const totalValue = f.total_value.trim() ? numeroDecimal(f.total_value) : 0;
    if (!Number.isFinite(totalValue) || totalValue < 0) {
      toast.error("Informe um valor global válido e não negativo.");
      return;
    }
    if (
      props.contrato &&
      props.hasAditivos &&
      (totalValue !== Number(props.contrato.total_value) || f.end_date !== props.contrato.end_date)
    ) {
      toast.error(
        "Com aditivos registrados, alterações de valor e vigência devem ser feitas por novo aditivo.",
      );
      return;
    }

    operacaoRef.current = true;
    setSalvando(true);
    try {
      const dadosContrato = {
        number: f.number.trim(),
        object: f.object.trim(),
        supplier_id: f.supplier_id || null,
        process_id: f.process_id || null,
        modality: f.modality,
        instrument_type: f.instrument_type,
        total_value: totalValue,
        start_date: f.start_date,
        end_date: f.end_date,
        // Usuário vinculado é a fonte principal; texto livre só sem vínculo.
        manager_name:
          (f.manager_user_id
            ? members?.find((m) => m.user_id === f.manager_user_id)?.profiles?.full_name?.trim()
            : undefined) ||
          f.manager_name.trim() ||
          null,
        ...((f.manager_user_id || props.contrato?.manager_user_id) && {
          manager_user_id: f.manager_user_id || null,
        }),
        inspector_name:
          (f.inspector_user_id
            ? members?.find((m) => m.user_id === f.inspector_user_id)?.profiles?.full_name?.trim()
            : undefined) ||
          f.inspector_name.trim() ||
          null,
        ...((f.inspector_user_id || props.contrato?.inspector_user_id) && {
          inspector_user_id: f.inspector_user_id || null,
        }),
        ordinance: f.ordinance.trim() || null,
        status: f.status,
        notes: f.notes.trim() || null,
        updated_by: props.userId,
      };

      if (props.contrato) {
        // Trava otimista (A4): só grava se o contrato não mudou desde a
        // abertura do formulário. Conflito mantém o formulário e o
        // digitado; nada é sobrescrito em silêncio.
        let consulta = db
          .from("contracts")
          .update(dadosContrato)
          .eq("tenant_id", props.tenantId)
          .eq("id", props.contrato.id);
        if (props.contrato.updated_at)
          consulta = consulta.eq("updated_at", props.contrato.updated_at);
        const { data: updated, error } = await consulta.select("id").maybeSingle();
        if (error) {
          toast.error(error.message);
          return;
        }
        if (!updated) {
          toast.error(
            props.contrato.updated_at
              ? mensagemConflitoEdicao("contrato")
              : "Contrato não encontrado ou sem permissão para atualização.",
          );
          return;
        }
        toast.success("Contrato atualizado. As alterações foram registradas no histórico.");
        if (!f.manager_user_id || !f.inspector_user_id) {
          toast.warning(
            "Contrato salvo com pendência: vincule gestor e fiscal para receberem os alertas de vencimento.",
          );
        }
        if (dadosContrato.process_id && dadosContrato.supplier_id) {
          await sincronizarContrato(
            updated.id,
            dadosContrato.process_id,
            dadosContrato.supplier_id,
            true,
          );
        }
        clearDraft();
        props.onFechar();
        props.onSalvo();
        return;
      }

      const { data: createdContract, error } = await db
        .from("contracts")
        .insert({
          tenant_id: props.tenantId,
          ...dadosContrato,
          created_by: props.userId,
        })
        .select("id")
        .single();
      if (error) {
        toast.error(error.message);
        return;
      }

      clearDraft();
      toast.success("Contrato cadastrado.");
      if (!f.manager_user_id || !f.inspector_user_id) {
        toast.warning(
          "Contrato salvo com pendência: vincule gestor e fiscal para receberem os alertas de vencimento.",
        );
      }
      if (createdContract?.id && dadosContrato.process_id && dadosContrato.supplier_id) {
        await sincronizarContrato(
          createdContract.id,
          dadosContrato.process_id,
          dadosContrato.supplier_id,
          true,
        );
      }
      props.onFechar();
      props.onSalvo();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar o contrato.");
    } finally {
      operacaoRef.current = false;
      setSalvando(false);
    }
  }

  return (
    <Dialog
      open={props.aberto}
      onOpenChange={(open) => !open && !operacaoRef.current && props.onFechar()}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{props.contrato ? "Editar contrato" : "Novo contrato"}</DialogTitle>
        </DialogHeader>

        <OfflineDraftBanner
          isOnline={isOnline}
          draftDate={draftAvailable?.savedAt ?? null}
          lastSavedAt={lastSavedAt}
          onRestore={restoreDraft}
          onDiscard={discardDraft}
        />

        <form onSubmit={salvar} className="grid gap-4 sm:grid-cols-2">
          <Campo label="Número/ano *">
            <Input
              aria-label="Número/ano *"
              required
              maxLength={60}
              className="uppercase"
              value={f.number}
              onChange={(e) => set("number")(paraCaixaAlta(e.target.value))}
              placeholder="042/2026"
            />
          </Campo>
          <Campo label="Tipo de instrumento">
            <Select
              value={f.instrument_type}
              disabled={!!props.contrato && props.hasAditivos}
              onValueChange={set("instrument_type")}
            >
              <SelectTrigger aria-label="Tipo de instrumento">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="contrato">Contrato</SelectItem>
                <SelectItem value="ata_registro_precos">Ata de Registro de Preços (ARP)</SelectItem>
              </SelectContent>
            </Select>
          </Campo>
          <Campo label="Modalidade">
            <Select value={f.modality} onValueChange={set("modality")}>
              <SelectTrigger aria-label="Modalidade">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(MODALIDADES).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {v}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          <div className="sm:col-span-2">
            <Campo label="Objeto *">
              <Textarea
                aria-label="Objeto *"
                required
                minLength={3}
                maxLength={500}
                className="uppercase"
                value={f.object}
                onChange={(e) => {
                  objetoAutomatico.current = "";
                  set("object")(paraCaixaAlta(e.target.value));
                }}
              />
            </Campo>
          </div>
          <Campo label="Processo de contratação">
            <Select value={f.process_id || "sem_processo"} onValueChange={vincularProcesso}>
              <SelectTrigger aria-label="Processo de contratação">
                <SelectValue placeholder="Vincular a um processo (opcional)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sem_processo">Sem processo vinculado</SelectItem>
                {props.processos.map((processo) => (
                  <SelectItem key={processo.id} value={processo.id}>
                    {processo.number} — {processo.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!props.contrato && sugestaoProcesso && (
              <div className="mt-2 space-y-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={salvando || sincronizando}
                  onClick={() => {
                    const fields = camposContratoSubstituidos(f, sugestaoProcesso);
                    if (
                      fields.length &&
                      !window.confirm(`Substituir ${fields.join(" e ")} pelos dados do processo?`)
                    )
                      return;
                    setF((current) => ({ ...current, ...sugestaoProcesso }));
                    toast.info("Dados do processo aproveitados. Confira antes de salvar.");
                  }}
                >
                  Aproveitar dados do processo
                </Button>
                <p className="text-xs text-muted-foreground">
                  Sugere objeto e modalidade. Valor, fornecedor e vigência exigem conferência.
                </p>
              </div>
            )}
          </Campo>
          <Campo label="Fornecedor">
            <SupplierSelect
              suppliers={props.fornecedores}
              emptyOption={{ value: "sem_fornecedor", label: "Sem fornecedor vinculado" }}
              value={f.supplier_id || "sem_fornecedor"}
              onValueChange={(value) => set("supplier_id")(value === "sem_fornecedor" ? "" : value)}
            />
          </Campo>
          {props.contrato?.process_id && props.contrato.supplier_id && (
            <div className="space-y-2 rounded-md border p-3 sm:col-span-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  salvando || sincronizando || vinculosAlterados || !isOnline || !props.userId
                }
                onClick={() => void sincronizarManualmente()}
              >
                {sincronizando ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <RefreshCw className="h-4 w-4" aria-hidden />
                )}
                Sincronizar cotações do processo
              </Button>
              <p className="text-xs text-muted-foreground">
                {vinculosAlterados
                  ? "Salve os novos vínculos antes de sincronizar."
                  : "Recupere cotações selecionadas e ativas do fornecedor ainda sem contrato."}
              </p>
            </div>
          )}
          <Campo label="Valor global (R$)">
            <Input
              aria-label="Valor global (R$)"
              inputMode="decimal"
              value={f.total_value}
              disabled={!!props.contrato && props.hasAditivos}
              onChange={(e) => set("total_value")(e.target.value)}
            />
          </Campo>
          <Campo label="Início da vigência *">
            <Input
              aria-label="Início da vigência *"
              type="date"
              required
              value={f.start_date}
              onChange={(e) => set("start_date")(e.target.value)}
            />
          </Campo>
          <Campo label="Fim da vigência *">
            <Input
              aria-label="Fim da vigência *"
              type="date"
              required
              min={f.start_date || undefined}
              value={f.end_date}
              disabled={!!props.contrato && props.hasAditivos}
              onChange={(e) => set("end_date")(e.target.value)}
            />
          </Campo>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Gestor e fiscal são usuários vinculados e recebem os alertas de vencimento
            (180/120/90/60/30 dias). O mesmo usuário pode acumular os dois papéis. É possível salvar
            sem vincular, mas o contrato fica com pendência “sem responsável”.
          </p>
          <Campo label="Usuário vinculado — Gestor">
            <AssigneeSelect
              label="Gestor"
              members={members}
              value={f.manager_user_id}
              onChange={(uid) => vincularPessoa("manager", uid)}
            />
          </Campo>
          <Campo label="Gestor do contrato">
            <Input
              aria-label="Gestor do contrato"
              maxLength={180}
              value={f.manager_name}
              onChange={(e) => set("manager_name")(e.target.value)}
            />
          </Campo>
          <Campo label="Usuário vinculado — Fiscal">
            <AssigneeSelect
              label="Fiscal"
              members={members}
              value={f.inspector_user_id}
              onChange={(uid) => vincularPessoa("inspector", uid)}
            />
          </Campo>
          <Campo label="Fiscal do contrato">
            <Input
              aria-label="Fiscal do contrato"
              maxLength={180}
              value={f.inspector_name}
              onChange={(e) => set("inspector_name")(e.target.value)}
            />
          </Campo>
          <Campo label="Portaria de designação">
            <Input
              aria-label="Portaria de designação"
              maxLength={120}
              value={f.ordinance}
              onChange={(e) => set("ordinance")(e.target.value)}
            />
          </Campo>
          {props.contrato && (
            <Campo label="Situação">
              <Select value={f.status} onValueChange={set("status")}>
                <SelectTrigger aria-label="Situação">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="vigente">Vigente</SelectItem>
                  <SelectItem value="encerrado">Encerrado</SelectItem>
                  <SelectItem value="rescindido">Rescindido</SelectItem>
                  <SelectItem value="arquivado">Arquivado</SelectItem>
                </SelectContent>
              </Select>
            </Campo>
          )}
          <div className="sm:col-span-2">
            <Campo label="Observações">
              <Textarea
                aria-label="Observações"
                rows={3}
                maxLength={5000}
                value={f.notes}
                onChange={(e) => set("notes")(e.target.value)}
              />
            </Campo>
          </div>
          {props.contrato && props.hasAditivos && (
            <Alert className="sm:col-span-2">
              <AlertTitle>Contrato com aditivos registrados</AlertTitle>
              <AlertDescription>
                Valor global e fim de vigência são controlados pelo histórico de aditivos. Registre
                essas alterações pelo botão “Registrar aditivo”.
              </AlertDescription>
            </Alert>
          )}
          {props.contrato && (
            <p className="sm:col-span-2 text-xs text-muted-foreground">
              Fornecedor e processo não podem ser trocados enquanto existirem cotações ou documentos
              vinculados a este contrato. O banco preserva esses vínculos e registra cada alteração.
            </p>
          )}
          <DialogFooter className="primus-form-footer sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              onClick={props.onFechar}
              disabled={salvando || sincronizando}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando || sincronizando}>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
              {props.contrato ? "Salvar alterações" : "Salvar contrato"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
