import { expect, it } from "vitest";
import { parseInput, parseResult } from "./schema.js";

it.each([
  { q: { type: "noul", criteria: { yes: "invalid outcome key" } } },
  { valid: { type: "noul", instructions: "x" }, "!": {} },
  {
    q: {
      type: "choice",
      instructions: "x",
      criteria: { yes: null, no: null, "!": 42 },
    },
  },
  {
    q: {
      type: "score",
      criteria: Array.from({ length: 11 }, (_, i) => `Level ${i}`),
    },
  },
])("rejects invalid dynamic question values and rubric bounds", (questions) => {
  expect(() => parseInput({ state: null, questions })).toThrow();
});

it("rejects arrays with extra own enumerable properties", () => {
  const polluted = Object.assign(["ok"], { extra: true });
  expect(() => parseInput({ state: polluted, questions: { q: { type: "noul" } } })).toThrow(
    "bounded JSON array",
  );
});

const noulInput = parseInput({ state: null, questions: { q: { type: "noul" } } });
const noulAnswer = { type: "noul", noul: 0.6 };
const noulResult = {
  model: "gemini-decision-1",
  answers: { q: noulAnswer },
  usage: { input_tokens: 12, output_tokens: 0 },
};
const invalidResponse = "TypeSafe returned an invalid evaluation response.";

it.each([noulAnswer, ...[0, 0.8, 1].map((confidence) => ({ ...noulAnswer, confidence }))])(
  "accepts Gemini noul answers with optional confidence and zero output tokens: %j",
  (answer) => {
    const input = {
      ...noulInput,
      model: noulResult.model,
      questions: { ...noulInput.questions, withoutDescriptions: { type: "noul", criteria: null } },
    };
    const result = { ...noulResult, answers: { q: answer, withoutDescriptions: answer } };
    const parsed = parseInput(input);
    expect(parsed).toEqual(input);
    expect(parseResult(result, parsed)).toEqual(result);
  },
);

it.each([-0.01, 1.01, NaN, "0.8", null, true, undefined])(
  "rejects invalid noul confidence %s",
  (confidence) => {
    const result = { ...noulResult, answers: { q: { ...noulAnswer, confidence } } };
    expect(() => parseResult(result, noulInput)).toThrow("invalid evaluation response");
  },
);

it.each([
  { ...noulResult, answers: { q: { ...noulAnswer, confidence: 0.8, extra: true } } },
  { ...noulResult, extra: true },
])("rejects unknown fields in the answer and result: %j", (result) => {
  expect(() => parseResult(result, noulInput)).toThrow("invalid evaluation response");
});

const scoreQuestion = {
  type: "score",
  instructions: "rate",
  criteria: ["Low", "High"],
};
const choiceQuestion = {
  type: "choice",
  instructions: "choose",
  criteria: { 保留: null, "跳過 ⏭": null },
};
const scoreAnswer = {
  type: "score",
  confidence: 0.6,
  probabilities: { 0: 0.4, 1: 0.6 },
  legend: { 0: "Low", 1: "High" },
};
const choiceAnswer = {
  type: "choice",
  choice: "保留",
  probabilities: { 保留: 0.8, "跳過 ⏭": 0.2 },
  confidence: 0.75,
};

it("preserves Gemini choice labels and null criteria descriptions", () => {
  const input = { state: null, model: noulResult.model, questions: { q: choiceQuestion } };
  const result = { ...noulResult, answers: { q: choiceAnswer } };
  const parsed = parseInput(input);
  expect(parsed).toEqual(input);
  expect(parseResult(result, parsed)).toEqual(result);
});

it("rejects unknown Gemini choice question fields", () => {
  const input = { state: null, questions: { q: { ...choiceQuestion, extra: true } } };
  expect(() => parseInput(input)).toThrow(
    "Invalid TypeSafe questions entry #1: Choice requires 2–255 criteria descriptions. Instructions/descriptions accept text, object, array, or null; no extra question fields.",
  );
});

it.each([{ extra: true }, { confidence: -0.01 }, { confidence: 1.01 }])(
  "rejects invalid Gemini choice answer fields: %j",
  (fields) => {
    const input = parseInput({ state: null, questions: { q: choiceQuestion } });
    const result = { ...noulResult, answers: { q: { ...choiceAnswer, ...fields } } };
    expect(() => parseResult(result, input)).toThrow(invalidResponse);
  },
);

it.each([
  {
    question: scoreQuestion,
    answer: { ...scoreAnswer, score: 0.6011 },
    accepted: true,
  },
  {
    question: scoreQuestion,
    answer: { ...scoreAnswer, score: -0.1 },
    accepted: false,
  },
  {
    question: scoreQuestion,
    answer: { ...scoreAnswer, score: 1.1 },
    accepted: false,
  },
  {
    question: choiceQuestion,
    answer: { ...choiceAnswer, probabilities: { 保留: 0, "跳過 ⏭": 1 } },
    accepted: true,
  },
  {
    question: choiceQuestion,
    answer: { ...choiceAnswer, probabilities: { 保留: 0, "跳過 ⏭": 0 } },
    accepted: false,
  },
  {
    question: choiceQuestion,
    answer: { ...choiceAnswer, choice: "unknown" },
    accepted: false,
  },
])(
  "validates $question.type bounds without recomputing reported estimates: $answer",
  ({ question, answer, accepted }) => {
    const input = parseInput({ state: null, questions: { q: question } });
    const check = () =>
      parseResult(
        {
          model: noulResult.model,
          answers: { q: answer },
          usage: { input_tokens: 1, output_tokens: 1 },
        },
        input,
      );
    if (accepted) {
      expect(check().answers.q).toEqual(answer);
    } else {
      expect(check).toThrow("invalid evaluation response");
    }
  },
);

const fourLevelCriteria = ["Unsupported", "Weak support", "Mostly supported", "Fully supported"];
const fourLevelAnswer = {
  type: "score",
  score: 2.341,
  probabilities: { "0": 0.03, "1": 0.11, "2": 0.35, "3": 0.51 },
  legend: {
    "0": "Unsupported",
    "1": "Weak support",
    "2": "Mostly supported",
    "3": "Fully supported",
  },
  confidence: 0.88,
};
const tenLevelCriteria = [
  null,
  ["One weak signal"],
  { evidence: ["One direct signal"], exclusions: null },
  "Limited coverage",
  "Partial coverage",
  "Moderate coverage",
  "Adequate coverage",
  "Strong coverage",
  "Near-complete coverage",
  "Complete coverage",
];
const tenLevelAnswer = {
  type: "score",
  score: 6.875,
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
  legend: Object.fromEntries(tenLevelCriteria.entries()),
  confidence: 0.91,
};

it.each([
  { levels: 4, criteria: fourLevelCriteria, answer: fourLevelAnswer },
  { levels: 10, criteria: tenLevelCriteria, answer: tenLevelAnswer },
])("preserves Gemini fractional scores and the $levels-level legend", ({ criteria, answer }) => {
  const input = {
    state: "The report cites several sources but leaves one claim unverified.",
    model: noulResult.model,
    questions: { q: { type: "score", instructions: "Rate the evidence coverage.", criteria } },
  };
  const result = { ...noulResult, answers: { q: answer } };
  const parsed = parseInput(input);
  expect(parsed).toEqual(input);
  expect(parseResult(result, parsed)).toEqual(result);
});

it.each([-0.01, 9.01])("rejects Gemini scores outside 0–9: %s", (score) => {
  const input = parseInput({
    state: null,
    questions: { q: { type: "score", criteria: tenLevelCriteria } },
  });
  const result = { ...noulResult, answers: { q: { ...tenLevelAnswer, score } } };
  expect(() => parseResult(result, input)).toThrow(invalidResponse);
});

it.each([
  { probabilities: { "0": 0.03, "1": 0.11, "2": 0.35 } },
  { probabilities: { ...fourLevelAnswer.probabilities, "4": 0 } },
  { probabilities: { "0": 0.03, "1": 0.11, "2": 0.35, "4": 0.51 } },
  { probabilities: { ...fourLevelAnswer.probabilities, "0": -0.01 } },
  { probabilities: { ...fourLevelAnswer.probabilities, "0": 1.01 } },
  { probabilities: { ...fourLevelAnswer.probabilities, "0": "0.03" } },
  { probabilities: { "0": 0, "1": 0, "2": 0, "3": 0 } },
  { legend: { "0": "Unsupported", "1": "Weak support", "2": "Mostly supported" } },
  { legend: { ...fourLevelAnswer.legend, "4": null } },
  { legend: { ...fourLevelAnswer.legend, "2": "Different criterion" } },
  { extra: true },
])("rejects invalid Gemini score answer fields: %j", (fields) => {
  const input = parseInput({
    state: null,
    questions: { q: { type: "score", criteria: fourLevelCriteria } },
  });
  const result = { ...noulResult, answers: { q: { ...fourLevelAnswer, ...fields } } };
  expect(() => parseResult(result, input)).toThrow(invalidResponse);
});
