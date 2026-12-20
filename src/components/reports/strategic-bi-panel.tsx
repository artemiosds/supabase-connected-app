import { useState } from "react";
import { ReportExportActions } from "@/components/reports/report-export-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatarMoeda } from "@/lib/contratacao";
import type { CsvColumn } from "@/lib/csv-export";
import type { StrategicBI } from "@/lib/strategic-bi";

type Row = { category: string; reference: string; indicator: string; value: string; note: string };
const columns: CsvColumn<Row>[] = [
  { header: "Categoria", value: (r) => r.category },
  { header: "Referência", value: (r) => r.reference },
  { header: "Indicador", value: (r) => r.indicator },
  { header: "Valor", value: (r) => r.value },
  { header: "Observação", value: (r) => r.note },
];

const number = (value: number | null) => (value === null ? "Indisponível" : String(value));

export function strategicSummary(bi: StrategicBI): string[] {
  return [
    `Comparação indicativa estimado x contratado: ${bi.comparisonAvailable && bi.comparisons.length ? formatarMoeda(bi.difference) : "Sem base comparável"} (${bi.comparisons.length} processos).`,
    "Diferença não representa economia homologada; verificar escopo e aditivos.",
    `Vigências: ${bi.renewals} até 90 dias; ${bi.overdue} com data final vencida e status vigente.`,
    `Saldo contratual: ${bi.critical} itens críticos/esgotados; ${bi.projected} esgotados ou com projeção até 30 dias.`,
    `Fornecedores com vínculo vigente: ${bi.suppliers.length}. Documentação: ${bi.documentsAvailable ? "consultada" : "indisponível"}. Fiscalização: ${bi.inspectionsAvailable ? "consultada" : "indisponível"}.`,
    "Projeção linear: consumo líquido dos últimos 90 dias, mínimo de 30 dias de cobertura e consumo em dois dias distintos. Não representa estoque físico.",
  ];
}

export function StrategicBIPanel({ bi, tenant }: { bi: StrategicBI; tenant: string }) {
  const [risk, setRisk] = useState("todos");
  const [limit, setLimit] = useState(10);
  const [supplierLimit, setSupplierLimit] = useState(10);
  const [comparisonLimit, setComparisonLimit] = useState(10);
  const forecast = bi.forecast.filter(
    (r) =>
      risk === "todos" ||
      (risk === "projetado" ? r.days !== null && r.days <= 30 : r.level === risk),
  );
  const rows: Row[] = [
    ...strategicSummary(bi).map((value) => ({
      category: "Resumo",
      reference: tenant,
      indicator: "Metodologia e totais",
      value,
      note: "",
    })),
    ...bi.comparisons.map((r) => ({
      category: "Estimativa",
      reference: r.contracts,
      indicator: "Diferença estimado x contratado",
      value: formatarMoeda(r.difference),
      note: `Estimado: ${formatarMoeda(r.estimated)}; contratado: ${formatarMoeda(r.contracted)}`,
    })),
    ...bi.forecast.map((r) => ({
      category: "Saldo",
      reference: r.contract,
      indicator: r.description,
      value: `${r.balance} ${r.unit}`,
      note: `${r.level}; dias projetados: ${r.days ?? "sem histórico suficiente"}`,
    })),
    ...bi.suppliers.map((r) => ({
      category: "Fornecedor",
      reference: r.name,
      indicator: "Contratos vigentes",
      value: formatarMoeda(r.value),
      note: `${r.contracts} contrato(s); documentos vencidos: ${number(r.expired)}; ocorrências abertas: ${number(r.occurrences)}`,
    })),
  ];
  return (
    <section aria-label="Inteligência gerencial avançada" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Inteligência gerencial avançada</h2>
        <ReportExportActions
          title={`Inteligência gerencial — ${tenant}`}
          filename="inteligencia-gerencial"
          columns={columns}
          rows={rows}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          [
            "Diferença estimado x contratado",
            bi.comparisonAvailable && bi.comparisons.length
              ? formatarMoeda(bi.difference)
              : "Sem base comparável",
            `${bi.comparisons.length} processos comparáveis`,
          ],
          ["Vigências em até 90 dias", bi.renewals, `${bi.overdue} com data final vencida`],
          ["Itens críticos ou esgotados", bi.critical, "Até 20% de saldo contratual"],
          ["Esgotamento em até 30 dias", bi.projected, "Estimativa, não estoque físico"],
        ].map(([label, value, note]) => (
          <Card key={label}>
            <CardContent className="space-y-1 p-4">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-xl font-semibold tabular-nums">{value}</p>
              <p className="text-xs text-muted-foreground">{note}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Comparação de estimativas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Processos concluídos com todos os contratos vinculados no recorte. A diferença não é
            economia homologada: conferir escopo, quantidades e aditivos.
          </p>
          {!bi.comparisonAvailable ? (
            <p role="status">Consulta de processos indisponível.</p>
          ) : !bi.comparisons.length ? (
            <p className="text-sm">Nenhum processo comparável no recorte.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left">
                    <th scope="col" className="p-2">
                      Contratos
                    </th>
                    <th scope="col" className="p-2">
                      Estimado
                    </th>
                    <th scope="col" className="p-2">
                      Contratado
                    </th>
                    <th scope="col" className="p-2">
                      Diferença
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bi.comparisons.slice(0, comparisonLimit).map((r) => (
                    <tr key={r.id} className="border-b">
                      <td className="p-2">{r.contracts}</td>
                      <td className="p-2">{formatarMoeda(r.estimated)}</td>
                      <td className="p-2">{formatarMoeda(r.contracted)}</td>
                      <td className="p-2">{formatarMoeda(r.difference)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {bi.comparisons.length > comparisonLimit && (
            <Button variant="outline" size="sm" onClick={() => setComparisonLimit((v) => v + 10)}>
              Exibir mais comparações
            </Button>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Previsão de saldo contratual</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Consumo líquido em até 90 dias. Exige pelo menos 30 dias de cobertura e consumo em dois
            dias distintos. Saldo contratual não representa estoque físico.
          </p>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            Filtrar riscos de saldo
            <select
              className="rounded-md border bg-background p-2"
              value={risk}
              onChange={(e) => {
                setRisk(e.target.value);
                setLimit(10);
              }}
            >
              <option value="todos">Todos</option>
              <option value="esgotado">Esgotado</option>
              <option value="critico">Crítico</option>
              <option value="atencao">Atenção</option>
              <option value="normal">Normal</option>
              <option value="projetado">Até 30 dias</option>
            </select>
          </label>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th scope="col" className="p-2">
                    Contrato / item
                  </th>
                  <th scope="col" className="p-2">
                    Saldo
                  </th>
                  <th scope="col" className="p-2">
                    Nível
                  </th>
                  <th scope="col" className="p-2">
                    Dias estimados
                  </th>
                </tr>
              </thead>
              <tbody>
                {forecast.slice(0, limit).map((r) => (
                  <tr key={r.id} className="border-b">
                    <td className="p-2">
                      {r.contract} — {r.description}
                    </td>
                    <td className="p-2">
                      {r.balance} {r.unit}
                    </td>
                    <td className="p-2">{r.level}</td>
                    <td className="p-2">{r.days ?? "Sem histórico suficiente"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p aria-live="polite" className="text-xs text-muted-foreground">
            Exibindo {Math.min(limit, forecast.length)} de {forecast.length} itens
          </p>
          {forecast.length > limit && (
            <Button variant="outline" size="sm" onClick={() => setLimit((v) => v + 10)}>
              Exibir mais itens
            </Button>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Acompanhamento de fornecedores</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Contratos vigentes, documentos com validade expirada e ocorrências de fiscalização
            abertas. Não é classificação de idoneidade.
          </p>
          {(!bi.documentsAvailable || !bi.inspectionsAvailable) && (
            <p role="status" className="text-sm">
              Uma ou mais fontes complementares estão indisponíveis.
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th scope="col" className="p-2">
                    Fornecedor
                  </th>
                  <th scope="col" className="p-2">
                    Vigentes
                  </th>
                  <th scope="col" className="p-2">
                    Valor
                  </th>
                  <th scope="col" className="p-2">
                    Docs. vencidos
                  </th>
                  <th scope="col" className="p-2">
                    Ocorrências abertas
                  </th>
                </tr>
              </thead>
              <tbody>
                {bi.suppliers.slice(0, supplierLimit).map((r) => (
                  <tr key={r.id} className="border-b">
                    <td className="p-2">{r.name}</td>
                    <td className="p-2">{r.contracts}</td>
                    <td className="p-2">{formatarMoeda(r.value)}</td>
                    <td className="p-2">{number(r.expired)}</td>
                    <td className="p-2">{number(r.occurrences)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            Exibindo {Math.min(supplierLimit, bi.suppliers.length)} de {bi.suppliers.length}{" "}
            fornecedores
          </p>
          {bi.suppliers.length > supplierLimit && (
            <Button variant="outline" size="sm" onClick={() => setSupplierLimit((v) => v + 10)}>
              Exibir mais fornecedores
            </Button>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
