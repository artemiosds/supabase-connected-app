// =============================================================================
// inscricao-estadual.ts — Validador Oficial de Inscrição Estadual (SINTEGRA/CONFAZ)
// Suporte às 27 Unidades Federativas do Brasil — Primus Gestão
// =============================================================================

export const UFS_BRASIL = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
] as const;

export type UfBrasil = (typeof UFS_BRASIL)[number];

const UFS_SET = new Set<string>(UFS_BRASIL);

export function limparInscricaoEstadual(valor: string): string {
  return valor.toUpperCase().replace(/[^0-9P]/g, "");
}

export function formatarInscricaoEstadual(valor: string, uf: string): string {
  const upper = valor.trim().toUpperCase();
  if (upper === "ISENTO") return "ISENTO";

  const limpo = limparInscricaoEstadual(valor);
  const ufNorm = uf.trim().toUpperCase();
  const digits = limpo.replace(/\D/g, "");

  switch (ufNorm) {
    case "SP":
      if (limpo.startsWith("P") && limpo.length === 13) {
        return `${limpo.slice(0, 1)}-${limpo.slice(1, 9)}.${limpo.slice(9, 10)}/${limpo.slice(10, 13)}`;
      }
      if (digits.length === 12) {
        return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}.${digits.slice(9, 12)}`;
      }
      return limpo;
    case "RJ":
      return digits.length === 8
        ? `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 7)}-${digits.slice(7, 8)}`
        : digits;
    case "MG":
      return digits.length === 13
        ? `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}/${digits.slice(9, 13)}`
        : digits;
    case "RS":
      return digits.length === 10 ? `${digits.slice(0, 3)}/${digits.slice(3, 10)}` : digits;
    case "PR":
      return digits.length === 10
        ? `${digits.slice(0, 3)}.${digits.slice(3, 8)}-${digits.slice(8, 10)}`
        : digits;
    case "DF":
      return digits.length === 13
        ? `${digits.slice(0, 11)}-${digits.slice(11, 13)}`
        : digits;
    case "BA":
      return digits.length === 8
        ? `${digits.slice(0, 6)}-${digits.slice(6, 8)}`
        : digits.length === 9
          ? `${digits.slice(0, 7)}-${digits.slice(7, 9)}`
          : digits;
    default:
      if (digits.length === 9) {
        return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}-${digits.slice(8, 9)}`;
      }
      return limpo;
  }
}

function somaPonderada(digits: string, weights: number[]): number {
  let soma = 0;
  for (let i = 0; i < weights.length; i += 1) {
    soma += Number(digits[i]) * weights[i]!;
  }
  return soma;
}

function mod11Basico(digits: string, weights: number[]): number {
  const r = somaPonderada(digits, weights) % 11;
  return r <= 1 ? 0 : 11 - r;
}

function validarSP(ie: string): boolean {
  if (/^P\d{12}$/.test(ie)) {
    const corpo = ie.slice(1, 9);
    const dv1 = somaPonderada(corpo, [1, 3, 4, 5, 6, 7, 8, 10]) % 11;
    const dv1Final = dv1 >= 10 ? dv1 % 10 : dv1;
    return Number(ie[9]) === dv1Final;
  }
  if (!/^\d{12}$/.test(ie)) return false;

  const dv1Raw = somaPonderada(ie.slice(0, 8), [1, 3, 4, 5, 6, 7, 8, 10]) % 11;
  const dv1 = dv1Raw % 10;
  if (Number(ie[8]) !== dv1) return false;

  const dv2Raw = somaPonderada(ie.slice(0, 11), [3, 2, 10, 9, 8, 7, 6, 5, 4, 3, 2]) % 11;
  const dv2 = dv2Raw % 10;
  return Number(ie[11]) === dv2;
}

function validarRJ(ie: string): boolean {
  if (!/^\d{8}$/.test(ie)) return false;
  const dv = mod11Basico(ie.slice(0, 7), [2, 7, 6, 5, 4, 3, 2]);
  return Number(ie[7]) === dv;
}

function validarMG(ie: string): boolean {
  if (!/^\d{13}$/.test(ie)) return false;
  const base12 = `${ie.slice(0, 3)}0${ie.slice(3, 11)}`;
  let somaAlgarismos = 0;
  for (let i = 0; i < base12.length; i += 1) {
    const prod = Number(base12[i]) * (i % 2 === 0 ? 1 : 2);
    somaAlgarismos += Math.floor(prod / 10) + (prod % 10);
  }
  const dezenaSuperior = Math.ceil(somaAlgarismos / 10) * 10;
  const dv1 = dezenaSuperior - somaAlgarismos;
  if (Number(ie[11]) !== dv1) return false;

  const dv2 = mod11Basico(ie.slice(0, 12), [3, 2, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(ie[12]) === dv2;
}

function validarRS(ie: string): boolean {
  if (!/^\d{10}$/.test(ie)) return false;
  const r = somaPonderada(ie.slice(0, 9), [2, 9, 8, 7, 6, 5, 4, 3, 2]) % 11;
  const dv = 11 - r >= 10 ? 0 : 11 - r;
  return Number(ie[9]) === dv;
}

function validarPR(ie: string): boolean {
  if (!/^\d{10}$/.test(ie)) return false;
  const r1 = somaPonderada(ie.slice(0, 8), [3, 2, 7, 6, 5, 4, 3, 2]) % 11;
  const dv1 = 11 - r1 >= 10 ? 0 : 11 - r1;
  if (Number(ie[8]) !== dv1) return false;

  const r2 = somaPonderada(ie.slice(0, 9), [4, 3, 2, 7, 6, 5, 4, 3, 2]) % 11;
  const dv2 = 11 - r2 >= 10 ? 0 : 11 - r2;
  return Number(ie[9]) === dv2;
}

function validarBA(ie: string): boolean {
  if (!/^\d{8,9}$/.test(ie)) return false;
  const len = ie.length;
  const corpo = ie.slice(0, len - 2);
  const digitoMod = len === 8 ? Number(ie[0]) : Number(ie[1]);
  const mod = [0, 1, 2, 3, 4, 5, 8].includes(digitoMod) ? 10 : 11;

  const weights2 = len === 8 ? [7, 6, 5, 4, 3, 2] : [8, 7, 6, 5, 4, 3, 2];
  const r2 = somaPonderada(corpo, weights2) % mod;
  const dv2 = r2 === 0 || (mod === 11 && r2 === 1) ? 0 : mod - r2;
  if (Number(ie[len - 1]) !== dv2) return false;

  const weights1 = len === 8 ? [8, 7, 6, 5, 4, 3, 2] : [9, 8, 7, 6, 5, 4, 3, 2];
  const r1 = somaPonderada(`${corpo}${dv2}`, weights1) % mod;
  const dv1 = r1 === 0 || (mod === 11 && r1 === 1) ? 0 : mod - r1;
  return Number(ie[len - 2]) === dv1;
}

function validarDF(ie: string): boolean {
  if (!/^\d{13}$/.test(ie) || !ie.startsWith("07")) return false;
  const r1 = somaPonderada(ie.slice(0, 11), [4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) % 11;
  const dv1 = 11 - r1 >= 10 ? 0 : 11 - r1;
  if (Number(ie[11]) !== dv1) return false;

  const r2 = somaPonderada(ie.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) % 11;
  const dv2 = 11 - r2 >= 10 ? 0 : 11 - r2;
  return Number(ie[12]) === dv2;
}

function validarAC(ie: string): boolean {
  if (!/^01\d{11}$/.test(ie)) return false;
  const dv1 = mod11Basico(ie.slice(0, 11), [4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  if (Number(ie[11]) !== dv1) return false;
  const dv2 = mod11Basico(ie.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(ie[12]) === dv2;
}

function validarAL(ie: string): boolean {
  if (!/^24\d{7}$/.test(ie)) return false;
  const p = somaPonderada(ie.slice(0, 8), [9, 8, 7, 6, 5, 4, 3, 2]) * 10;
  const r = p - Math.floor(p / 11) * 11;
  const dv = r === 10 ? 0 : r;
  return Number(ie[8]) === dv;
}

function validarAP(ie: string): boolean {
  if (!/^03\d{7}$/.test(ie)) return false;
  const num = Number(ie.slice(0, 8));
  let p = 0;
  let d = 0;
  if (num >= 3000001 && num <= 3017000) {
    p = 5;
    d = 0;
  } else if (num >= 3017001 && num <= 3019022) {
    p = 9;
    d = 1;
  }
  const r = (p + somaPonderada(ie.slice(0, 8), [9, 8, 7, 6, 5, 4, 3, 2])) % 11;
  const raw = 11 - r;
  const dv = raw === 10 ? 0 : raw === 11 ? d : raw;
  return Number(ie[8]) === dv;
}

function validarAM(ie: string): boolean {
  if (!/^\d{9}$/.test(ie)) return false;
  const soma = somaPonderada(ie.slice(0, 8), [9, 8, 7, 6, 5, 4, 3, 2]);
  const dv = soma < 11 ? 11 - soma : soma % 11 <= 1 ? 0 : 11 - (soma % 11);
  return Number(ie[8]) === dv;
}

function validarMod11NoveDigitos(ie: string, prefixo?: string): boolean {
  if (!/^\d{9}$/.test(ie)) return false;
  if (prefixo && !ie.startsWith(prefixo)) return false;
  const dv = mod11Basico(ie.slice(0, 8), [9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(ie[8]) === dv;
}

function validarGO(ie: string): boolean {
  if (!/^\d{9}$/.test(ie)) return false;
  const prefix = Number(ie.slice(0, 2));
  if (![10, 11].includes(prefix) && (prefix < 20 || prefix > 29)) return false;
  const r = somaPonderada(ie.slice(0, 8), [9, 8, 7, 6, 5, 4, 3, 2]) % 11;
  const num = Number(ie.slice(0, 8));
  let dv: number;
  if (r === 0) dv = 0;
  else if (r === 1) dv = num >= 10103105 && num <= 10119997 ? 1 : 0;
  else dv = 11 - r;
  return Number(ie[8]) === dv;
}

function validarMT(ie: string): boolean {
  if (!/^\d{11}$/.test(ie)) return false;
  const dv = mod11Basico(ie.slice(0, 10), [3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(ie[10]) === dv;
}

function validarMS(ie: string): boolean {
  if (!/^28\d{7}$/.test(ie)) return false;
  const dv = mod11Basico(ie.slice(0, 8), [9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(ie[8]) === dv;
}

function validarPE(ie: string): boolean {
  if (/^\d{9}$/.test(ie)) {
    const dv1 = mod11Basico(ie.slice(0, 7), [8, 7, 6, 5, 4, 3, 2]);
    if (Number(ie[7]) !== dv1) return false;
    const dv2 = mod11Basico(ie.slice(0, 8), [9, 8, 7, 6, 5, 4, 3, 2]);
    return Number(ie[8]) === dv2;
  }
  if (/^\d{14}$/.test(ie)) {
    const r = somaPonderada(ie.slice(0, 13), [5, 4, 3, 2, 1, 9, 8, 7, 6, 5, 4, 3, 2]) % 11;
    const dv = 11 - r > 9 ? 11 - r - 10 : 11 - r;
    return Number(ie[13]) === dv;
  }
  return false;
}

function validarRN(ie: string): boolean {
  if (!/^20\d{7,8}$/.test(ie)) return false;
  const weights = ie.length === 9 ? [9, 8, 7, 6, 5, 4, 3, 2] : [10, 9, 8, 7, 6, 5, 4, 3, 2];
  const r = (somaPonderada(ie.slice(0, ie.length - 1), weights) * 10) % 11;
  const dv = r === 10 ? 0 : r;
  return Number(ie[ie.length - 1]) === dv;
}

function validarRO(ie: string): boolean {
  if (/^\d{14}$/.test(ie)) {
    const r = somaPonderada(ie.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) % 11;
    const raw = 11 - r;
    const dv = raw >= 10 ? raw - 10 : raw;
    return Number(ie[13]) === dv;
  }
  if (/^\d{9}$/.test(ie)) {
    const r = somaPonderada(ie.slice(3, 8), [6, 5, 4, 3, 2]) % 11;
    const raw = 11 - r;
    const dv = raw >= 10 ? raw - 10 : raw;
    return Number(ie[8]) === dv;
  }
  return false;
}

function validarRR(ie: string): boolean {
  if (!/^24\d{7}$/.test(ie)) return false;
  const dv = somaPonderada(ie.slice(0, 8), [1, 2, 3, 4, 5, 6, 7, 8]) % 9;
  return Number(ie[8]) === dv;
}

function validarTO(ie: string): boolean {
  if (/^\d{11}$/.test(ie)) {
    const cat = ie.slice(2, 4);
    if (!["01", "02", "03", "99"].includes(cat)) return false;
    const corpo = `${ie.slice(0, 2)}${ie.slice(4, 10)}`;
    const dv = mod11Basico(corpo, [9, 8, 7, 6, 5, 4, 3, 2]);
    return Number(ie[10]) === dv;
  }
  if (/^\d{9}$/.test(ie)) {
    return validarMod11NoveDigitos(ie);
  }
  return false;
}

export function validarInscricaoEstadual(
  ie: string,
  uf: string,
): { valido: boolean; mensagem?: string } {
  const ieTrimmed = ie.trim();
  if (!ieTrimmed) {
    return { valido: false, mensagem: "Informe a Inscrição Estadual ou ISENTO." };
  }

  if (ieTrimmed.toUpperCase() === "ISENTO") {
    return { valido: true };
  }

  const ufNorm = uf.trim().toUpperCase();
  if (!ufNorm || !UFS_SET.has(ufNorm)) {
    return { valido: false, mensagem: "Selecione uma UF brasileira válida." };
  }

  const limpo = limparInscricaoEstadual(ieTrimmed);
  let valido = false;

  switch (ufNorm as UfBrasil) {
    case "SP":
      valido = validarSP(limpo);
      break;
    case "RJ":
      valido = validarRJ(limpo);
      break;
    case "MG":
      valido = validarMG(limpo);
      break;
    case "RS":
      valido = validarRS(limpo);
      break;
    case "PR":
      valido = validarPR(limpo);
      break;
    case "BA":
      valido = validarBA(limpo);
      break;
    case "DF":
      valido = validarDF(limpo);
      break;
    case "AC":
      valido = validarAC(limpo);
      break;
    case "AL":
      valido = validarAL(limpo);
      break;
    case "AP":
      valido = validarAP(limpo);
      break;
    case "AM":
      valido = validarAM(limpo);
      break;
    case "CE":
    case "ES":
    case "PB":
    case "PI":
    case "SC":
    case "SE":
      valido = validarMod11NoveDigitos(limpo);
      break;
    case "MA":
      valido = validarMod11NoveDigitos(limpo, "12");
      break;
    case "PA":
      valido = validarMod11NoveDigitos(limpo, "15");
      break;
    case "GO":
      valido = validarGO(limpo);
      break;
    case "MT":
      valido = validarMT(limpo);
      break;
    case "MS":
      valido = validarMS(limpo);
      break;
    case "PE":
      valido = validarPE(limpo);
      break;
    case "RN":
      valido = validarRN(limpo);
      break;
    case "RO":
      valido = validarRO(limpo);
      break;
    case "RR":
      valido = validarRR(limpo);
      break;
    case "TO":
      valido = validarTO(limpo);
      break;
  }

  return valido
    ? { valido: true }
    : { valido: false, mensagem: "Inscrição Estadual inválida para a UF selecionada." };
}
