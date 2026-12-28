import { describe, expect, it } from "vitest";
import {
  filterOfficialLetters,
  findRecentOfficialLetterDuplicate,
  formatOfficialLetterNumber,
  formatOfficialLetterReference,
  nextOfficialLetterActions,
  normalizeOfficialLetterText,
  officialLetterStatusLabel,
  type OfficialLetterLike,
} from "./official-letters";

const letters: OfficialLetterLike[] = [
  {
    number: 1,
    year: 2027,
    sector_key: "planejamento",
    sector_name: "Planejamento",
    subject: "Solicitação de documentos",
    recipient: "Fornecedor Alfa",
    related_reference: "Contrato 010/2026",
    status: "awaiting_response",
    issued_at: "2027-01-04T12:00:00.000Z",
  },
  {
    number: 2,
    year: 2027,
    sector_key: "gabinete",
    sector_name: "Gabinete",
    subject: "Convocação de reunião",
    recipient: "Comissão",
    related_reference: null,
    status: "cancelled",
    issued_at: "2027-01-05T12:00:00.000Z",
  },
  {
    number: 9,
    year: 2026,
    sector_key: "planejamento",
    sector_name: "Planejamento",
    subject: "Resposta antiga",
    recipient: "Gabinete",
    related_reference: null,
    status: "responded",
    issued_at: "2026-12-20T12:00:00.000Z",
  },
];

describe("official letters helpers", () => {
  it("formats numbers with annual padding and sector reference", () => {
    expect(formatOfficialLetterNumber(7, 2027)).toBe("007/2027");
    expect(formatOfficialLetterNumber(1234, 2027)).toBe("1234/2027");
    expect(formatOfficialLetterReference(letters[0]!)).toBe("001/2027 – Planejamento/SEMSA");
  });

  it("normalizes accents, case and spacing like the database sector key", () => {
    expect(normalizeOfficialLetterText("  Atenção   Básica ")).toBe("atencao-basica");
    expect(normalizeOfficialLetterText("PLANEJAMENTO")).toBe("planejamento");
  });

  it("filters by year, sector, status and accent-insensitive search", () => {
    expect(
      filterOfficialLetters(letters, {
        year: 2027,
        sectorKey: "planejamento",
        status: "awaiting_response",
        search: "solicitacao alfa",
      }),
    ).toEqual([letters[0]]);
    expect(
      filterOfficialLetters(letters, {
        year: 2027,
        sectorKey: "todos",
        status: "todos",
        search: "002/2027",
      }),
    ).toEqual([letters[1]]);
  });

  it("warns only for a recent non-cancelled duplicate in the same sector", () => {
    expect(
      findRecentOfficialLetterDuplicate(
        letters,
        {
          sectorName: " PLANEJAMENTO ",
          subject: "solicitacao de documentos",
          recipient: "fornecedor alfa",
        },
        new Date("2027-01-20T12:00:00.000Z"),
      ),
    ).toBe(letters[0]);

    expect(
      findRecentOfficialLetterDuplicate(
        letters,
        {
          sectorName: "Gabinete",
          subject: "Convocação de reunião",
          recipient: "Comissão",
        },
        new Date("2027-01-20T12:00:00.000Z"),
      ),
    ).toBeNull();
  });

  it("exposes only valid next actions and Portuguese labels", () => {
    expect(nextOfficialLetterActions("issued")).toEqual(["sent", "awaiting_response", "cancelled"]);
    expect(nextOfficialLetterActions("responded")).toEqual([]);
    expect(officialLetterStatusLabel("awaiting_response")).toBe("Aguardando resposta");
  });
});
