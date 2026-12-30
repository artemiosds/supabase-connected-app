import { CheckCircle2, FileCheck2, HandHelping, UserCheck } from "lucide-react";
import {
  calcularProgressoFluxoProcesso,
  type ItemChecklistEtapa,
} from "@/lib/process-stage-transition-helper";
import type { EtapaId } from "@/lib/contratacao";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { progressoProcessoTexto } from "@/lib/process-detail-workflow";

interface Props {
  stage: EtapaId;
  modality?: string;
  status: string;
  itensChecklist: readonly ItemChecklistEtapa[];
  responsibleName: string | null;
  responsibleUserId: string | null;
  currentUserId: string;
  canUpdate: boolean;
  docsSincronizaveisCount?: number;
  onAssumirProcesso?: () => void;
  onSincronizarDocs?: () => void;
  onReviewPending?: (id: string) => void;
  onReviewTransition?: () => void;
  dueDate?: string | null;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
}

export function ProcessWorkflowCockpit(props: Props) {
  const prog = calcularProgressoFluxoProcesso(
    props.stage,
    props.itensChecklist,
    props.status,
    props.modality ?? "outro",
  );
  const pendencias = props.itensChecklist.filter(
    (item) => item.stage === props.stage && !item.is_done,
  );
  const primeiraPendencia = pendencias[0];
  const primeiraPendenciaId = primeiraPendencia?.id;
  const proxima = prog.etapasStatus[prog.etapaAtualNumero];
  const podeAssumir =
    props.canUpdate &&
    Boolean(props.currentUserId) &&
    props.responsibleUserId !== props.currentUserId &&
    Boolean(props.onAssumirProcesso);

  return (
    <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
      <p className="text-sm font-semibold" aria-label="Progresso do processo">
        {progressoProcessoTexto(props.stage, props.itensChecklist, props.status, props.modality)}
      </p>
      <p className="text-sm text-muted-foreground">
        Com:{" "}
        <b className="text-foreground">
          {props.responsibleName?.trim() || "Sem responsável definido"}
        </b>
        {props.dueDate ? (
          <> · Prazo: {props.dueDate.split("-").reverse().join("/")}</>
        ) : (
          " · Sem prazo definido"
        )}
      </p>

      {/* Stepper visual compacto só das etapas aplicáveis ao roteiro */}
      <div className="flex flex-wrap gap-1" aria-label="Etapas do processo">
        {prog.etapasStatus.map((etapa, idx) => (
          <div
            key={etapa.id}
            title={`${idx + 1}. ${etapa.nome}`}
            className={`flex min-w-8 flex-1 items-center justify-center gap-1 rounded px-1 py-1 text-[10px] font-medium ${
              etapa.estado === "concluida"
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : etapa.estado === "atual"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "bg-muted text-muted-foreground"
            }`}
          >
            {etapa.estado === "concluida" ? (
              <CheckCircle2 className="h-3 w-3 shrink-0" />
            ) : (
              <span>{idx + 1}</span>
            )}
          </div>
        ))}
      </div>

      {props.status !== "concluido" && props.status !== "arquivado" && (
        <div className="space-y-2 rounded-md border bg-background p-3">
          <p className="text-xs font-semibold text-foreground">Próxima providência</p>
          {primeiraPendencia ? (
            <>
              <p className="text-sm font-medium">{primeiraPendencia.title}</p>
              <p className="text-xs text-muted-foreground">
                {pendencias.length} item(ns) pendente(s) na etapa atual.
              </p>
              {primeiraPendenciaId && props.onReviewPending && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => props.onReviewPending?.(primeiraPendenciaId)}
                >
                  Localizar pendência
                </Button>
              )}
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {proxima
                  ? `Revise os requisitos para avançar a ${proxima.nome}.`
                  : "Revise o checklist completo e os requisitos antes de concluir o processo."}
              </p>
              {proxima && props.canUpdate && props.onReviewTransition && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={props.onReviewTransition}
                >
                  Revisar requisitos de avanço
                </Button>
              )}
            </>
          )}
        </div>
      )}

      {/* Faixa colaborativa: Na mesa de quem está + ações rápidas de equipe */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <UserCheck className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-muted-foreground">Na mesa de:</span>
          <Badge variant="outline" className="font-medium">
            {props.responsibleName?.trim() || "Aguardando definição"}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {props.primaryActionLabel && props.onPrimaryAction && props.status !== "concluido" && (
            <Button type="button" size="sm" onClick={props.onPrimaryAction}>
              {props.primaryActionLabel}
            </Button>
          )}
          {(props.docsSincronizaveisCount ?? 0) > 0 && props.onSincronizarDocs && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs"
              onClick={props.onSincronizarDocs}
            >
              <FileCheck2 className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
              Baixar {props.docsSincronizaveisCount} item(ns) por documento assinado
            </Button>
          )}
          {podeAssumir && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-7 px-2.5 text-xs"
              onClick={props.onAssumirProcesso}
            >
              <HandHelping className="mr-1.5 h-3.5 w-3.5" />
              Assumir / Ajudar nesta etapa
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
