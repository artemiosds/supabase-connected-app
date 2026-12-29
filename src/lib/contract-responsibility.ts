import { diasAte } from "@/lib/contratacao";
import { expiryAlertRecipients } from "../../supabase/functions/_shared/expiry-notification";

/**
 * Responsável por contrato: gestor e fiscal são usuários vinculados
 * (manager_user_id/inspector_user_id). O nome em texto livre é apenas
 * exibição legada — sem vínculo, o contrato fica com pendência explícita.
 * O mesmo usuário pode acumular gestor e fiscal.
 */
export type ContratoResponsavel = {
  manager_user_id?: string | null;
  inspector_user_id?: string | null;
  manager_name?: string | null;
  inspector_name?: string | null;
};

export type PendenciaResponsavel = {
  semGestorVinculado: boolean;
  semFiscalVinculado: boolean;
  /** Sem gestor OU sem fiscal vinculado (filtro "sem responsável"). */
  semResponsavel: boolean;
  /** Nenhum dos dois vinculado: órfão para o admin. */
  orfao: boolean;
  mesmoUsuario: boolean;
  /** Rótulos de badge; vazio quando gestor e fiscal estão vinculados. */
  rotulos: string[];
};

export function pendenciaResponsavel(contrato: ContratoResponsavel): PendenciaResponsavel {
  const semGestorVinculado = !contrato.manager_user_id;
  const semFiscalVinculado = !contrato.inspector_user_id;
  const rotulos: string[] = [];
  if (semGestorVinculado && semFiscalVinculado) {
    rotulos.push("Sem responsável (gestor e fiscal)");
  } else {
    if (semGestorVinculado) {
      rotulos.push(contrato.manager_name?.trim() ? "Gestor não vinculado" : "Sem gestor");
    }
    if (semFiscalVinculado) {
      rotulos.push(
        contrato.inspector_name?.trim() ? "Fiscal não vinculado" : "Sem fiscal (Art. 117)",
      );
    }
  }
  return {
    semGestorVinculado,
    semFiscalVinculado,
    semResponsavel: semGestorVinculado || semFiscalVinculado,
    orfao: semGestorVinculado && semFiscalVinculado,
    mesmoUsuario:
      !!contrato.manager_user_id && contrato.manager_user_id === contrato.inspector_user_id,
    rotulos,
  };
}

/** Linha de exibição do cartão: gestor/fiscal, com acúmulo explícito. */
export function rotuloResponsaveis(contrato: ContratoResponsavel): string {
  const gestor = contrato.manager_name?.trim();
  const fiscal = contrato.inspector_name?.trim();
  if (pendenciaResponsavel(contrato).mesmoUsuario) {
    return `Gestor e fiscal: ${gestor || fiscal || "usuário vinculado"} (mesmo usuário)`;
  }
  const parte = (rotulo: string, nome: string | undefined, vinculado: boolean) =>
    `${rotulo}: ${nome || "—"}${nome && !vinculado ? " (não vinculado)" : ""}`;
  return `${parte("Gestor", gestor, !!contrato.manager_user_id)} · ${parte("Fiscal", fiscal, !!contrato.inspector_user_id)}`;
}

export type ContratoAdminPendente = ContratoResponsavel & {
  id: string;
  number: string;
  end_date: string;
  status: string;
};

/**
 * Visão do admin: órfãos/sem responsável e escalonados pendentes
 * (marco de 90 dias atingido sem ação registrada há 30 dias ou mais,
 * ou sem ação até o marco de 30 dias), ordenados por vencimento.
 * `ultimaAcaoPorContrato` traz a última ação registrada conhecida;
 * contrato sem registro entra como sem ação.
 */
export function selecionarPendenciasAdmin<T extends ContratoAdminPendente>(
  contratos: readonly T[],
  ultimaAcaoPorContrato: ReadonlyMap<string, string>,
  hoje = new Date(),
): { semResponsavel: T[]; escalonados: T[] } {
  const vigentes = contratos
    .filter((contrato) => contrato.status === "vigente")
    .sort(
      (a, b) => a.end_date.localeCompare(b.end_date) || a.number.localeCompare(b.number, "pt-BR"),
    );
  const hojeISO = hoje.toLocaleDateString("sv-SE");
  const semResponsavel = vigentes.filter(
    (contrato) => pendenciaResponsavel(contrato).semResponsavel,
  );
  const escalonados = vigentes.filter((contrato) => {
    if (pendenciaResponsavel(contrato).orfao) return false;
    return expiryAlertRecipients({
      managerUserId: contrato.manager_user_id,
      inspectorUserId: contrato.inspector_user_id,
      adminUserIds: ["admin"],
      daysUntil: diasAte(contrato.end_date, hoje),
      today: hojeISO,
      lastActionAt: ultimaAcaoPorContrato.get(contrato.id) ?? null,
    }).escalated;
  });
  return { semResponsavel, escalonados };
}
