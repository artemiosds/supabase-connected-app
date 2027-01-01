import { useFormDraft } from "@/hooks/use-form-draft";
import { OfflineDraftBanner } from "@/components/common/offline-draft-banner";
import { UNIDADES_SAUDE_PADRAO } from "@/lib/procurement-items-parser";
import { AssigneeSelect, type AssigneeMember } from "@/components/assignee-select";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import {
  MODALIDADES,
  nomeEtapaModalidade,
  numeroDecimal,
  paraCaixaAlta,
  roteiroDaModalidade,
  type EtapaId,
} from "@/lib/contratacao";
import { LIMITES_LEI_14133 } from "@/lib/tenant-settings-helpers";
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
import { type Processo } from "@/components/procurement/process-route-types";

export function NovoProcesso(props: {
  aberto: boolean;
  onFechar: () => void;
  tenantId: string;
  userId: string;
  members?: AssigneeMember[] | null | undefined;
  onSalvo: (processoId: string) => void;
}) {
  const vazio = {
    number: "",
    title: "",
    description: "",
    modality: "pregao",
    priority: "normal",
    requesting_unit: "",
    responsible_name: "",
    responsible_user_id: "",
    estimated_value: "",
    due_date: "",
  };
  const [f, setF] = useState(vazio);
  const { isOnline, draftAvailable, lastSavedAt, restoreDraft, discardDraft, clearDraft } =
    useFormDraft({
      tenantId: props.aberto ? props.tenantId : "",
      userId: props.aberto ? props.userId : "",
      formId: "novo_processo",
      currentData: f,
      onRestore: (recuperado) => {
        setF(recuperado);
        toast.info("Rascunho recuperado com sucesso.");
      },
    });
  const [salvando, setSalvando] = useState(false);
  const set = (k: keyof typeof vazio) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const setUpper = (k: keyof typeof vazio) => (v: string) =>
    setF((s) => ({ ...s, [k]: paraCaixaAlta(v) }));
  function atribuirResponsavel(uid: string) {
    const membro = props.members?.find((m) => m.user_id === uid);
    setF((s) => ({
      ...s,
      responsible_user_id: uid,
      responsible_name: membro?.profiles?.full_name
        ? paraCaixaAlta(membro.profiles.full_name)
        : s.responsible_name,
    }));
  }
  const valorPreview = f.estimated_value.trim() ? numeroDecimal(f.estimated_value) : null;
  const alertaDispensa =
    f.modality === "dispensa" &&
    valorPreview !== null &&
    Number.isFinite(valorPreview) &&
    valorPreview > LIMITES_LEI_14133.dispensaComprasServicos;

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (salvando) return;
    const valorEstimado = f.estimated_value.trim() ? numeroDecimal(f.estimated_value) : null;
    if (valorEstimado !== null && (!Number.isFinite(valorEstimado) || valorEstimado < 0)) {
      toast.error("Informe um valor estimado válido e não negativo.");
      return;
    }

    setSalvando(true);
    try {
      const { data: processId, error } = await db.rpc("create_procurement_process_with_checklist", {
        p_tenant_id: props.tenantId,
        p_number: paraCaixaAlta(f.number.trim()),
        p_title: paraCaixaAlta(f.title.trim()),
        p_modality: f.modality,
        p_priority: f.priority,
        ...(f.description.trim() ? { p_description: paraCaixaAlta(f.description.trim()) } : {}),
        ...(f.requesting_unit.trim()
          ? { p_requesting_unit: paraCaixaAlta(f.requesting_unit.trim()) }
          : {}),
        ...(f.responsible_name.trim()
          ? { p_responsible_name: paraCaixaAlta(f.responsible_name.trim()) }
          : {}),
        ...(valorEstimado !== null ? { p_estimated_value: valorEstimado } : {}),
        ...(f.due_date ? { p_due_date: f.due_date } : {}),
      });
      if (error || !processId) {
        toast.error(error?.message ?? "Não foi possível criar o processo.");
        return;
      }

      let responsavelVinculado = true;
      if (f.responsible_user_id) {
        const { error: respError } = await db
          .from("procurement_processes")
          .update({ responsible_user_id: f.responsible_user_id, updated_by: props.userId })
          .eq("id", processId)
          .eq("tenant_id", props.tenantId);
        if (respError) {
          responsavelVinculado = false;
        }
      }

      // Conferência honesta do roteiro gravado: antes da migration do
      // roteiro por modalidade, o banco semeia o checklist completo e o
      // processo é tratado como legado — a tela avisa em vez de fingir.
      const { data: itensCriados } = await db
        .from("process_items")
        .select("stage")
        .eq("tenant_id", props.tenantId)
        .eq("process_id", processId);
      const roteiro = roteiroDaModalidade(f.modality);
      const nasceuLegado = (itensCriados ?? []).some(
        (item) => !roteiro.etapas.includes(item.stage as EtapaId),
      );
      if (!responsavelVinculado) {
        toast.warning("Processo criado, mas não foi possível vincular o responsável selecionado.");
      } else if (nasceuLegado) {
        toast.warning(
          "Processo criado com roteiro completo: a migration do roteiro por modalidade ainda não foi aplicada no banco.",
        );
      } else {
        toast.success(
          `Processo criado com o roteiro de ${MODALIDADES[f.modality] ?? f.modality} (${roteiro.etapas.length} etapas).`,
        );
      }
      clearDraft();
      setF(vazio);
      props.onSalvo(processId);
      props.onFechar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível criar o processo.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog open={props.aberto} onOpenChange={(o) => !o && props.onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Novo processo de contratação</DialogTitle>
        </DialogHeader>
        <OfflineDraftBanner
          isOnline={isOnline}
          draftDate={draftAvailable?.savedAt ?? null}
          lastSavedAt={lastSavedAt}
          onRestore={restoreDraft}
          onDiscard={discardDraft}
        />
        <form onSubmit={salvar} className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="novo-processo-numero">Nº do processo *</Label>
            <Input
              id="novo-processo-numero"
              required
              className="uppercase"
              value={f.number}
              onChange={(e) => setUpper("number")(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Modalidade</Label>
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
          </div>
          <div
            className="rounded-md border bg-muted/30 p-3 text-sm sm:col-span-2"
            aria-label="Roteiro previsto da modalidade"
          >
            <p className="font-medium">
              Roteiro de {MODALIDADES[f.modality] ?? f.modality}:{" "}
              {roteiroDaModalidade(f.modality).etapas.length} etapas
            </p>
            <p className="mt-1 text-muted-foreground">
              {roteiroDaModalidade(f.modality)
                .etapas.map((etapa) => nomeEtapaModalidade(f.modality, etapa))
                .join(" → ")}
            </p>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="novo-processo-objeto">Objeto *</Label>
            <Input
              id="novo-processo-objeto"
              required
              minLength={3}
              className="uppercase"
              value={f.title}
              onChange={(e) => setUpper("title")(e.target.value)}
              placeholder="AQUISIÇÃO DE MEDICAMENTOS DA FARMÁCIA BÁSICA"
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="novo-processo-justificativa">Justificativa</Label>
            <Textarea
              id="novo-processo-justificativa"
              className="uppercase"
              value={f.description}
              onChange={(e) => setUpper("description")(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="novo-processo-setor">Setor requisitante</Label>
            <Input
              id="novo-processo-setor"
              list="unidades-saude-padrao-proc"
              className="uppercase"
              placeholder="ESCOLHA OU DIGITE O SETOR"
              value={f.requesting_unit}
              onChange={(e) => setUpper("requesting_unit")(e.target.value)}
            />
            <datalist id="unidades-saude-padrao-proc">
              {UNIDADES_SAUDE_PADRAO.map((u) => (
                <option key={u} value={paraCaixaAlta(u)} />
              ))}
            </datalist>
          </div>
          <div className="grid gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>Responsável</Label>
              {props.members?.some((m) => m.user_id === props.userId) &&
                f.responsible_user_id !== props.userId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => atribuirResponsavel(props.userId)}
                  >
                    Atribuir a mim
                  </Button>
                )}
            </div>
            {props.members && props.members.length > 0 ? (
              <AssigneeSelect
                label="Responsável pelo processo"
                value={f.responsible_user_id || null}
                members={props.members}
                onChange={atribuirResponsavel}
              />
            ) : (
              <Input
                aria-label="Responsável pelo processo"
                className="uppercase"
                value={f.responsible_name}
                onChange={(e) => setUpper("responsible_name")(e.target.value)}
              />
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="novo-processo-valor">Valor estimado (R$)</Label>
            <Input
              id="novo-processo-valor"
              inputMode="decimal"
              value={f.estimated_value}
              onChange={(e) => set("estimated_value")(e.target.value)}
            />
            {alertaDispensa && (
              <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                Atenção: valor supera o teto de dispensa para compras/serviços (R${" "}
                {LIMITES_LEI_14133.dispensaComprasServicos.toLocaleString("pt-BR", {
                  minimumFractionDigits: 2,
                })}{" "}
                — Decreto nº 12.343/2024).
              </p>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="novo-processo-prazo">Prazo desejado</Label>
            <Input
              id="novo-processo-prazo"
              type="date"
              value={f.due_date}
              onChange={(e) => set("due_date")(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Prioridade</Label>
            <Select value={f.priority} onValueChange={set("priority")}>
              <SelectTrigger aria-label="Prioridade">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="baixa">Baixa</SelectItem>
                <SelectItem value="normal">Normal</SelectItem>
                <SelectItem value="alta">Alta</SelectItem>
                <SelectItem value="urgente">Urgente</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="primus-form-footer sm:col-span-2">
            <Button type="button" variant="outline" onClick={props.onFechar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando}>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Criar processo
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
