import type { EtapaId } from "@/lib/contratacao";

/**
 * Fase 4 do workflow: prova mínima e fim ligado.
 * Regras puras compartilhadas pela tela e espelhadas na migration
 * 20261230140000 (backend rejeita avanço sem prova quando aplicada).
 */

export type TipoExcecaoProcesso =
  "publicacao" | "resultado" | "contrato" | "preco_aprovado" | "dotacao";

export const ROTULOS_EXCECAO: Record<TipoExcecaoProcesso, string> = {
  publicacao: "Publicação sem registro",
  resultado: "Resultado sem vencedor/valor registrado",
  contrato: "Fiscalização sem contrato/ata vinculado",
  preco_aprovado: "Preço sem aprovação completa",
  dotacao: "Sem dotação vinculada",
};

export type EvidenciaProcesso = {
  publication_channel: string | null;
  publication_reference: string | null;
  publication_date: string | null;
  result_supplier_id: string | null;
  result_supplier_name: string | null;
  result_value: number | null;
  result_date: string | null;
  result_notes: string | null;
};

export const EVIDENCIA_VAZIA: EvidenciaProcesso = {
  publication_channel: null,
  publication_reference: null,
  publication_date: null,
  result_supplier_id: null,
  result_supplier_name: null,
  result_value: null,
  result_date: null,
  result_notes: null,
};

export const CANAIS_PUBLICACAO = [
  { value: "pncp", label: "PNCP" },
  { value: "diario_oficial", label: "Diário oficial" },
  { value: "portal_quadro", label: "Portal / quadro de avisos" },
  { value: "outro", label: "Outro" },
] as const;

export function rotuloCanalPublicacao(canal: string | null): string {
  return CANAIS_PUBLICACAO.find((c) => c.value === canal)?.label ?? canal ?? "—";
}

export function temPublicacaoRegistrada(e: EvidenciaProcesso): boolean {
  return Boolean(e.publication_channel?.trim() && e.publication_date);
}

export function temResultadoRegistrado(e: EvidenciaProcesso): boolean {
  return Boolean(
    (e.result_supplier_id || e.result_supplier_name?.trim()) &&
    e.result_value !== null &&
    e.result_value >= 0,
  );
}

/** Modalidades com julgamento: vencedor/valor homologado. Demais: escolhido/valor final. */
export function rotuloResultado(modalidade: string): { fornecedor: string; valor: string } {
  return modalidade === "pregao" || modalidade === "concorrencia" || modalidade === "outro"
    ? { fornecedor: "Fornecedor vencedor", valor: "Valor homologado" }
    : { fornecedor: "Fornecedor escolhido", valor: "Valor final" };
}

export type ContextoProvaProcesso = {
  evidencia: EvidenciaProcesso;
  excecoes: readonly TipoExcecaoProcesso[];
  contratosVinculados: number;
  itensSemPrecoAprovado?: number | undefined;
  totalDotacoes?: number | undefined;
  /** Migration da Fase 4 ainda não aplicada: não fingir trava nem registro. */
  evidenciaIndisponivel?: boolean;
};

/**
 * Bloqueios de prova ao SAIR da etapa atual. Legado já além do ponto não é
 * punido: a regra só olha a etapa de origem da passagem.
 */
export function bloqueiosProvaProcesso(args: {
  modalidade: string;
  stage: EtapaId;
  destino: EtapaId | null;
  contexto: ContextoProvaProcesso;
}): string[] {
  const { modalidade, stage, destino, contexto } = args;
  if (!destino || contexto.evidenciaIndisponivel) return [];
  const temExcecao = (tipo: TipoExcecaoProcesso) => contexto.excecoes.includes(tipo);
  const bloqueios: string[] = [];

  if (
    stage === "pesquisa" &&
    (contexto.itensSemPrecoAprovado ?? 0) > 0 &&
    !temExcecao("preco_aprovado")
  ) {
    bloqueios.push(
      `Há ${contexto.itensSemPrecoAprovado} item(ns) sem preço aprovado. Aprove os preços ou registre uma exceção justificada.`,
    );
  }
  if (stage === "conclusao" && contexto.totalDotacoes === 0 && !temExcecao("dotacao")) {
    bloqueios.push(
      "Nenhuma dotação orçamentária vinculada. Vincule a dotação ou registre uma exceção justificada.",
    );
  }
  if (
    stage === "publicacao" &&
    !temPublicacaoRegistrada(contexto.evidencia) &&
    !temExcecao("publicacao")
  ) {
    bloqueios.push(
      "Registre onde e quando foi publicado (canal e data) ou registre uma exceção justificada antes de avançar.",
    );
  }
  // Resultado é exigido ao entrar em assinatura/contratação, qualquer que
  // seja a etapa anterior do roteiro (julgamento, publicação do ato ou
  // autorização na adesão) — sem inventar julgamento para dispensa/adesão.
  if (
    destino === "assinatura" &&
    !temResultadoRegistrado(contexto.evidencia) &&
    !temExcecao("resultado")
  ) {
    const r = rotuloResultado(modalidade);
    bloqueios.push(
      `Registre ${r.fornecedor.toLowerCase()} e ${r.valor.toLowerCase()} ou registre uma exceção justificada antes de contratar.`,
    );
  }
  if (
    stage === "assinatura" &&
    destino === "fiscalizacao" &&
    contexto.contratosVinculados === 0 &&
    !temExcecao("contrato")
  ) {
    bloqueios.push(
      "Vincule ou crie o contrato/ata a partir do processo, ou registre uma exceção justificada, antes de fiscalizar.",
    );
  }
  return bloqueios;
}

/**
 * Documento assinado baixa SOMENTE o item correspondente do checklist.
 * Mapeamento explícito e conservador por tipo de documento × título do item;
 * sem correspondência clara, retorna null e nada é baixado.
 */
const REGRAS_DOCUMENTO_ITEM: { tipos: RegExp; item: RegExp }[] = [
  {
    tipos: /^(dfd|formalizacao_demanda|documento_formalizacao)/,
    item: /^dfd\b|formalização da demanda/i,
  },
  { tipos: /^(etp|estudo_tecnico)/, item: /^etp\b|estudo técnico preliminar/i },
  { tipos: /(risco|risk)/, item: /risco/i },
  {
    tipos: /^(tr|pb|termo_referencia|projeto_basico)/,
    item: /termo de referência|projeto básico/i,
  },
  { tipos: /(mapa_precos|mapa_comparativo|pesquisa_precos)/, item: /mapa comparativo/i },
  { tipos: /(cotacao|cotacoes)/, item: /cotações de preços/i },
  { tipos: /(comprovacao_preco|preco_praticado)/, item: /comprovação de preço/i },
  { tipos: /(preco_ata|ata_preco)/, item: /preço registrado na ata/i },
  { tipos: /(controle_interno)/, item: /controle interno/i },
  { tipos: /(parecer|juridico)/, item: /parecer jurídico/i },
  { tipos: /(autorizacao)/, item: /autorização da autoridade/i },
  { tipos: /(edital|aviso|pncp|publicacao)/, item: /^publicação/i },
  { tipos: /(sessao|abertura_propostas)/, item: /sessão pública/i },
  { tipos: /(habilitacao)/, item: /^habilitação$/i },
  { tipos: /(recurso)/, item: /^recursos$/i },
  { tipos: /(adjudicacao)/, item: /^adjudicação$/i },
  { tipos: /(homologacao)/, item: /^homologação$/i },
  { tipos: /(julgamento)/, item: /^julgamento das propostas$/i },
  { tipos: /^(contrato|ata|ata_registro|ordem_fornecimento)/, item: /formalização e assinatura/i },
  { tipos: /(designacao_fiscal|fiscal_designacao)/, item: /designação da fiscalização/i },
  { tipos: /(recebimento|ocorrencia|fiscalizacao)/, item: /acompanhamento da execução/i },
  {
    tipos: /(justificativa_dispensa|fundamento_dispensa)/,
    item: /justificativa e fundamento da dispensa/i,
  },
  { tipos: /(inviabilidade)/, item: /inviabilidade de competição/i },
  { tipos: /(razao_escolha)/, item: /razão da escolha/i },
  { tipos: /(vantagem_adesao|justificativa_adesao)/, item: /vantagem da adesão/i },
  { tipos: /(anuencia)/, item: /anuência do órgão gerenciador/i },
  { tipos: /(aceite_fornecedor)/, item: /aceite do fornecedor/i },
];

export function itemChecklistDoDocumento<T extends { title: string }>(
  docType: string,
  itens: readonly T[],
): T | null {
  const norm = docType.trim().toLowerCase();
  if (!norm) return null;
  for (const regra of REGRAS_DOCUMENTO_ITEM) {
    if (!regra.tipos.test(norm)) continue;
    const encontrados = itens.filter((i) => regra.item.test(i.title));
    // Conservador: só baixa quando há exatamente um item correspondente.
    return encontrados.length === 1 ? encontrados[0]! : null;
  }
  return null;
}

/** Itens pendentes que documentos assinados podem baixar, um por documento. */
export function itensBaixaveisPorDocumentos<
  T extends { id: string; title: string; is_done: boolean },
>(
  docTypesAssinados: readonly string[],
  itens: readonly T[],
): { itens: T[]; documentosSemCorrespondencia: number } {
  const pendentes = itens.filter((i) => !i.is_done);
  const escolhidos = new Map<string, T>();
  let semCorrespondencia = 0;
  for (const docType of docTypesAssinados) {
    const item = itemChecklistDoDocumento(docType, pendentes);
    if (!item) semCorrespondencia += 1;
    else escolhidos.set(item.id, item);
  }
  return { itens: [...escolhidos.values()], documentosSemCorrespondencia: semCorrespondencia };
}
