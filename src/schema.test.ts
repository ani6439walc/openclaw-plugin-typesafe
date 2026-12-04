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

const noulInput = parseInput({ state: null, questions: { q: { type: "noul" } } });
const noulAnswer = { type: "noul", noul: 0.6 };
const noulResult = {
  model: "gemini/gemini-decision-1",
  answers: { q: noulAnswer },
  usage: { input_tokens: 12, output_tokens: 0 },
};

it.each([noulAnswer, ...[0, 0.8, 1].map((confidence) => ({ ...noulAnswer, confidence }))])(
  "accepts a noul answer with optional confidence and zero output tokens: %j",
  (answer) => {
    const result = { ...noulResult, answers: { q: answer } };
    expect(parseResult(result, noulInput)).toEqual(result);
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
  criteria: { keep: null, skip: null },
};
const scoreAnswer = {
  type: "score",
  confidence: 0.6,
  probabilities: { 0: 0.4, 1: 0.6 },
  legend: { 0: "Low", 1: "High" },
};
const choiceAnswer = { type: "choice", choice: "keep", confidence: 0.8 };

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
    answer: { ...choiceAnswer, probabilities: { keep: 0, skip: 1 } },
    accepted: true,
  },
  {
    question: choiceQuestion,
    answer: { ...choiceAnswer, probabilities: { keep: 0, skip: 0 } },
    accepted: false,
  },
  {
    question: choiceQuestion,
    answer: {
      ...choiceAnswer,
      choice: "unknown",
      probabilities: { keep: 0.7, skip: 0.3 },
    },
    accepted: false,
  },
])(
  "validates $question.type bounds without recomputing reported estimates: $answer",
  ({ question, answer, accepted }) => {
    const input = parseInput({ state: null, questions: { q: question } });
    const check = () =>
      parseResult(
        {
          model: "jev-test",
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
