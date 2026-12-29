// Governança de modelos de documento (Fase 6 das prioridades).
//
// Regra explícita, aplicada no banco pela migration
// 20261229170000_template_governance.sql e espelhada aqui para a UI:
// * Estados: rascunho (draft), aprovado (approved) e arquivado (archived).
//   is_active continua sendo a suspensão operacional (inativar/reativar) e
//   não substitui o estado de governança.
// * Modelo novo (criado, duplicado ou instalado do catálogo) nasce em
//   rascunho, com o criador/instalador como dono quando ele é membro ativo
//   da Secretaria. Só gera minuta oficial depois de aprovado.
// * Aprovar exige dono (membro ativo) e base legal preenchidos; grava
//   versão aprovada, data e aprovador. Arquivar suspende o uso sem apagar
//   versões; desarquivar volta a aprovado somente se a versão atual é a
//   aprovada, senão volta a rascunho.
// * Alterar conteúdo (título, descrição, texto, tipo, código, base legal,
//   fonte, campos ou marca de modelo-base — os mesmos campos que já
//   criavam nova versão) em modelo aprovado volta a cabeça a rascunho e
//   cria nova versão; a versão aprovada anterior continua consultável e
//   é ela que gera a minuta oficial até a nova aprovação. Alterar só
//   escopos/etapas, ativar/inativar ou trocar o dono não invalida a
//   aprovação.
// * Minuta oficial só nasce de versão aprovada de modelo ativo e não
//   arquivado, e congela template_id + versão aprovada + título, base
//   legal, dono e aprovação daquela versão. Mudar o modelo depois não
//   atualiza minuta já gerada.
// * Modelos existentes na migration entram aprovados na versão atual
//   (governance_legacy), sem inventar dono, base legal nem data de
//   aprovação: o que falta aparece como pendência de governança e a
//   geração atual não quebra. Reaprovar registra data/aprovador reais.
// * Editar/aprovar/arquivar modelo exige a permissão que já existia,
//   documents:manage_templates (o "modelo.editar" deste projeto, no
//   padrão modulo:acao), verificada em RLS/RPC e refletida na UI por
//   can_manage_templates. Operador comum não a recebe por padrão.
//
// Sem a migration, os campos de governança vêm ausentes (undefined) e o
// comportamento é o anterior: modelo ativo gera, sem selo de governança.

export const TEMPLATE_EDIT_PERMISSION = "documents:manage_templates";

export type TemplateGovernanceStatus = "draft" | "approved" | "archived";

export const ROTULOS_GOVERNANCA_MODELO: Record<TemplateGovernanceStatus, string> = {
  draft: "Rascunho",
  approved: "Aprovado",
  archived: "Arquivado",
};

export type TemplateGovernanceFields = {
  governance_status?: string | null | undefined;
  governance_legacy?: boolean | null | undefined;
  owner_user_id?: string | null | undefined;
  approved_version?: number | null | undefined;
  approved_at?: string | null | undefined;
  approved_by?: string | null | undefined;
};

export type TemplateGovernanceLike = TemplateGovernanceFields & {
  is_active: boolean;
  version: number;
  legal_basis?: string | null;
};

/** true quando a migration da Fase 6 já foi aplicada (campos presentes). */
export function governancaDisponivel(modelo: TemplateGovernanceFields): boolean {
  return typeof modelo.governance_status === "string" && modelo.governance_status.length > 0;
}

export function statusGovernanca(
  modelo: TemplateGovernanceFields,
): TemplateGovernanceStatus | null {
  return modelo.governance_status === "draft" ||
    modelo.governance_status === "approved" ||
    modelo.governance_status === "archived"
    ? modelo.governance_status
    : null;
}

/**
 * Versão que pode gerar minuta oficial: a aprovada. Sem a migration
 * (governança ausente), vale a versão atual, como antes.
 */
export function versaoAprovadaParaGeracao(modelo: TemplateGovernanceLike): number | null {
  if (!governancaDisponivel(modelo)) return modelo.version;
  if (statusGovernanca(modelo) === "archived") return null;
  return modelo.approved_version ?? null;
}

/** Só modelo ativo, não arquivado e com versão aprovada gera minuta oficial. */
export function podeGerarComModelo(modelo: TemplateGovernanceLike): boolean {
  return modelo.is_active && versaoAprovadaParaGeracao(modelo) !== null;
}

/** Cabeça em rascunho mais nova que a aprovada que continua em uso. */
export function temRascunhoMaisNovoQueAprovada(modelo: TemplateGovernanceLike): boolean {
  return (
    governancaDisponivel(modelo) &&
    statusGovernanca(modelo) === "draft" &&
    modelo.approved_version != null &&
    modelo.approved_version < modelo.version
  );
}

/**
 * Pendências de governança sinalizadas sem inventar dado: dono, base
 * legal e data de aprovação que faltam (típico do modelo legado).
 */
export function pendenciasGovernanca(modelo: TemplateGovernanceLike): string[] {
  if (!governancaDisponivel(modelo)) return [];
  const pendencias: string[] = [];
  if (!modelo.owner_user_id) pendencias.push("dono não definido");
  if (!modelo.legal_basis?.trim()) pendencias.push("base legal não informada");
  if (modelo.approved_version != null && !modelo.approved_at) {
    pendencias.push("aprovação legada sem data registrada");
  }
  return pendencias;
}

/** Aprovação nova exige dono e base legal; arquivado desarquiva antes. */
export function podeAprovarModelo(modelo: TemplateGovernanceLike): boolean {
  if (!governancaDisponivel(modelo)) return false;
  if (statusGovernanca(modelo) === "archived") return false;
  if (!modelo.owner_user_id || !modelo.legal_basis?.trim()) return false;
  // Já aprovado na versão atual com data registrada: nada a aprovar.
  return !(
    statusGovernanca(modelo) === "approved" &&
    modelo.approved_version === modelo.version &&
    modelo.approved_at
  );
}

export type ApprovedTemplateVersionLike = {
  version: number;
  title: string;
  content: string;
  template_type: string;
  legal_basis: string | null;
  variables_schema: unknown;
};

/**
 * Conteúdo efetivo da geração: quando a cabeça é rascunho mais novo, a
 * minuta nasce do snapshot da versão aprovada, nunca do rascunho.
 * Retorna null quando não há versão aprovada utilizável.
 */
export function modeloEfetivoParaGeracao<
  T extends TemplateGovernanceLike & {
    title: string;
    content: string;
    template_type: string;
    variables_schema: unknown;
  },
>(modelo: T, versaoAprovada?: ApprovedTemplateVersionLike | null): T | null {
  if (!podeGerarComModelo(modelo)) return null;
  const aprovada = versaoAprovadaParaGeracao(modelo);
  if (aprovada === null || aprovada === modelo.version) return modelo;
  if (!versaoAprovada || versaoAprovada.version !== aprovada) return null;
  return {
    ...modelo,
    title: versaoAprovada.title,
    content: versaoAprovada.content,
    template_type: versaoAprovada.template_type,
    legal_basis: versaoAprovada.legal_basis,
    variables_schema: versaoAprovada.variables_schema,
    version: versaoAprovada.version,
  };
}
