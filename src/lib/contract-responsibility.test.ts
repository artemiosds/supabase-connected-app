import { describe, expect, it } from "vitest";
import {
  pendenciaResponsavel,
  rotuloResponsaveis,
  selecionarPendenciasAdmin,
} from "./contract-responsibility";

describe("pendência de responsável por contrato", () => {
  it("gestor e fiscal vinculados não geram pendência", () => {
    const pendencia = pendenciaResponsavel({
      manager_user_id: "u1",
      inspector_user_id: "u2",
      manager_name: "Gestora",
      inspector_name: "Fiscal",
    });
    expect(pendencia.semResponsavel).toBe(false);
    expect(pendencia.rotulos).toEqual([]);
  });

  it("sem gestor OU sem fiscal entra no filtro sem responsável", () => {
    expect(
      pendenciaResponsavel({ manager_user_id: null, inspector_user_id: "u2" }).semResponsavel,
    ).toBe(true);
    expect(
      pendenciaResponsavel({ manager_user_id: "u1", inspector_user_id: null }).rotulos,
    ).toEqual(["Sem fiscal (Art. 117)"]);
  });

  it("nome em texto livre sem vínculo continua pendência explícita", () => {
    const pendencia = pendenciaResponsavel({
      manager_user_id: null,
      inspector_user_id: null,
      manager_name: "Nome legado",
      inspector_name: null,
    });
    expect(pendencia.orfao).toBe(true);
    expect(pendencia.rotulos).toEqual(["Sem responsável (gestor e fiscal)"]);
    expect(
      pendenciaResponsavel({
        manager_user_id: null,
        inspector_user_id: "u2",
        manager_name: "Nome legado",
      }).rotulos,
    ).toEqual(["Gestor não vinculado"]);
  });

  it("mesmo usuário como gestor e fiscal é exibido explicitamente", () => {
    const contrato = {
      manager_user_id: "u1",
      inspector_user_id: "u1",
      manager_name: "Pessoa",
      inspector_name: "Pessoa",
    };
    expect(pendenciaResponsavel(contrato).mesmoUsuario).toBe(true);
    expect(rotuloResponsaveis(contrato)).toBe("Gestor e fiscal: Pessoa (mesmo usuário)");
  });
});

describe("visão do admin: órfãos e escalonados", () => {
  const hoje = new Date(2026, 11, 29);
  const contratos = [
    {
      id: "orfao",
      number: "01",
      end_date: "2027-03-01",
      status: "vigente",
      manager_user_id: null,
      inspector_user_id: null,
    },
    {
      id: "parcial",
      number: "02",
      end_date: "2027-02-01",
      status: "vigente",
      manager_user_id: "u1",
      inspector_user_id: null,
    },
    {
      id: "escalonado",
      number: "03",
      end_date: "2027-01-20",
      status: "vigente",
      manager_user_id: "u1",
      inspector_user_id: "u2",
    },
    {
      id: "com-acao",
      number: "04",
      end_date: "2027-01-10",
      status: "vigente",
      manager_user_id: "u1",
      inspector_user_id: "u2",
    },
    {
      id: "encerrado",
      number: "05",
      end_date: "2027-01-05",
      status: "encerrado",
      manager_user_id: null,
      inspector_user_id: null,
    },
  ];

  it("separa sem responsável de escalonado sem ação e ordena por vencimento", () => {
    const { semResponsavel, escalonados } = selecionarPendenciasAdmin(
      contratos,
      new Map([
        ["escalonado", "2026-11-01T00:00:00.000Z"],
        ["com-acao", "2026-12-20T00:00:00.000Z"],
      ]),
      hoje,
    );
    expect(semResponsavel.map((c) => c.id)).toEqual(["parcial", "orfao"]);
    expect(escalonados.map((c) => c.id)).toEqual(["escalonado"]);
  });
});
