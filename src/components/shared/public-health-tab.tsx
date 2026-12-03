import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Building2,
  CheckCircle2,
  ExternalLink,
  HeartPulse,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { db } from "@/lib/db";
import { formatarMoeda } from "@/lib/contratacao";
import { obterDadosInteligenciaSaude } from "@/lib/public-health-intelligence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface PublicHealthTabProps {
  tenantId: string;
}

const ATALHOS_OFICIAIS_SAUDE = [
  {
    titulo: "Portal FNS (Repasses SUS)",
    descricao: "Consulta detalhada por bloco, competência e parcelas transferidas",
    href: "https://portalfns.saude.gov.br",
  },
  {
    titulo: "Portal do SIOPS",
    descricao: "Demonstrativos homologados da EC 29/2000 e aplicação mínima de 15%",
    href: "https://siops.saude.gov.br",
  },
  {
    titulo: "Banco de Preços em Saúde (BPS/MS)",
    descricao: "Referência oficial de preços praticados em medicamentos e insumos SUS",
    href: "https://bps.saude.gov.br",
  },
] as const;

export function PublicHealthTab({ tenantId }: PublicHealthTabProps) {
  const [codIbge, setCodIbge] = useState("1505304");
  const [municipio, setMunicipio] = useState("Oriximiná");
  const [uf, setUf] = useState("PA");
  const [exercicio, setExercicio] = useState(String(new Date().getFullYear()));
  const [tenantNome, setTenantNome] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!tenantId) return;
    void db
      .from("tenants")
      .select("name,ibge_code,municipality,state")
      .eq("id", tenantId)
      .maybeSingle()
      .then(({ data }) => {
        if (!active || !data) return;
        if (data.name) setTenantNome(data.name);
        if (data.ibge_code) setCodIbge(data.ibge_code.replace(/\D/g, "").slice(0, 7));
        if (data.municipality) setMunicipio(data.municipality);
        if (data.state) setUf(data.state.trim().toUpperCase().slice(0, 2));
      });
    return () => {
      active = false;
    };
  }, [tenantId]);

  const dados = useMemo(
    () =>
      obterDadosInteligenciaSaude({
        codIbge: codIbge.trim() || undefined,
        municipio: municipio.trim() || undefined,
        uf: uf.trim() || undefined,
        exercicio: Number(exercicio) || undefined,
      }),
    [codIbge, municipio, uf, exercicio],
  );

  const percentualFormatado = dados.siops.percentualAplicado.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  });

  function restaurarOriximina() {
    setCodIbge("1505304");
    setMunicipio("Oriximiná");
    setUf("PA");
    setExercicio(String(new Date().getFullYear()));
  }

  return (
    <div className="space-y-3">
      {/* Card superior: identificação do Fundo Municipal de Saúde */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-sm">
                <HeartPulse className="h-4 w-4 text-rose-600 dark:text-rose-400" aria-hidden />
                Fundo Municipal de Saúde de {dados.municipio}/{dados.uf}
              </CardTitle>
              <CardDescription className="text-xs">
                {tenantNome ? `${tenantNome} · ` : ""}Código IBGE{" "}
                <span className="font-mono font-medium">{dados.codIbge}</span> · Exercício{" "}
                <span className="font-medium">{dados.exercicio}</span> · Lei nº 8.080/1990 e EC
                29/2000
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" className="text-[11px]">
                IBGE {dados.codIbge}
              </Badge>
              <Badge variant="secondary" className="text-[11px]">
                Parâmetros de Referência FNS/SIOPS
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-0">
          <div className="grid gap-2 sm:grid-cols-5">
            <div className="sm:col-span-2">
              <Label htmlFor="saude-municipio" className="text-xs">
                Município
              </Label>
              <Input
                id="saude-municipio"
                value={municipio}
                onChange={(e) => setMunicipio(e.target.value)}
                placeholder="Ex: Oriximiná"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <Label htmlFor="saude-uf" className="text-xs">
                UF
              </Label>
              <Input
                id="saude-uf"
                value={uf}
                onChange={(e) => setUf(e.target.value.toUpperCase().slice(0, 2))}
                placeholder="PA"
                maxLength={2}
                className="h-8 text-xs"
              />
            </div>
            <div>
              <Label htmlFor="saude-ibge" className="text-xs">
                Código IBGE
              </Label>
              <Input
                id="saude-ibge"
                value={codIbge}
                onChange={(e) => setCodIbge(e.target.value.replace(/\D/g, "").slice(0, 7))}
                placeholder="1505304"
                className="h-8 font-mono text-xs"
              />
            </div>
            <div>
              <Label htmlFor="saude-exercicio" className="text-xs">
                Exercício
              </Label>
              <Input
                id="saude-exercicio"
                type="number"
                value={exercicio}
                onChange={(e) => setExercicio(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>
              Painel com referências orçamentárias do SUS; confirme valores oficiais executados nos
              portais do FNS e SIOPS abaixo.
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={restaurarOriximina}
            >
              <RefreshCw className="mr-1 h-3 w-3" aria-hidden />
              Padrão Oriximiná/PA (1505304)
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Painel SIOPS (EC 29/2000) */}
      <Card
        className={
          dados.siops.cumpreLimite
            ? "border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/15"
            : "border-destructive/40 bg-destructive/5"
        }
      >
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
              Painel SIOPS — Meta Constitucional EC nº 29/2000 (ASPS)
            </CardTitle>
            {dados.siops.cumpreLimite ? (
              <Badge className="gap-1 bg-emerald-600 text-white hover:bg-emerald-600">
                <CheckCircle2 className="h-3 w-3" aria-hidden />
                Limite Constitucional Cumprido (Mínimo {dados.siops.metaConstitucional}%)
              </Badge>
            ) : (
              <Badge variant="destructive" className="gap-1">
                <ShieldAlert className="h-3 w-3" aria-hidden />
                Abaixo do Mínimo Constitucional ({dados.siops.metaConstitucional}%)
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-md border bg-background p-2.5">
            <p className="text-[11px] text-muted-foreground">Percentual Aplicado em ASPS</p>
            <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400">
              {percentualFormatado}%
            </p>
            <p className="text-[11px] text-muted-foreground">
              Meta mínima: {dados.siops.metaConstitucional}%
            </p>
          </div>
          <div className="rounded-md border bg-background p-2.5">
            <p className="text-[11px] text-muted-foreground">Recursos Próprios (ASPS)</p>
            <p className="text-sm font-semibold">{formatarMoeda(dados.siops.despesaAspsPropria)}</p>
            <p className="text-[11px] text-muted-foreground">
              Base RCL/Impostos: {formatarMoeda(dados.siops.receitaImpostosTransferencias)}
            </p>
          </div>
          <div className="rounded-md border bg-background p-2.5">
            <p className="text-[11px] text-muted-foreground">Margem Acima do Limite (15%)</p>
            <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              {formatarMoeda(dados.siops.saldoDiferencaLimite)}
            </p>
            <p className="text-[11px] text-muted-foreground">Folga constitucional estimada</p>
          </div>
          <div className="rounded-md border bg-background p-2.5">
            <p className="text-[11px] text-muted-foreground">Despesa Total Estimada em Saúde</p>
            <p className="text-sm font-semibold">{formatarMoeda(dados.siops.despesaTotalSaude)}</p>
            <p className="text-[11px] text-muted-foreground">Recursos próprios + repasses SUS</p>
          </div>
        </CardContent>
      </Card>

      {/* Blocos de Financiamento FNS */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Building2 className="h-4 w-4 text-primary" aria-hidden />
              Repasses por Bloco de Financiamento do FNS
            </CardTitle>
            <Badge variant="outline" className="text-xs font-semibold">
              Total FNS estimado: {formatarMoeda(dados.totalFns)}
            </Badge>
          </div>
          <CardDescription className="text-xs">
            Distribuição referencial nos blocos de custeio e investimento do Sistema Único de Saúde.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {dados.blocosFns.map((item) => (
            <div key={item.bloco} className="space-y-1.5 rounded-md border bg-muted/20 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-medium text-foreground">{item.bloco}</div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold">
                    {formatarMoeda(item.valorEstimadoExercicio)}
                  </span>
                  <Badge variant="secondary" className="text-[10px]">
                    {item.percentual}%
                  </Badge>
                </div>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-rose-600 transition-all dark:bg-rose-500"
                  style={{ width: `${Math.min(100, Math.max(0, item.percentual))}%` }}
                />
              </div>
              <p className="text-[11px] text-muted-foreground">{item.descricao}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Atalhos Oficiais */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Activity className="h-4 w-4 text-primary" aria-hidden />
            Atalhos Oficiais de Transparência e Preços do SUS
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-3">
          {ATALHOS_OFICIAIS_SAUDE.map((atalho) => (
            <Button
              key={atalho.href}
              type="button"
              variant="outline"
              className="h-auto flex-col items-start gap-1 whitespace-normal p-3 text-left"
              asChild
            >
              <a href={atalho.href} target="_blank" rel="noopener noreferrer">
                <span className="flex w-full items-center justify-between gap-1 text-xs font-semibold text-primary">
                  {atalho.titulo}
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
                </span>
                <span className="text-[11px] font-normal text-muted-foreground">
                  {atalho.descricao}
                </span>
              </a>
            </Button>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
