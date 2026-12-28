export const OFFICIAL_LETTER_STATUSES = [
  "issued",
  "sent",
  "awaiting_response",
  "responded",
  "cancelled",
] as const;

export type OfficialLetterStatus = (typeof OFFICIAL_LETTER_STATUSES)[number];

export const OFFICIAL_LETTER_STATUS_LABELS: Record<OfficialLetterStatus, string> = {
  issued: "Emitido",
  sent: "Enviado",
  awaiting_response: "Aguardando resposta",
  responded: "Respondido",
  cancelled: "Cancelado",
};

export const OFFICIAL_LETTER_SECTOR_SUGGESTIONS = [
  "Planejamento",
  "Gabinete",
  "Licitação",
  "Contratos",
  "Financeiro",
  "Atenção Básica",
  "Vigilância em Saúde",
  "Assistência Farmacêutica",
  "CER II",
  "Recursos Humanos",
] as const;

export type OfficialLetterLike = {
  number: number;
  year: number;
  sector_key: string;
  sector_name: string;
  subject: string;
  recipient: string;
  related_reference: string | null;
  status: string;
  issued_at: string;
};

export function isOfficialLetterStatus(value: string): value is OfficialLetterStatus {
  return (OFFICIAL_LETTER_STATUSES as readonly string[]).includes(value);
}

export function officialLetterStatusLabel(status: string): string {
  return isOfficialLetterStatus(status) ? OFFICIAL_LETTER_STATUS_LABELS[status] : status;
}

export function formatOfficialLetterNumber(number: number, year: number): string {
  return `${String(number).padStart(3, "0")}/${year}`;
}

export function formatOfficialLetterReference(
  letter: Pick<OfficialLetterLike, "number" | "year" | "sector_name">,
): string {
  return `${formatOfficialLetterNumber(letter.number, letter.year)} – ${letter.sector_name}/SEMSA`;
}

export function normalizeOfficialLetterText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
}

export function filterOfficialLetters<T extends OfficialLetterLike>(
  letters: readonly T[],
  filters: { year: number; sectorKey: string; status: string; search: string },
): T[] {
  const search = normalizeOfficialLetterText(filters.search);
  return letters.filter((letter) => {
    if (letter.year !== filters.year) return false;
    if (filters.sectorKey !== "todos" && letter.sector_key !== filters.sectorKey) return false;
    if (filters.status !== "todos" && letter.status !== filters.status) return false;
    if (!search) return true;
    const haystack = normalizeOfficialLetterText(
      [
        formatOfficialLetterNumber(letter.number, letter.year),
        letter.sector_name,
        letter.subject,
        letter.recipient,
        letter.related_reference ?? "",
        officialLetterStatusLabel(letter.status),
      ].join(" "),
    );
    return search.split("-").every((term) => haystack.includes(term));
  });
}

export function findRecentOfficialLetterDuplicate<T extends OfficialLetterLike>(
  letters: readonly T[],
  candidate: { sectorName: string; subject: string; recipient: string },
  now = new Date(),
): T | null {
  const sectorKey = normalizeOfficialLetterText(candidate.sectorName);
  const subject = normalizeOfficialLetterText(candidate.subject);
  const recipient = normalizeOfficialLetterText(candidate.recipient);
  if (!sectorKey || !subject || !recipient) return null;

  const thirtyDaysAgo = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  return (
    letters.find(
      (letter) =>
        letter.sector_key === sectorKey &&
        letter.status !== "cancelled" &&
        normalizeOfficialLetterText(letter.subject) === subject &&
        normalizeOfficialLetterText(letter.recipient) === recipient &&
        new Date(letter.issued_at).getTime() >= thirtyDaysAgo,
    ) ?? null
  );
}

export function nextOfficialLetterActions(status: string): OfficialLetterStatus[] {
  switch (status) {
    case "issued":
      return ["sent", "awaiting_response", "cancelled"];
    case "sent":
      return ["awaiting_response", "responded", "cancelled"];
    case "awaiting_response":
      return ["responded", "cancelled"];
    default:
      return [];
  }
}
