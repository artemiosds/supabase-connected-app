// =============================================================================
// nfe-parser.ts — Validador de Chave 44 dígitos, Parser XML NF-e 4.00,
// Conferência Contratual e Gerador de Termo de Recebimento (Art. 140 Lei 14.133)
// =============================================================================

const UF_POR_CODIGO: Record<string, string> = {
  "11": "RO",
  "12": "AC",
  "13": "AM",
  "14": "RR",
  "15": "PA",
  "16": "AP",
  "17": "TO",
  "21": "MA",
  "22": "PI",
  "23": "CE",
  "24": "RN",
  "25": "PB",
  "26": "PE",
  "27": "AL",
  "28": "SE",
  "29": "BA",
  "31": "MG",
  "32": "ES",
  "33": "RJ",
  "35": "SP",
  "41": "PR",
  "42": "SC",
  "43": "RS",
  "50": "MS",
  "51": "MT",
  "52": "GO",
  "53": "DF",
};

export interface ChaveNfeDecodificada {
  valida: boolean;
  chave: string;
  uf: string | null;
  codigoUf: string;
  anoMes: string;
  cnpjEmitente: string;
  modelo: string;
  serie: string;
  numero: string;
  mensagem?: string;
}

export interface ParticipanteNfe {
  nome: string;
  cnpj: string | null;
  cpf: string | null;
  ie: string | null;
  municipio: string | null;
  uf: string | null;
}

export interface ItemNfe {
  numero: number;
  codigoProduto: string;
  ean: string | null;
  descricao: string;
  ncm: string | null;
  cfop: string;
  unidade: string;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
}

export interface NfeResumo {
  chaveAcesso: string;
  modelo: string;
  numero: string;
  serie: string;
  dataEmissao: string | null;
  naturezaOperacao: string | null;
  emitente: ParticipanteNfe;
  destinatario: ParticipanteNfe | null;
  itens: ItemNfe[];
  valorProdutos: number;
  valorFrete: number;
  valorDesconto: number;
  valorTotalNota: number;
  informacoesComplementares: string | null;
}

export interface ItemContratoConferencia {
  itemId: string;
  lineNumber: number;
  description: string;
  unit: string;
  unitValue: number;
  availableQuantity: number;
}

export type StatusItemConferencia =
  "conforme" | "divergencia_preco" | "saldo_insuficiente" | "nao_vinculado";

export interface LinhaConferenciaNfe {
  nfeItem: ItemNfe;
  contratoItem: ItemContratoConferencia | null;
  status: StatusItemConferencia;
  observacao: string;
}

export interface ResultadoConferenciaNfe {
  cnpjConferido: boolean | null;
  observacaoCnpj: string;
  linhas: LinhaConferenciaNfe[];
  totalConformes: number;
  totalDivergencias: number;
  aprovadoAutomaticamente: boolean;
}

export function limparChaveNfe(valor: string): string {
  return valor.replace(/\D/g, "");
}

export function calcularDigitoVerificadorChaveNfe(base43: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = base43.length - 1; i >= 0; i -= 1) {
    soma += Number(base43[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto === 0 || resto === 1 ? 0 : 11 - resto;
}

export function validarChaveAcessoNfe(valor: string): ChaveNfeDecodificada {
  const chave = limparChaveNfe(valor);
  if (chave.length !== 44) {
    return {
      valida: false,
      chave,
      uf: null,
      codigoUf: "",
      anoMes: "",
      cnpjEmitente: "",
      modelo: "",
      serie: "",
      numero: "",
      mensagem: "A chave de acesso deve conter exatamente 44 dígitos numéricos.",
    };
  }

  const codigoUf = chave.slice(0, 2);
  const uf = UF_POR_CODIGO[codigoUf] ?? null;
  const aamm = chave.slice(2, 6);
  const mes = Number(aamm.slice(2, 4));
  const cnpjEmitente = chave.slice(6, 20);
  const modelo = chave.slice(20, 22);
  const serie = String(Number(chave.slice(22, 25)));
  const numero = String(Number(chave.slice(25, 34)));
  const dvInformado = Number(chave[43]);
  const dvCalculado = calcularDigitoVerificadorChaveNfe(chave.slice(0, 43));

  if (!uf) {
    return {
      valida: false,
      chave,
      uf: null,
      codigoUf,
      anoMes: `20${aamm.slice(0, 2)}-${aamm.slice(2, 4)}`,
      cnpjEmitente,
      modelo,
      serie,
      numero,
      mensagem: "Código da UF na chave de acesso é inválido.",
    };
  }

  if (mes < 1 || mes > 12) {
    return {
      valida: false,
      chave,
      uf,
      codigoUf,
      anoMes: `20${aamm.slice(0, 2)}-${aamm.slice(2, 4)}`,
      cnpjEmitente,
      modelo,
      serie,
      numero,
      mensagem: "Mês de emissão (AAMM) na chave é inválido.",
    };
  }

  if (dvInformado !== dvCalculado) {
    return {
      valida: false,
      chave,
      uf,
      codigoUf,
      anoMes: `20${aamm.slice(0, 2)}-${aamm.slice(2, 4)}`,
      cnpjEmitente,
      modelo,
      serie,
      numero,
      mensagem: "Dígito verificador da chave de acesso (módulo 11) não confere.",
    };
  }

  return {
    valida: true,
    chave,
    uf,
    codigoUf,
    anoMes: `20${aamm.slice(0, 2)}-${aamm.slice(2, 4)}`,
    cnpjEmitente,
    modelo,
    serie,
    numero,
  };
}

function firstTagText(parent: Element | null | undefined, tagName: string): string | null {
  if (!parent) return null;
  const nodes = parent.getElementsByTagNameNS("*", tagName);
  const el = nodes.item(0) ?? parent.getElementsByTagName(tagName).item(0);
  const text = el?.textContent?.trim() ?? "";
  return text.length > 0 ? text : null;
}

function firstElement(
  parent: Element | Document | null | undefined,
  tagName: string,
): Element | null {
  if (!parent) return null;
  const nodes = parent.getElementsByTagNameNS("*", tagName);
  return nodes.item(0) ?? parent.getElementsByTagName(tagName).item(0);
}

function allElements(parent: Element | Document | null | undefined, tagName: string): Element[] {
  if (!parent) return [];
  const nsNodes = parent.getElementsByTagNameNS("*", tagName);
  if (nsNodes.length > 0) return Array.from(nsNodes);
  return Array.from(parent.getElementsByTagName(tagName));
}

function parseNumber(val: string | null): number {
  if (!val) return 0;
  const n = Number(val.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function parseParticipante(
  el: Element | null,
  enderTag: "enderEmit" | "enderDest",
): ParticipanteNfe {
  const ender = firstElement(el, enderTag);
  return {
    nome: firstTagText(el, "xNome") ?? "Não informado",
    cnpj: firstTagText(el, "CNPJ"),
    cpf: firstTagText(el, "CPF"),
    ie: firstTagText(el, "IE"),
    municipio: firstTagText(ender, "xMun"),
    uf: firstTagText(ender, "UF"),
  };
}

export function parseNfeXml(xmlContent: string): NfeResumo {
  const trimmed = xmlContent.trim();
  if (!trimmed || !trimmed.includes("<")) {
    throw new Error("O conteúdo informado não é um XML válido de NF-e.");
  }
  if (typeof DOMParser === "undefined") {
    throw new Error("Leitor XML indisponível neste ambiente.");
  }

  const doc = new DOMParser().parseFromString(trimmed, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    throw new Error("Não foi possível interpretar o XML da NF-e. Verifique o arquivo enviado.");
  }

  const infNFe = firstElement(doc, "infNFe");
  if (!infNFe) {
    throw new Error("Estrutura <infNFe> não localizada no XML enviado.");
  }

  const rawId = infNFe.getAttribute("Id") ?? "";
  const chaveId = rawId.replace(/^NFe/i, "").replace(/\D/g, "");
  const protChave = firstTagText(firstElement(doc, "infProt"), "chNFe")?.replace(/\D/g, "") ?? "";
  const chaveAcesso = chaveId.length === 44 ? chaveId : protChave;

  const ide = firstElement(infNFe, "ide");
  const emit = firstElement(infNFe, "emit");
  const dest = firstElement(infNFe, "dest");
  const total = firstElement(infNFe, "ICMSTot");
  const infAdic = firstElement(infNFe, "infAdic");

  const itens: ItemNfe[] = allElements(infNFe, "det").map((det, idx) => {
    const prod = firstElement(det, "prod");
    const numeroAttr = Number(det.getAttribute("nItem") ?? idx + 1);
    return {
      numero: Number.isFinite(numeroAttr) && numeroAttr > 0 ? numeroAttr : idx + 1,
      codigoProduto: firstTagText(prod, "cProd") ?? String(idx + 1),
      ean: firstTagText(prod, "cEAN"),
      descricao: firstTagText(prod, "xProd") ?? `Item ${idx + 1}`,
      ncm: firstTagText(prod, "NCM"),
      cfop: firstTagText(prod, "CFOP") ?? "",
      unidade: firstTagText(prod, "uCom") ?? "UN",
      quantidade: parseNumber(firstTagText(prod, "qCom")),
      valorUnitario: parseNumber(firstTagText(prod, "vUnCom")),
      valorTotal: parseNumber(firstTagText(prod, "vProd")),
    };
  });

  if (itens.length === 0) {
    throw new Error("A NF-e não contém nenhum item (<det>) para conferência.");
  }

  const rawDh = firstTagText(ide, "dhEmi") ?? firstTagText(ide, "dEmi");
  const dataEmissao = rawDh ? rawDh.slice(0, 10) : null;

  return {
    chaveAcesso,
    modelo: firstTagText(ide, "mod") ?? "55",
    numero: firstTagText(ide, "nNF") ?? "",
    serie: firstTagText(ide, "serie") ?? "1",
    dataEmissao,
    naturezaOperacao: firstTagText(ide, "natOp"),
    emitente: parseParticipante(emit, "enderEmit"),
    destinatario: dest ? parseParticipante(dest, "enderDest") : null,
    itens,
    valorProdutos: parseNumber(firstTagText(total, "vProd")),
    valorFrete: parseNumber(firstTagText(total, "vFrete")),
    valorDesconto: parseNumber(firstTagText(total, "vDesc")),
    valorTotalNota: parseNumber(firstTagText(total, "vNF")),
    informacoesComplementares: firstTagText(infAdic, "infCpl"),
  };
}

function normalizarTextoMatch(txt: string): string {
  return txt
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function encontrarMelhorItemContrato(
  nfeItem: ItemNfe,
  contratoItens: ItemContratoConferencia[],
): ItemContratoConferencia | null {
  if (contratoItens.length === 0) return null;

  const palavrasNfe = new Set(
    normalizarTextoMatch(nfeItem.descricao)
      .split(" ")
      .filter((w) => w.length >= 3),
  );

  let melhor: ItemContratoConferencia | null = null;
  let melhorScore = 0;

  for (const item of contratoItens) {
    const palavrasContrato = normalizarTextoMatch(item.description)
      .split(" ")
      .filter((w) => w.length >= 3);
    let intersecao = 0;
    for (const p of palavrasContrato) {
      if (palavrasNfe.has(p)) intersecao += 1;
    }
    const uniao = new Set([...palavrasNfe, ...palavrasContrato]).size;
    let score = uniao > 0 ? intersecao / uniao : 0;

    if (Math.abs(nfeItem.valorUnitario - item.unitValue) <= 0.01) {
      score += 0.25;
    }

    if (score > melhorScore) {
      melhorScore = score;
      melhor = item;
    }
  }

  if (melhorScore >= 0.35) return melhor;

  const byLine = contratoItens.find((c) => c.lineNumber === nfeItem.numero);
  return byLine ?? null;
}

export function conferirNfeComContrato(
  nfe: NfeResumo,
  contrato: {
    supplierCnpj?: string | null | undefined;
    itens: ItemContratoConferencia[];
  },
): ResultadoConferenciaNfe {
  const cnpjEsperado = (contrato.supplierCnpj ?? "").replace(/\D/g, "");
  const cnpjEmitido = (nfe.emitente.cnpj ?? "").replace(/\D/g, "");

  let cnpjConferido: boolean | null = null;
  let observacaoCnpj = "CNPJ do fornecedor não informado para comparação.";
  if (cnpjEsperado.length === 14 && cnpjEmitido.length === 14) {
    cnpjConferido = cnpjEsperado === cnpjEmitido;
    observacaoCnpj = cnpjConferido
      ? `CNPJ emitente (${cnpjEmitido}) confere integralmente com o contratado.`
      : `DIVERGÊNCIA DE CNPJ: NF-e emitida por ${cnpjEmitido}, mas o instrumento está vinculado a ${cnpjEsperado}.`;
  }

  const linhas: LinhaConferenciaNfe[] = nfe.itens.map((nfeItem) => {
    const match = encontrarMelhorItemContrato(nfeItem, contrato.itens);
    if (!match) {
      return {
        nfeItem,
        contratoItem: null,
        status: "nao_vinculado",
        observacao: "Item não vinculado automaticamente — conferir com o termo contratual.",
      };
    }

    const diffPreco = Math.abs(nfeItem.valorUnitario - match.unitValue);
    if (diffPreco > 0.01) {
      return {
        nfeItem,
        contratoItem: match,
        status: "divergencia_preco",
        observacao: `Preço unitário da NF-e (R$ ${nfeItem.valorUnitario.toFixed(4)}) diverge do contrato (R$ ${match.unitValue.toFixed(4)}).`,
      };
    }

    if (nfeItem.quantidade > match.availableQuantity + 0.0001) {
      return {
        nfeItem,
        contratoItem: match,
        status: "saldo_insuficiente",
        observacao: `Quantidade da NF-e (${nfeItem.quantidade}) supera o saldo disponível (${match.availableQuantity}).`,
      };
    }

    return {
      nfeItem,
      contratoItem: match,
      status: "conforme",
      observacao: `Conforme item #${match.lineNumber} do contrato (saldo após entrega: ${(match.availableQuantity - nfeItem.quantidade).toFixed(2)} ${match.unit}).`,
    };
  });

  const totalConformes = linhas.filter((l) => l.status === "conforme").length;
  const totalDivergencias = linhas.length - totalConformes;

  return {
    cnpjConferido,
    observacaoCnpj,
    linhas,
    totalConformes,
    totalDivergencias,
    aprovadoAutomaticamente: cnpjConferido !== false && totalDivergencias === 0,
  };
}

export function buildTermoRecebimentoText(params: {
  tenantName: string;
  tipo: "provisorio" | "definitivo";
  contractNumber: string;
  ordemReferencia?: string | undefined;
  fiscalNome: string;
  observacoes?: string | undefined;
  nfe: NfeResumo;
  conferencia: ResultadoConferenciaNfe;
  generatedAt?: Date | undefined;
}): string {
  const agora = params.generatedAt ?? new Date();
  const dataDoc = agora.toLocaleDateString("pt-BR");
  const titulo =
    params.tipo === "definitivo"
      ? "TERMO DE RECEBIMENTO DEFINITIVO"
      : "TERMO DE RECEBIMENTO PROVISÓRIO";
  const fundamento =
    params.tipo === "definitivo"
      ? "Art. 140, inciso I/II, alínea 'b', da Lei Federal nº 14.133/2021"
      : "Art. 140, inciso I/II, alínea 'a', da Lei Federal nº 14.133/2021";

  const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const linhasTexto = params.conferencia.linhas
    .map((l, idx) => {
      const statusTxt =
        l.status === "conforme"
          ? "CONFORME"
          : l.status === "divergencia_preco"
            ? "DIVERGÊNCIA DE PREÇO"
            : l.status === "saldo_insuficiente"
              ? "SALDO INSUFICIENTE"
              : "CONFERIR ITEM";
      return `${idx + 1}. ${l.nfeItem.descricao} | NCM: ${l.nfeItem.ncm ?? "—"} | Qtd: ${l.nfeItem.quantidade} ${l.nfeItem.unidade} | V. Unit.: ${moeda.format(l.nfeItem.valorUnitario)} | V. Total: ${moeda.format(l.nfeItem.valorTotal)} | Situação: ${statusTxt}`;
    })
    .join("\n");

  return [
    params.tenantName.toUpperCase(),
    titulo,
    `Fundamento Legal: ${fundamento}`,
    "",
    `Contrato / Ata de Registro de Preços: ${params.contractNumber}`,
    params.ordemReferencia ? `Ordem de Fornecimento / Empenho: ${params.ordemReferencia}` : "",
    `Data da Conferência: ${dataDoc}`,
    "",
    "1. DADOS DA NOTA FISCAL ELETRÔNICA (NF-e)",
    `Número / Série: ${params.nfe.numero || "—"} / Série ${params.nfe.serie}`,
    `Data de Emissão: ${params.nfe.dataEmissao || "—"}`,
    `Chave de Acesso: ${params.nfe.chaveAcesso || "Não informada"}`,
    `Emitente: ${params.nfe.emitente.nome}${params.nfe.emitente.cnpj ? ` (CNPJ ${params.nfe.emitente.cnpj})` : ""}`,
    `Valor Total da Nota Fiscal: ${moeda.format(params.nfe.valorTotalNota)}`,
    `Verificação de CNPJ: ${params.conferencia.observacaoCnpj}`,
    "",
    "2. CONFERÊNCIA DE ITENS E QUANTITATIVOS",
    linhasTexto,
    "",
    `Resumo da Conferência: ${params.conferencia.totalConformes} item(ns) conforme(s), ${params.conferencia.totalDivergencias} ocorrência(s) apontada(s).`,
    params.observacoes?.trim() ? `Observações do Fiscal: ${params.observacoes.trim()}` : "",
    "",
    "3. ATESTO DO RECEBIMENTO",
    params.tipo === "definitivo"
      ? "Atesto, para os devidos fins de liquidação da despesa pública (art. 63 da Lei nº 4.320/1964 e art. 140 da Lei nº 14.133/2021), que o objeto descrito na NF-e acima identificada foi recebido em caráter DEFINITIVO, atendendo às especificações, quantidades e valores contratados."
      : "Atesto o recebimento em caráter PROVISÓRIO dos itens descritos na NF-e acima identificada, para efeito de posterior verificação de sua conformidade com as especificações contratuais, nos termos do art. 140 da Lei nº 14.133/2021.",
    "",
    `Responsável / Fiscal do Contrato: ${params.fiscalNome || "________________________________________"}`,
    `Data: ${dataDoc}`,
  ]
    .filter((linha, idx, arr) => !(linha === "" && arr[idx - 1] === ""))
    .join("\n");
}
