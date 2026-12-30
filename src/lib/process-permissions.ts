// Permissões próprias de processos (Fase 5 do workflow).
//
// Antes, criar/tramitar processo era autorizado pelas permissões genéricas
// de documentos (documents:create/update). Cada ato passa a ter permissão
// distinta, no padrão "modulo:acao" das permissões de contratos:
//   processes:create     <- documents:create (criar demanda/processo)
//   processes:transition <- documents:update (tramitar etapa)
//   processes:opinion    <- documents:update (emitir parecer)
//   processes:authorize  <- documents:update (autorizar/homologar)
// A equivalência é a regra de backfill da migration
// 20261230150000_process_permissions_alerts.sql: quem hoje opera continua
// operando, sem excesso e sem perda; restringir é decisão do administrador
// na tela de perfis. Sem a migration, as capacidades derivam de
// documents:* e a tela avisa que a segregação ainda não está no banco.

import type { EtapaId } from "@/lib/contratacao";

export const PROCESS_PERMISSION_CODES = [
  "processes:create",
  "processes:transition",
  "processes:opinion",
  "processes:authorize",
] as const;

export type ProcessPermissionCode = (typeof PROCESS_PERMISSION_CODES)[number];

export const PROCESS_PERMISSION_LEGACY_EQUIVALENT: Record<ProcessPermissionCode, string> = {
  "processes:create": "documents:create",
  "processes:transition": "documents:update",
  "processes:opinion": "documents:update",
  "processes:authorize": "documents:update",
};

export const PROCESS_PERMISSION_LABELS: Record<ProcessPermissionCode, string> = {
  "processes:create": "criar demanda",
  "processes:transition": "tramitar etapa",
  "processes:opinion": "emitir parecer",
  "processes:authorize": "autorizar/homologar",
};

const TODAS: ProcessPermissionCode[] = [...PROCESS_PERMISSION_CODES];
const SEM_CRIAR: ProcessPermissionCode[] = [
  "processes:transition",
  "processes:opinion",
  "processes:authorize",
];

/**
 * Matriz papéis × permissões de processo. Papéis atuais preservam o acesso
 * efetivo anterior pela equivalência; nenhum papel ganha ato novo.
 * `viewer`/`controle_interno` só consultam (documents:view), como hoje.
 */
export const PROCESS_ROLE_PERMISSIONS: Record<string, ProcessPermissionCode[]> = {
  admin: TODAS,
  manager: TODAS,
  operator: TODAS,
  viewer: [],
  pregoeiro: TODAS,
  fiscal: TODAS,
  controle_interno: [],
  "controle-interno": [],
  "operador-contratos": SEM_CRIAR,
};

export type ProcessCapabilities = {
  create: boolean;
  transition: boolean;
  opinion: boolean;
  authorize: boolean;
};

export const NO_PROCESS_CAPABILITIES: ProcessCapabilities = {
  create: false,
  transition: false,
  opinion: false,
  authorize: false,
};

export function processCapabilitiesFromCodes(codes: Iterable<string>): ProcessCapabilities {
  const granted = new Set(codes);
  return {
    create: granted.has("processes:create"),
    transition: granted.has("processes:transition"),
    opinion: granted.has("processes:opinion"),
    authorize: granted.has("processes:authorize"),
  };
}

export function processCapabilitiesFromDocumentCapabilities(documents: {
  can_create: boolean;
  can_update: boolean;
}): ProcessCapabilities {
  return {
    create: documents.can_create,
    transition: documents.can_update,
    opinion: documents.can_update,
    authorize: documents.can_update,
  };
}

/**
 * Permissão exigida para avançar a partir de uma etapa:
 * - sair do parecer é emitir o parecer;
 * - sair da autorização e do julgamento é autorizar/homologar;
 * - demais avanços, devoluções e conclusão são tramitação.
 */
export function permissaoParaAvancarDe(etapa: EtapaId): ProcessPermissionCode {
  if (etapa === "parecer") return "processes:opinion";
  if (etapa === "conclusao" || etapa === "julgamento") return "processes:authorize";
  return "processes:transition";
}

/** Permissão exigida para marcar item do checklist de uma etapa. */
export function permissaoParaChecklistDe(etapa: EtapaId): ProcessPermissionCode {
  return permissaoParaAvancarDe(etapa);
}

export function temPermissaoProcesso(
  caps: ProcessCapabilities | null,
  codigo: ProcessPermissionCode,
): boolean {
  if (!caps) return false;
  switch (codigo) {
    case "processes:create":
      return caps.create;
    case "processes:transition":
      return caps.transition;
    case "processes:opinion":
      return caps.opinion;
    case "processes:authorize":
      return caps.authorize;
  }
}

/** Motivo visível quando a ação está negada; null quando permitida. */
export function motivoSemPermissaoProcesso(
  caps: ProcessCapabilities | null,
  codigo: ProcessPermissionCode,
): string | null {
  if (temPermissaoProcesso(caps, codigo)) return null;
  return `Sem permissão para ${PROCESS_PERMISSION_LABELS[codigo]}. Peça ao administrador da Secretaria.`;
}
