import { sleep } from "@/lib/qa/utils";
import { getServerEnv } from "@/lib/env";
import type {
  TinyFishExecutionResult,
  TinyFishProgressEvent
} from "@/lib/qa/types";

type TinyFishRunStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";

interface StreamState {
  progressEvents: TinyFishProgressEvent[];
  rawEvents: Record<string, unknown>[];
  runId: string | null;
  result: Record<string, unknown> | null;
  status: TinyFishRunStatus | "UNKNOWN";
  streamingUrl: string | null;
}

interface TinyFishHeartbeat {
  message: string;
  meta?: Record<string, unknown>;
}

function tinyFishHeaders() {
  const env = getServerEnv();

  if (!env.TINYFISH_API_KEY) {
    throw new Error("TINYFISH_API_KEY is required.");
  }

  return {
    "Content-Type": "application/json",
    "X-API-Key": env.TINYFISH_API_KEY
  };
}

function parseJsonLine(value: string) {
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function parseSseResponse(
  response: Response,
  onHeartbeat?: (heartbeat: TinyFishHeartbeat) => Promise<void>
) {
  if (!response.body) {
    throw new Error("TinyFish SSE response body was empty.");
  }

  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  const state: StreamState = {
    progressEvents: [],
    rawEvents: [],
    result: null,
    runId: null,
    status: "UNKNOWN",
    streamingUrl: null
  };

  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";

    for (const chunk of chunks) {
      const dataLines = chunk
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim());

      if (!dataLines.length) {
        continue;
      }

      const payload = parseJsonLine(dataLines.join("\n"));

      if (!payload) {
        continue;
      }

      state.rawEvents.push(payload);
      const type = typeof payload.type === "string" ? payload.type : "UNKNOWN";

      if (type === "STARTED" && typeof payload.run_id === "string") {
        state.runId = payload.run_id;
        state.status = "RUNNING";
        await onHeartbeat?.({
          message: `TinyFish run started: ${payload.run_id}`,
          meta: payload
        });
      } else if (
        type === "STREAMING_URL" &&
        typeof payload.streaming_url === "string"
      ) {
        state.streamingUrl = payload.streaming_url;
      } else if (type === "PROGRESS") {
        state.progressEvents.push({
          payload,
          receivedAt: new Date().toISOString(),
          type
        });
        await onHeartbeat?.({
          message:
            typeof payload.message === "string"
              ? payload.message
              : "TinyFish emitted a progress update.",
          meta: payload
        });
      } else if (type === "COMPLETE") {
        state.status =
          typeof payload.status === "string"
            ? (payload.status as TinyFishRunStatus)
            : "UNKNOWN";
        state.result =
          payload.result && typeof payload.result === "object"
            ? (payload.result as Record<string, unknown>)
            : null;
        await onHeartbeat?.({
          message: `TinyFish run finished with status ${state.status}.`,
          meta: payload
        });
      }
    }
  }

  return state;
}

async function getRun(runId: string) {
  const response = await fetch(`https://agent.tinyfish.ai/v1/runs/${runId}`, {
    headers: tinyFishHeaders()
  });

  if (!response.ok) {
    throw new Error(`TinyFish get run failed with status ${response.status}`);
  }

  return (await response.json()) as {
    error?: unknown;
    result?: Record<string, unknown> | null;
    run_id?: string;
    status?: TinyFishRunStatus;
    streaming_url?: string | null;
  };
}

async function runViaAsync(
  url: string,
  goal: string,
  onHeartbeat?: (heartbeat: TinyFishHeartbeat) => Promise<void>
) {
  const response = await fetch("https://agent.tinyfish.ai/v1/automation/run-async", {
    body: JSON.stringify({ goal, url }),
    headers: tinyFishHeaders(),
    method: "POST"
  });

  if (!response.ok) {
    throw new Error(`TinyFish async run failed with status ${response.status}`);
  }

  const started = (await response.json()) as { run_id?: string };

  if (!started.run_id) {
    throw new Error("TinyFish async run did not return a run_id.");
  }

  await onHeartbeat?.({
    message: `TinyFish async run started: ${started.run_id}`,
    meta: started as Record<string, unknown>
  });

  for (let attempt = 0; attempt < 120; attempt += 1) {
    const current = await getRun(started.run_id);
    const status = current.status ?? "FAILED";
    await onHeartbeat?.({
      message: `TinyFish polling status: ${status}`,
      meta: current as Record<string, unknown>
    });

    if (status === "COMPLETED" || status === "FAILED" || status === "CANCELLED") {
      return {
        error:
          current.error && typeof current.error === "object"
            ? JSON.stringify(current.error)
            : null,
        progressEvents: [],
        rawPayload: current as Record<string, unknown>,
        result: current.result ?? null,
        runId: started.run_id,
        status,
        streamingUrl: current.streaming_url ?? null
      } satisfies TinyFishExecutionResult;
    }

    await sleep(5000);
  }

  throw new Error(`Timed out waiting for TinyFish run ${started.run_id}.`);
}

export async function executeTinyFishGoal(params: {
  goal: string;
  onHeartbeat?: (heartbeat: TinyFishHeartbeat) => Promise<void>;
  url: string;
}) {
  try {
    const response = await fetch("https://agent.tinyfish.ai/v1/automation/run-sse", {
      body: JSON.stringify({ goal: params.goal, url: params.url }),
      headers: tinyFishHeaders(),
      method: "POST"
    });

    if (!response.ok) {
      throw new Error(`TinyFish SSE run failed with status ${response.status}`);
    }

    const streamState = await parseSseResponse(response, params.onHeartbeat);

    return {
      error: streamState.status === "FAILED" ? "TinyFish reported a failed run." : null,
      progressEvents: streamState.progressEvents,
      rawPayload: {
        progressEvents: streamState.progressEvents,
        rawEvents: streamState.rawEvents,
        result: streamState.result,
        status: streamState.status,
        streamingUrl: streamState.streamingUrl
      },
      result: streamState.result,
      runId: streamState.runId,
      status: streamState.status,
      streamingUrl: streamState.streamingUrl
    } satisfies TinyFishExecutionResult;
  } catch (error) {
    const asyncResult = await runViaAsync(params.url, params.goal, params.onHeartbeat);
    return {
      ...asyncResult,
      error:
        asyncResult.error ??
        (error instanceof Error ? error.message : "TinyFish SSE execution failed.")
    };
  }
}

export async function cancelTinyFishRun(runId: string) {
  const response = await fetch(`https://agent.tinyfish.ai/v1/runs/${runId}/cancel`, {
    headers: tinyFishHeaders(),
    method: "POST"
  });

  if (!response.ok) {
    throw new Error(`TinyFish cancel failed with status ${response.status}`);
  }
}
