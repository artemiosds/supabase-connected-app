import { supabase } from "@/integrations/supabase/client";
import type { RegularitySource, RegularityStatus } from "./supplier-regularity";

export type AutomatedRegularityItem = {
  source: RegularitySource;
  sourceLabel: string;
  status: RegularityStatus;
  certificateNumber: string | null;
  validUntil?: string | null;
  evidenceUrl: string | null;
  notes: string;
  requiresAction: boolean;
  rawSituation: string;
};

export type SicafCertidaoResumo = {
  source: RegularitySource;
  orgaoEmissor: string;
  abrangencia: string;
  situacao: string;
  dataValidade: string | null;
  ufSigla: string | null;
  regular: boolean;
};

export type ComprasFornecedorResumo = {
  ativo: boolean;
  habilitacaoGeral: string | null;
  codigoCnae: string | null;
  nomeCnae: string | null;
  porteEmpresa: string | null;
  naturezaJuridica: string | null;
  linhasFornecimentoCount: number;
  linhasFornecimento: Array<{ codigo: string; nome: string }>;
};

export type ContratacaoPublica14133 = {
  idContratacaoPncp: string;
  uf: string | null;
  quantidadeHomologada: number;
  valorUnitarioHomologado: number;
  valorTotalHomologado: number;
  dataResultado: string | null;
};

export type SimplesNacionalInfo = {
  simplesOptante: boolean | null;
  simplesDataOpcao: string | null;
  simplesDataExclusao: string | null;
  meiOptante: boolean | null;
  meiDataOpcao: string | null;
  porte: string | null;
  fonte: string;
};

export type AutomatedRegularityResult = {
  checkedAt: string;
  cnpj: string;
  razaoSocial: string | null;
  isMatriz?: boolean | null;
  matrizCnpj?: string | null;
  uf?: string | null;
  simplesNacional?: SimplesNacionalInfo | null;
  sicafFornecedor?: ComprasFornecedorResumo | null;
  sicafCertidoes?: SicafCertidaoResumo[];
  contratacoesPublicas?: ContratacaoPublica14133[];
  checks: AutomatedRegularityItem[];
  warnings: string[];
};

export function ehCnpjFilial(cnpj: string): boolean {
  const digits = cnpj.replace(/\D/g, "");
  return digits.length === 14 && digits.slice(8, 12) !== "0001";
}

export function calcularCnpjMatriz(cnpj: string): string | null {
  const digits = cnpj.replace(/\D/g, "");
  if (digits.length !== 14) return null;
  if (digits.slice(8, 12) === "0001") return digits;

  const base12 = `${digits.slice(0, 8)}0001`;
  const calcDv = (nums: string, weights: number[]) => {
    let sum = 0;
    for (let i = 0; i < weights.length; i += 1) {
      sum += Number(nums[i]) * weights[i]!;
    }
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const dv1 = calcDv(base12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const base13 = `${base12}${dv1}`;
  const dv2 = calcDv(base13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${base13}${dv2}`;
}

export function mapearSituacaoTcuParaStatus(situacao: string): {
  status: RegularityStatus;
  requiresAction: boolean;
} {
  const norm = situacao.trim().toUpperCase();
  if (norm === "NADA_CONSTA") return { status: "regular", requiresAction: false };
  if (norm === "CONSTA") return { status: "irregular", requiresAction: true };
  return { status: "pending_review", requiresAction: true };
}

export function mapearSituacaoRfbParaStatus(situacao: string): {
  status: RegularityStatus;
  requiresAction: boolean;
} {
  const norm = situacao.trim().toUpperCase();
  if (norm === "ATIVA") return { status: "regular", requiresAction: false };
  if (
    norm.includes("BAIXAD") ||
    norm.includes("INAPT") ||
    norm.includes("SUSPENS") ||
    norm.includes("NUL")
  ) {
    return { status: "irregular", requiresAction: true };
  }
  return { status: "pending_review", requiresAction: true };
}

export async function consultarRegularidadeAutomatica(params: {
  tenantId: string;
  cnpj: string;
}): Promise<AutomatedRegularityResult> {
  const { data, error } = await supabase.functions.invoke<
    AutomatedRegularityResult & { error?: string }
  >("check-supplier-regularity", {
    body: {
      tenant_id: params.tenantId,
      cnpj: params.cnpj.replace(/\D/g, ""),
    },
  });

  if (error) {
    let message = error.message || "Falha ao consultar regularidade nos portais públicos.";
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const errBody = (await ctx.json().catch(() => null)) as Record<string, unknown> | null;
      if (errBody && typeof errBody["error"] === "string") {
        message = errBody["error"];
      }
    }
    throw new Error(message);
  }

  if (!data || typeof data !== "object") {
    throw new Error("Resposta inválida do serviço de regularidade.");
  }
  if (data.error) {
    throw new Error(data.error);
  }
  return data;
}
