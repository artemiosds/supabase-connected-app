import { useEffect, useState } from "react";
import { ExternalLink, Landmark, Loader2, Search, Wallet } from "lucide-react";
import { toast } from "sonner";
import { db } from "@/lib/db";
import { formatarCnpj } from "@/lib/cnpj";
import { formatarMoeda } from "@/lib/contratacao";
import {
  consultarSiconfiFiscal,
  consultarTransferegovEspecial,
  type SiconfiFiscalResult,
  type TransferegovPlanoItem,
} from "@/lib/public-intelligence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PublicFiscalTransfersTab({ tenantId }: { tenantId: string }) {
  const [codIbge, setCodIbge] = useState("");
  const [municipio, setMunicipio] = useState("");
  const [uf, setUf] = useState("");
  const [exercicio, setExercicio] = useState(String(new Date().getFullYear() - 1));
  const [loadingSiconfi, setLoadingSiconfi] = useState(false);
  const [siconfi, setSiconfi] = useState<SiconfiFiscalResult | null>(null);

  const [cnpjTg, setCnpjTg] = useState("");
  const [ufTg, setUfTg] = useState("");
  const [anoTg, setAnoTg] = useState("");
  const [loadingTg, setLoadingTg] = useState(false);
  const [planos, setPlanos] = useState<TransferegovPlanoItem[] | null>(null);
  const [tgSourceUrl, setTgSourceUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!tenantId) return;
    void db
      .from("tenants")
      .select("cnpj,ibge_code,municipality,state")
      .eq("id", tenantId)
      .maybeSingle()
      .then(({ data }) => {
        if (!active || !data) return;
        if (data.ibge_code) setCodIbge(data.ibge_code.replace(/\D/g, "").slice(0, 7));
        if (data.municipality) setMunicipio(data.municipality);
        if (data.state) {
          const cleanUf = data.state.trim().toUpperCase().slice(0, 2);
          setUf(cleanUf);
          setUfTg(cleanUf);
        }
        if (data.cnpj) setCnpjTg(data.cnpj.replace(/\D/g, ""));
      });
    return () => {
      active = false;
    };
  }, [tenantId]);

  async function buscarSiconfi() {
    setLoadingSiconfi(true);
    try {
      const res = await consultarSiconfiFiscal({
        tenantId,
        codIbge: codIbge.trim() || undefined,
        municipio: municipio.trim() || undefined,
        uf: uf.trim().toUpperCase() || undefined,
        exercicio: Number(exercicio) || undefined,
      });
      setSiconfi(res);
      if (res.rreoTotalItens === 0 && res.rgfTotalItens === 0) {
        toast.info(
          `Nenhum demonstrativo RREO/RGF retornado para IBGE ${res.codIbge} em ${res.exercicio}. Tente o exercício anterior.`,
        );
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao consultar SICONFI / Tesouro Nacional.");
    } finally {
      setLoadingSiconfi(false);
    }
  }

  async function buscarTransferegov() {
    setLoadingTg(true);
    try {
      const res = await consultarTransferegovEspecial({
        tenantId,
        cnpj: cnpjTg.trim() || undefined,
        uf: ufTg.trim().toUpperCase() || undefined,
        ano: anoTg.trim() || undefined,
      });
      setPlanos(res.items);
      setTgSourceUrl(res.sourceUrl);
      if (res.items.length === 0) {
        toast.info("Nenhum plano de ação especial retornado para esse filtro no Transferegov.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao consultar Transferegov.");
    } finally {
      setLoadingTg(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2.5 rounded-md border p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Landmark className="h-4 w-4 text-primary" aria-hidden />
            SICONFI — Tesouro Nacional (RREO Orçamentário &amp; RGF / LRF Pessoal)
          </div>
          <Badge variant="secondary" className="text-[10px]">
            API Oficial Gratuita
          </Badge>
        </div>
        <div className="grid gap-2 sm:grid-cols-5">
          <div>
            <Label htmlFor="siconfi-ibge" className="text-[11px]">
              Código IBGE (7 díg.)
            </Label>
            <Input
              id="siconfi-ibge"
              value={codIbge}
              onChange={(e) => setCodIbge(e.target.value.replace(/\D/g, "").slice(0, 7))}
              placeholder="Ex: 1505304"
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="siconfi-mun" className="text-[11px]">
              Município (se não souber IBGE)
            </Label>
            <Input
              id="siconfi-mun"
              value={municipio}
              onChange={(e) => setMunicipio(e.target.value)}
              placeholder="Ex: Oriximiná"
              className="h-8 text-xs"
            />
          </div>
          <div>
            <Label htmlFor="siconfi-uf" className="text-[11px]">
              UF
            </Label>
            <Input
              id="siconfi-uf"
              maxLength={2}
              value={uf}
              onChange={(e) => setUf(e.target.value.toUpperCase())}
              placeholder="PA"
              className="h-8 text-xs uppercase"
            />
          </div>
          <div>
            <Label htmlFor="siconfi-ano" className="text-[11px]">
              Exercício
            </Label>
            <Input
              id="siconfi-ano"
              maxLength={4}
              value={exercicio}
              onChange={(e) => setExercicio(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="2025"
              className="h-8 text-xs"
            />
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={loadingSiconfi}
          onClick={() => void buscarSiconfi()}
        >
          {loadingSiconfi ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Search className="mr-1.5 h-3.5 w-3.5" />
          )}
          Consultar RREO &amp; RGF no Tesouro Nacional
        </Button>

        {siconfi && (
          <div className="space-y-2 pt-1 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-muted/40 px-2.5 py-1.5">
              <span className="font-semibold">
                {siconfi.instituicao} (IBGE {siconfi.codIbge}) · Exercício {siconfi.exercicio}
              </span>
              {siconfi.populacao !== null && (
                <span className="text-[11px] text-muted-foreground">
                  População ref.: {siconfi.populacao.toLocaleString("pt-BR")} hab.
                </span>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded border p-2">
                <span className="block text-[11px] text-muted-foreground">
                  Receita Prevista / Realizada (RREO)
                </span>
                <strong className="block">
                  {siconfi.rreoResumo.receitaRealizadaBimestre !== null
                    ? formatarMoeda(siconfi.rreoResumo.receitaRealizadaBimestre)
                    : "—"}
                </strong>
                <span className="text-[10px] text-muted-foreground">
                  Prev.:{" "}
                  {siconfi.rreoResumo.previsaoAtualizadaReceita !== null
                    ? formatarMoeda(siconfi.rreoResumo.previsaoAtualizadaReceita)
                    : "—"}
                </span>
              </div>
              <div className="rounded border p-2">
                <span className="block text-[11px] text-muted-foreground">
                  Despesa Empenhada / Paga (RREO)
                </span>
                <strong className="block">
                  {siconfi.rreoResumo.despesaEmpenhada !== null
                    ? formatarMoeda(siconfi.rreoResumo.despesaEmpenhada)
                    : "—"}
                </strong>
                <span className="text-[10px] text-muted-foreground">
                  Paga:{" "}
                  {siconfi.rreoResumo.despesaPaga !== null
                    ? formatarMoeda(siconfi.rreoResumo.despesaPaga)
                    : "—"}
                </span>
              </div>
              <div className="rounded border p-2">
                <span className="block text-[11px] text-muted-foreground">
                  Despesa Pessoal / RCL (RGF Executivo)
                </span>
                <strong className="block">
                  {siconfi.rgfResumo.percentualPessoalRcl !== null
                    ? `${siconfi.rgfResumo.percentualPessoalRcl.toFixed(2)}% da RCL`
                    : siconfi.rgfResumo.despesaLiquidaPessoal !== null
                      ? formatarMoeda(siconfi.rgfResumo.despesaLiquidaPessoal)
                      : "—"}
                </strong>
                <span className="text-[10px] text-muted-foreground">
                  RCL:{" "}
                  {siconfi.rgfResumo.receitaCorrenteLiquida !== null
                    ? formatarMoeda(siconfi.rgfResumo.receitaCorrenteLiquida)
                    : "—"}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2.5 rounded-md border p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Wallet className="h-4 w-4 text-primary" aria-hidden />
            Transferegov — Transferências Especiais &amp; Planos de Ação
          </div>
          <Badge variant="secondary" className="text-[10px]">
            API Oficial Gratuita
          </Badge>
        </div>
        <div className="grid gap-2 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <Label htmlFor="tg-cnpj" className="text-[11px]">
              CNPJ da Prefeitura/Fundo (opcional se informar UF)
            </Label>
            <Input
              id="tg-cnpj"
              value={cnpjTg}
              onChange={(e) => setCnpjTg(e.target.value)}
              placeholder="14 dígitos"
              className="h-8 text-xs font-mono"
            />
          </div>
          <div>
            <Label htmlFor="tg-uf" className="text-[11px]">
              UF (se CNPJ vazio)
            </Label>
            <Input
              id="tg-uf"
              maxLength={2}
              value={ufTg}
              onChange={(e) => setUfTg(e.target.value.toUpperCase())}
              placeholder="PA"
              className="h-8 text-xs uppercase"
            />
          </div>
          <div>
            <Label htmlFor="tg-ano" className="text-[11px]">
              Ano (opcional)
            </Label>
            <Input
              id="tg-ano"
              maxLength={4}
              value={anoTg}
              onChange={(e) => setAnoTg(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="Todos"
              className="h-8 text-xs"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={loadingTg}
            onClick={() => void buscarTransferegov()}
          >
            {loadingTg ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="mr-1.5 h-3.5 w-3.5" />
            )}
            Consultar Transferências Especiais
          </Button>
          {tgSourceUrl && (
            <a
              href={tgSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
            >
              JSON oficial <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>

        {planos && planos.length > 0 && (
          <div className="max-h-56 space-y-1.5 overflow-y-auto pt-1 text-xs">
            {planos.map((p) => (
              <div key={p.id} className="rounded border bg-muted/15 p-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {p.codigo} ({p.ano}) · {p.beneficiario} ({p.uf})
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {p.situacao || "Em análise"}
                  </Badge>
                </div>
                <p className="mt-1 text-[11px]">
                  Total: <strong>{formatarMoeda(p.valorTotal)}</strong> (Custeio:{" "}
                  {formatarMoeda(p.valorCusteio)} · Investimento:{" "}
                  {formatarMoeda(p.valorInvestimento)})
                  {p.parlamentar ? ` · Emenda: ${p.parlamentar}` : ""}
                </p>
                {p.areas && <p className="mt-0.5 text-[11px] text-muted-foreground">{p.areas}</p>}
                {p.cnpjBeneficiario && (
                  <p className="text-[10px] text-muted-foreground">
                    CNPJ {formatarCnpj(p.cnpjBeneficiario)} · Banco: {p.banco || "—"}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
