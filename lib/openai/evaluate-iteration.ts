import OpenAI from "openai";

import { getServerEnv } from "@/lib/env";
import type {
  AiIterationEvaluation,
  FinalReport,
  QaFindingRecord,
  RepoDigest,
  TinyFishExecutionResult
} from "@/lib/qa/types";
import { safeJsonParse } from "@/lib/qa/utils";

let client: OpenAI | null = null;

function getOpenAIClient() {
  if (!client) {
    const env = getServerEnv();

    if (!env.OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY is required.");
    }

    client = new OpenAI({
      apiKey: env.OPENAI_API_KEY
    });
  }

  return client;
}

function getIterationSchema() {
  return {
    additionalProperties: false,
    properties: {
      confidence: { type: "number" },
      confirmedFindings: {
        items: {
          additionalProperties: false,
          properties: {
            dedupeKey: { type: "string" },
            pageUrl: { anyOf: [{ type: "string" }, { type: "null" }] },
            reproductionSteps: { type: "string" },
            screenshotHint: { anyOf: [{ type: "string" }, { type: "null" }] },
            severity: { enum: ["low", "medium", "high", "critical"] },
            summary: { type: "string" },
            title: { type: "string" }
          },
          required: [
            "title",
            "summary",
            "severity",
            "pageUrl",
            "reproductionSteps",
            "screenshotHint",
            "dedupeKey"
          ],
          type: "object"
        },
        type: "array"
      },
      continueTesting: { type: "boolean" },
      falsePositives: {
        items: {
          additionalProperties: false,
          properties: {
            reason: { type: "string" },
            title: { type: "string" }
          },
          required: ["title", "reason"],
          type: "object"
        },
        type: "array"
      },
      iterationSummary: { type: "string" },
      nextGoal: { type: "string" },
      stopReason: { anyOf: [{ type: "string" }, { type: "null" }] }
    },
    required: [
      "iterationSummary",
      "confirmedFindings",
      "falsePositives",
      "nextGoal",
      "stopReason",
      "continueTesting",
      "confidence"
    ],
    type: "object"
  } as const;
}

function getFinalReportSchema() {
  return {
    additionalProperties: false,
    properties: {
      executiveSummary: { type: "string" },
      keyThemes: { items: { type: "string" }, type: "array" },
      recommendedNextSteps: { items: { type: "string" }, type: "array" },
      severityBreakdown: {
        additionalProperties: false,
        properties: {
          critical: { type: "number" },
          high: { type: "number" },
          low: { type: "number" },
          medium: { type: "number" }
        },
        required: ["low", "medium", "high", "critical"],
        type: "object"
      },
      totalFindings: { type: "number" }
    },
    required: [
      "executiveSummary",
      "keyThemes",
      "totalFindings",
      "severityBreakdown",
      "recommendedNextSteps"
    ],
    type: "object"
  } as const;
}

async function parseStructuredResponse<T>(response: { output_text?: string | null }) {
  const outputText =
    typeof response.output_text === "string" && response.output_text.length
      ? response.output_text
      : "";

  const parsed = safeJsonParse<T>(outputText);

  if (!parsed) {
    throw new Error("OpenAI response did not produce valid JSON.");
  }

  return parsed;
}

export async function evaluateIteration(params: {
  artifactUrls: string[];
  execution: TinyFishExecutionResult;
  goal: string;
  iterationNumber: number;
  repoDigest: RepoDigest | null;
  targetUrl: string;
}) {
  const env = getServerEnv();
  const response = await getOpenAIClient().responses.create({
    input: [
      {
        content: [
          {
            text:
              "You are a senior frontend QA lead reviewing an autonomous browser run. Confirm likely UI and UX bugs, discard weak evidence, and produce a sharper next test instruction.",
            type: "input_text"
          }
        ],
        role: "developer"
      },
      {
        content: [
          {
            text: JSON.stringify(
              {
                artifactUrls: params.artifactUrls,
                execution: params.execution,
                goal: params.goal,
                iterationNumber: params.iterationNumber,
                repoDigest: params.repoDigest,
                targetUrl: params.targetUrl
              },
              null,
              2
            ),
            type: "input_text"
          },
          ...params.artifactUrls.slice(0, 2).map((url) => ({
            detail: "auto" as const,
            image_url: url,
            type: "input_image" as const
          }))
        ],
        role: "user"
      }
    ],
    model: env.OPENAI_MODEL,
    text: {
      format: {
        name: "qa_iteration_evaluation",
        schema: getIterationSchema(),
        strict: true,
        type: "json_schema"
      }
    }
  });

  return parseStructuredResponse<AiIterationEvaluation>(response);
}

export async function buildFinalReport(params: {
  findings: QaFindingRecord[];
  iterations: Array<{ ai_evaluation: AiIterationEvaluation | null; iteration_number: number }>;
  repoDigest: RepoDigest | null;
  targetUrl: string;
}) {
  const env = getServerEnv();
  const response = await getOpenAIClient().responses.create({
    input: [
      {
        content: [
          {
            text:
              "Create a concise, executive-friendly QA summary with severity rollups and practical next steps.",
            type: "input_text"
          }
        ],
        role: "developer"
      },
      {
        content: [
          {
            text: JSON.stringify(params, null, 2),
            type: "input_text"
          }
        ],
        role: "user"
      }
    ],
    model: env.OPENAI_MODEL,
    text: {
      format: {
        name: "qa_final_report",
        schema: getFinalReportSchema(),
        strict: true,
        type: "json_schema"
      }
    }
  });

  return parseStructuredResponse<FinalReport>(response);
}
