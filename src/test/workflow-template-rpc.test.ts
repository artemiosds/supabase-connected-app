import { afterEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";

afterEach(() => vi.unstubAllGlobals());

describe("workflow template RPC nullable arguments", () => {
  it("serializes null template ID and description when creating a template", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify("11111111-1111-4111-8111-111111111111"), {
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await db.rpc("save_workflow_template_atomic", {
      p_tenant_id: "22222222-2222-4222-8222-222222222222",
      p_template_id: null,
      p_description: null,
      p_name: "Fluxo de compras",
      p_entity_type: "processo",
      p_steps: [{ name: "Abertura", sort_order: 0, checklist: [] }],
    });

    expect(result.error).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
    const request = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(JSON.parse(String(request?.body))).toMatchObject({
      p_template_id: null,
      p_description: null,
    });
  });

  it("preserves the template ID and description when editing", async () => {
    const templateId = "11111111-1111-4111-8111-111111111111";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(templateId), {
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await db.rpc("save_workflow_template_atomic", {
      p_tenant_id: "22222222-2222-4222-8222-222222222222",
      p_template_id: templateId,
      p_description: "Revisão do fluxo",
      p_name: "Fluxo de compras",
      p_entity_type: "processo",
      p_steps: [{ name: "Abertura", sort_order: 0, checklist: [] }],
    });

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(JSON.parse(String(request?.body))).toMatchObject({
      p_template_id: templateId,
      p_description: "Revisão do fluxo",
    });
  });
});
