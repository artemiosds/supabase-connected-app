import { useState } from "react";
import { Building2, CalendarDays, DollarSign, Landmark, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { filtrarBancosOficiais, listarBancosOficiais, type BancoBrasil } from "@/lib/brazil-banks";
import { adicionarDiasUteis, carregarConjuntoFeriados } from "@/lib/business-days";
import { dataHojeLocalISO, formatarData } from "@/lib/contratacao";
import {
  consultarBcbPtax,
  consultarIbgeCnae,
  type BcbPtaxCotacao,
  type IbgeCnaeDetalhe,
} from "@/lib/public-intelligence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PublicUtilitiesTab({ tenantId }: { tenantId: string }) {
  const [loadingPtax, setLoadingPtax] = useState(false);
  const [ptaxList, setPtaxList] = useState<BcbPtaxCotacao[] | null>(null);

  const [cnaeInput, setCnaeInput] = useState("");
  const [loadingCnae, setLoadingCnae] = useState(false);
  const [cnaeDetalhe, setCnaeDetalhe] = useState<IbgeCnaeDetalhe | null>(null);

  const [dataBasePrazo, setDataBasePrazo] = useState(() => dataHojeLocalISO());
  const [diasUteisPrazo, setDiasUteisPrazo] = useState("5");
  const [loadingPrazo, setLoadingPrazo] = useState(false);
  const [dataFinalPrazo, setDataFinalPrazo] = useState<string | null>(null);

  const [bancoQuery, setBancoQuery] = useState("");
  const [loadingBancos, setLoadingBancos] = useState(false);
  const [bancos, setBancos] = useState<BancoBrasil[]>([]);

  async function buscarPtax() {
    setLoadingPtax(true);
    try {
      const res = await consultarBcbPtax({ tenantId });
      setPtaxList(res.cotacoes);
      if (res.cotacoes.length === 0) {
        toast.info("Sem cotações PTAX retornadas nos últimos dias.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao consultar dólar PTAX.");
    } finally {
      setLoadingPtax(false);
    }
  }

  async function buscarCnae() {
    setLoadingCnae(true);
    try {
      const res = await consultarIbgeCnae({ tenantId, cnae: cnaeInput });
      setCnaeDetalhe(res);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao consultar CNAE no IBGE.");
    } finally {
      setLoadingCnae(false);
    }
  }

  async function calcularPrazoLegal() {
    const dias = Number(diasUteisPrazo);
    if (!Number.isInteger(dias) || dias < 1 || dias > 365) {
      toast.error("Informe entre 1 e 365 dias úteis.");
      return;
    }
    setLoadingPrazo(true);
    try {
      const ano = Number(dataBasePrazo.slice(0, 4)) || new Date().getFullYear();
      const feriados = await carregarConjuntoFeriados(ano);
      setDataFinalPrazo(adicionarDiasUteis(dataBasePrazo, dias, feriados));
    } finally {
      setLoadingPrazo(false);
    }
  }

  async function buscarBancos() {
    setLoadingBancos(true);
    try {
      const { bancos: all } = await listarBancosOficiais();
      setBancos(filtrarBancosOficiais(all, bancoQuery));
    } finally {
      setLoadingBancos(false);
    }
  }

  return (
    <div className="space-y-3 text-xs">
      <div className="grid gap-3 sm:grid-cols-2">
        {/* Dólar PTAX Banco Central */}
        <div className="space-y-2 rounded-md border p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold">
              <DollarSign className="h-4 w-4 text-primary" aria-hidden />
              Dólar PTAX Oficial (Banco Central Olinda)
            </span>
            <Button
              type="button"
              size="sm"
              disabled={loadingPtax}
              onClick={() => void buscarPtax()}
            >
              {loadingPtax ? (
                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
              ) : (
                <Search className="mr-1 h-3 w-3" />
              )}
              Consultar Hoje
            </Button>
          </div>
          {ptaxList && ptaxList[0] && (
            <div className="rounded bg-muted/40 p-2">
              <p>
                Compra: <strong>R$ {ptaxList[0].compra?.toFixed(4) ?? "—"}</strong> · Venda:{" "}
                <strong>R$ {ptaxList[0].venda?.toFixed(4) ?? "—"}</strong>
              </p>
              <p className="text-[10px] text-muted-foreground">
                Fechamento BCB: {ptaxList[0].dataHora}
              </p>
            </div>
          )}
        </div>

        {/* Calculadora Dias Úteis c/ Feriados */}
        <div className="space-y-2 rounded-md border p-3">
          <span className="flex items-center gap-1.5 font-semibold">
            <CalendarDays className="h-4 w-4 text-primary" aria-hidden />
            Prazos Legais (Dias Úteis + Feriados Nacionais)
          </span>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <Label htmlFor="prazo-base" className="text-[10px]">
                Data inicial
              </Label>
              <Input
                id="prazo-base"
                type="date"
                value={dataBasePrazo}
                onChange={(e) => setDataBasePrazo(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="w-20">
              <Label htmlFor="prazo-dias" className="text-[10px]">
                Dias úteis
              </Label>
              <Input
                id="prazo-dias"
                type="number"
                min={1}
                max={365}
                value={diasUteisPrazo}
                onChange={(e) => setDiasUteisPrazo(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <Button
              type="button"
              size="sm"
              disabled={loadingPrazo}
              onClick={() => void calcularPrazoLegal()}
            >
              {loadingPrazo && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
              Calcular
            </Button>
          </div>
          {dataFinalPrazo && (
            <p className="rounded bg-muted/40 px-2 py-1">
              Vencimento legal descontando sáb/dom e feriados nacionais:{" "}
              <strong>{formatarData(dataFinalPrazo)}</strong>
            </p>
          )}
        </div>
      </div>

      {/* Consulta IBGE CNAE Subclasse */}
      <div className="space-y-2 rounded-md border p-3">
        <span className="flex items-center gap-1.5 font-semibold">
          <Building2 className="h-4 w-4 text-primary" aria-hidden />
          IBGE CNAE Subclasse Oficial (Verificar ramo de atividade do fornecedor)
        </span>
        <div className="flex flex-wrap gap-2">
          <Input
            value={cnaeInput}
            onChange={(e) => setCnaeInput(e.target.value)}
            placeholder="Informe 7 dígitos do CNAE (ex.: 4751201 ou 47.71-7-01)"
            className="h-8 max-w-sm text-xs font-mono"
          />
          <Button type="button" size="sm" disabled={loadingCnae} onClick={() => void buscarCnae()}>
            {loadingCnae ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="mr-1.5 h-3.5 w-3.5" />
            )}
            Detalhar CNAE
          </Button>
        </div>
        {cnaeDetalhe && (
          <div className="space-y-1.5 rounded bg-muted/25 p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">CNAE {cnaeDetalhe.id}</Badge>
              {cnaeDetalhe.secao && <Badge variant="outline">Seção {cnaeDetalhe.secao}</Badge>}
            </div>
            <p className="font-semibold">{cnaeDetalhe.descricao}</p>
            {cnaeDetalhe.atividades.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-muted-foreground">
                {cnaeDetalhe.atividades.slice(0, 6).map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Bancos COMPE / ISPB */}
      <div className="space-y-2 rounded-md border p-3">
        <span className="flex items-center gap-1.5 font-semibold">
          <Landmark className="h-4 w-4 text-primary" aria-hidden />
          Tabela Oficial de Bancos (COMPE / ISPB — BrasilAPI)
        </span>
        <div className="flex flex-wrap gap-2">
          <Input
            value={bancoQuery}
            onChange={(e) => setBancoQuery(e.target.value)}
            placeholder="Código COMPE (ex: 001, 104, 237), nome do banco ou ISPB..."
            className="h-8 max-w-sm text-xs"
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={loadingBancos}
            onClick={() => void buscarBancos()}
          >
            {loadingBancos ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="mr-1.5 h-3.5 w-3.5" />
            )}
            Buscar Bancos
          </Button>
        </div>
        {bancos.length > 0 && (
          <div className="max-h-36 overflow-auto rounded border bg-background">
            <table className="w-full text-left text-[11px]">
              <thead className="border-b bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="p-1.5">Código</th>
                  <th className="p-1.5">ISPB</th>
                  <th className="p-1.5">Instituição Financeira</th>
                </tr>
              </thead>
              <tbody>
                {bancos.map((b, i) => (
                  <tr key={`${b.ispb}-${i}`} className="border-b last:border-b-0">
                    <td className="p-1.5 font-mono font-semibold">
                      {b.code !== null ? String(b.code).padStart(3, "0") : "—"}
                    </td>
                    <td className="p-1.5 font-mono text-muted-foreground">{b.ispb || "—"}</td>
                    <td className="p-1.5">{b.fullName || b.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
