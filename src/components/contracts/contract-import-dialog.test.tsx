import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractImportDialog } from "./contract-import-dialog";

const { estado } = vi.hoisted(() => ({
  estado: {
    inserts: [] as Array<Record<string, unknown>>,
    empenhos: [] as Array<Record<string, unknown>>,
    lotes: [] as Array<Record<string, unknown>>,
    loteFinalizado: null as Record<string, unknown> | null,
    batchMissing: false,
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    from: (tabela: string) => ({
      insert: (payload: Record<string, unknown>) => {
        if (tabela === "contracts") estado.inserts.push(payload);
        return {
          select: () => ({
            single: async () => ({ data: { id: "ct-novo" }, error: null }),
          }),
        };
      },
      update: () => ({
        eq: () => ({
          eq: () => ({
            select: () => ({
              maybeSingle: async () => ({ data: { id: "ct-1" }, error: null }),
            }),
          }),
        }),
      }),
    }),
  },
  createContractImportBatch: async (row: Record<string, unknown>) => {
    if (estado.batchMissing) {
      return {
        data: null,
        error: { code: "PGRST205", message: "Could not find the table contract_import_batches" },
      };
    }
    estado.lotes.push(row);
    return { data: { id: "lote-1" }, error: null };
  },
  finishContractImportBatch: async (
    _id: string,
    _tenant: string,
    patch: Record<string, unknown>,
  ) => {
    estado.loteFinalizado = patch;
    return { error: null };
  },
  listContractImportBatches: async () =>
    estado.batchMissing
      ? {
          data: null,
          error: { code: "PGRST205", message: "Could not find the table contract_import_batches" },
        }
      : { data: [], error: null },
  listContractImportMappings: async () =>
    estado.batchMissing
      ? {
          data: null,
          error: { code: "PGRST205", message: "Could not find the table contract_import_mappings" },
        }
      : { data: [], error: null },
  saveContractImportMapping: async () => ({ error: null }),
  registerImportedCommitment: async (args: Record<string, unknown>) => {
    estado.empenhos.push(args);
    return { error: null };
  },
}));

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (!Element.prototype.hasPointerCapture) Element.prototype.hasPointerCapture = () => false;
  if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = () => {};
  if (!Element.prototype.releasePointerCapture) Element.prototype.releasePointerCapture = () => {};
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  estado.inserts = [];
  estado.empenhos = [];
  estado.lotes = [];
  estado.loteFinalizado = null;
  estado.batchMissing = false;
});

const CSV = [
  "Contrato;Objeto;CNPJ;Valor total;Início;Vencimento;Número do empenho;Valor do empenho;Data do empenho",
  "020/2026;Limpeza predial;04.252.011/0001-10;80.000,00;01/02/2026;31/01/2027;2026NE000777;10.000,00;10/02/2026",
  "021/2026;Objeto válido;11.222.333/0001-00;10.000,00;01/02/2026;31/01/2027;;;",
].join("\n");

function renderDialog(
  capabilities = { contractsCreate: true, contractsUpdate: true, commitmentsCreate: true },
) {
  const onImported = vi.fn(async () => {});
  render(
    <ContractImportDialog
      open
      onClose={() => {}}
      tenantId="tenant-1"
      userId="user-1"
      contracts={[]}
      suppliers={[
        {
          id: "sup-b",
          legal_name: "Beta Serviços LTDA",
          trade_name: null,
          cnpj: "04252011000110",
          city: null,
        },
      ]}
      commitments={[]}
      capabilities={capabilities}
      showTestData={false}
      onImported={onImported}
    />,
  );
  return { onImported };
}

async function uploadCsv() {
  const input = screen.getByLabelText("Arquivo CSV ou XLSX para importar");
  const file = new File([CSV], "contratos.csv", { type: "text/csv" });
  fireEvent.change(input, { target: { files: [file] } });
  await screen.findByText(/Conferência antes de gravar/);
}

describe("diálogo de importação assistida", () => {
  it("confere, grava a linha válida com origem/lote e deixa o erro em quarentena", async () => {
    const { onImported } = renderDialog();
    await uploadCsv();

    expect(await screen.findByText(/CNPJ inválido/)).toBeTruthy();
    expect(screen.getByText(/1 em quarentena/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Gravar 1 linha/ }));
    await screen.findByText(/Resultado/);

    expect(estado.lotes).toHaveLength(1);
    expect(estado.inserts).toHaveLength(1);
    expect(estado.inserts[0]).toMatchObject({
      number: "020/2026",
      origin: "importacao",
      import_batch_id: "lote-1",
      supplier_id: "sup-b",
    });
    expect(estado.empenhos).toHaveLength(1);
    expect(estado.empenhos[0]).toMatchObject({
      p_contract_id: "ct-novo",
      p_number: "2026NE000777",
      p_import_batch_id: "lote-1",
    });
    expect(estado.loteFinalizado).toMatchObject({
      imported_contracts: 1,
      imported_commitments: 1,
      failed_rows: 1,
    });
    expect(onImported).toHaveBeenCalled();
  });

  it("sem commitments:create bloqueia a gravação de empenhos na UI", async () => {
    renderDialog({ contractsCreate: true, contractsUpdate: true, commitmentsCreate: false });
    await uploadCsv();
    expect(await screen.findByText(/não tem commitments:create/)).toBeTruthy();
    const button = screen.getByRole("button", { name: /Gravar 1 linha/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(estado.inserts).toHaveLength(0);
  });

  it("sem a migration do lote, importa degradado e avisa", async () => {
    estado.batchMissing = true;
    renderDialog();
    expect(await screen.findByText(/aguardando migration da Fase 4/)).toBeTruthy();
    await uploadCsv();
    fireEvent.click(screen.getByRole("button", { name: /Gravar 1 linha/ }));
    await waitFor(() => expect(estado.inserts).toHaveLength(1));
    expect(await screen.findByText(/Lote não registrado no banco/)).toBeTruthy();
  });
});
