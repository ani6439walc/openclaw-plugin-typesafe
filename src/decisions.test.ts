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
  const apiBaseUrl = "https://decision.example/typesafe/v1";
  const geminiModels = ["gemini-decision-1", "gemini/gemini-decision-1"];
  const scoreCriteria = [
    "No evidence",
    "Unverified claim",
    { evidence: ["One direct signal"], exclusions: null },
    "Limited coverage",
    "Partial coverage",
    "Moderate coverage",
    "Adequate coverage",
    "Strong coverage",
    "Near-complete coverage",
    "Complete coverage",
  ];
  const scoreAnswer = {
    type: "score",
    score: 6.875,
    confidence: 0.91,
    probabilities: {
      "0": 0.01,
      "1": 0.02,
      "2": 0.03,
      "3": 0.04,
      "4": 0.05,
      "5": 0.07,
      "6": 0.12,
      "7": 0.16,
      "8": 0.22,
      "9": 0.28,
    },
    legend: Object.fromEntries(scoreCriteria.entries()),
  };

  it.each(geminiModels)("preserves mixed answers and zero output tokens for %s", async (model) => {
    const routerBatch: DecisionBatch = {
      ...batch,
      questions: {
        ...batch.questions,
        c: { type: "choice", criteria: { 保留: null, "跳過 ⏭": null } },
        s: { type: "score", criteria: ["Low", "High"] },
        s10: { type: "score", criteria: scoreCriteria },
      },
    };
    const choice = {
      type: "choice",
      choice: "保留",
      confidence: 0.7,
      probabilities: { 保留: 0.8, "跳過 ⏭": 0.2 },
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
        s10: scoreAnswer,
      },
      usage: { input_tokens: 12, output_tokens: 0 },
    };
    const fetch = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify(response)),
    );
    vi.stubGlobal("fetch", fetch);
    const provider = createDecisionProvider(() => ({ apiBaseUrl, timeoutMs: 1000 }));

    await expect(provider.evaluate(routerBatch, { ...context(), model })).resolves.toStrictEqual({
      status: "ok",
      result: {
        model,
        answers: {
          b: { type: "boolean", probabilityTrue: 0.6 },
          c: choice,
          s: { type: "score", score: 0.75, confidence: 0.8, probabilities: [0.25, 0.75] },
          s10: {
            type: "score",
            score: 6.875,
            confidence: 0.91,
            probabilities: [0.01, 0.02, 0.03, 0.04, 0.05, 0.07, 0.12, 0.16, 0.22, 0.28],
          },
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

  const { "9": _lastBucket, ...incompleteProbabilities } = scoreAnswer.probabilities;
  it.each([
    {
      issue: "a missing probability bucket",
      answer: { ...scoreAnswer, probabilities: incompleteProbabilities },
    },
    { issue: "the wrong answer type", answer: { type: "noul", noul: 0.6, confidence: 0.9 } },
  ])("reports invalid-response for a Gemini score with $issue", async ({ answer }) => {
    const model = "gemini-decision-1";
    const response = {
      model,
      answers: { s: answer },
      usage: { input_tokens: 12, output_tokens: 0 },
    };
    const fetch = vi.fn(async () => new Response(JSON.stringify(response)));
    vi.stubGlobal("fetch", fetch);
    const provider = createDecisionProvider(() => ({ apiBaseUrl, timeoutMs: 2000 }));

    await expect(
      provider.evaluate(
        { state: batch.state, questions: { s: { type: "score", criteria: scoreCriteria } } },
        { ...context(), model },
      ),
    ).resolves.toEqual({ status: "unavailable", reason: "invalid-response" });
    expect(fetch).toHaveBeenCalledOnce();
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

  it("degrades gracefully when runtime configuration is invalid while honoring caller abort", async () => {
    const provider = createDecisionProvider(() => {
      throw new Error("Invalid TypeSafe configuration; check plugin Settings.");
    });
    expect(provider.isReady?.()).toBe(false);
    await expect(provider.evaluate(batch, context())).resolves.toEqual({
      status: "unavailable",
      reason: "credentials-unavailable",
    });
    const controller = new AbortController();
    controller.abort(new Error("caller closed"));
    await expect(
      provider.evaluate(batch, { ...context(), signal: controller.signal }),
    ).rejects.toThrow("caller closed");
  });
});
