import assert from "node:assert/strict";
import type { DecisionBatch } from "openclaw/plugin-sdk/decisions";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evaluate } from "./client.js";
import { createDecisionProvider } from "./decisions.js";
import { EvaluationError } from "./errors.js";
vi.mock("./client.js", { spy: true });
const batch: DecisionBatch = {
  state: "synthetic",
  questions: { b: { type: "boolean" } },
};
const context = () => ({
  model: "jev-agent-selected",
  agentId: "research",
  signal: new AbortController().signal,
  deadlineMonotonicMs: performance.now() + 500,
});
const config = { apiKey: "synthetic-key", timeoutMs: 2000 };
beforeEach(() => {
  vi.mocked(evaluate).mockReset();
});
afterEach(() => vi.unstubAllGlobals());
describe("host decision adapter", () => {
  const geminiModels = ["gemini-decision-1", "gemini/gemini-decision-1"];
  it.each(geminiModels)("preserves mixed answers and zero output tokens for %s", async (model) => {
    const apiBaseUrl = "https://decision.example/typesafe/v1";
    const routerBatch: DecisionBatch = {
      ...batch,
      questions: {
        ...batch.questions,
        c: { type: "choice", criteria: { keep: "Keep", skip: "Skip" } },
        s: { type: "score", criteria: ["Low", "High"] },
      },
    };
    const choice = {
      type: "choice",
      choice: "keep",
      confidence: 0.7,
      probabilities: { keep: 0.8, skip: 0.2 },
    };
    const response = {
      model,
      answers: {
        b: { type: "noul", noul: 0.6, confidence: 0.9 },
        c: choice,
        s: {
          type: "score",
          score: 0.75,
          confidence: 0.8,
          probabilities: { 0: 0.25, 1: 0.75 },
          legend: { 0: "Low", 1: "High" },
        },
      },
      usage: { input_tokens: 12, output_tokens: 0 },
    };
    const fetch = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify(response)),
    );
    vi.stubGlobal("fetch", fetch);
    const provider = createDecisionProvider(() => ({ apiBaseUrl, timeoutMs: 1000 }));

    await expect(provider.evaluate(routerBatch, { ...context(), model })).resolves.toEqual({
      status: "ok",
      result: {
        model,
        answers: {
          b: { type: "boolean", probabilityTrue: 0.6 },
          c: choice,
          s: { type: "score", score: 0.75, confidence: 0.8, probabilities: [0.25, 0.75] },
        },
        usage: { inputTokens: 12, outputTokens: 0 },
      },
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toBe(`${apiBaseUrl}/systemone`);
    const body = fetch.mock.calls[0]?.[1]?.body;
    assert(typeof body === "string");
    expect(JSON.parse(body)).toEqual({
      ...routerBatch,
      questions: { ...routerBatch.questions, b: { type: "noul" } },
      model,
    });
  });

  it("does not convert caller cancellation or implementation errors into fallback", async () => {
    const controller = new AbortController();
    vi.mocked(evaluate).mockImplementation(async () => {
      controller.abort(new Error("caller closed"));
      throw new EvaluationError("cancelled", "transport");
    });
    await expect(
      createDecisionProvider(() => config).evaluate(batch, {
        ...context(),
        signal: controller.signal,
      }),
    ).rejects.toThrow("caller closed");
    vi.mocked(evaluate).mockRejectedValue(new Error("private detail"));
    const failure = createDecisionProvider(() => config).evaluate(batch, context());
    await expect(failure).rejects.toMatchObject({
      name: "Error",
      message: "TypeSafe decision adapter contract failure.",
    });
    await expect(failure).rejects.not.toHaveProperty("cause");
  });
});
