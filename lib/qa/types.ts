export type QaRunStatus =
  | "queued"
  | "preparing_repo"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export type QaRunEventState =
  | "started"
  | "heartbeat"
  | "info"
  | "completed"
  | "failed"
  | "cancelled";

export type QaRunEventProvider =
  | "system"
  | "github"
  | "tinyfish"
  | "openai"
  | "database";

export type FindingSeverity = "low" | "medium" | "high" | "critical";

export type ArtifactKind =
  | "screenshot"
  | "log"
  | "raw_payload"
  | "stream_event"
  | "network";

export interface RepoDigest {
  packageName: string | null;
  packageManager: string | null;
  scripts: string[];
  routeHints: string[];
  componentHints: string[];
  readmeExcerpt: string | null;
  clonedPath: string;
}

export interface TinyFishProgressEvent {
  type: string;
  payload: Record<string, unknown>;
  receivedAt: string;
}

export interface TinyFishExecutionResult {
  runId: string | null;
  status: string;
  streamingUrl: string | null;
  result: Record<string, unknown> | null;
  error: string | null;
  progressEvents: TinyFishProgressEvent[];
  rawPayload: Record<string, unknown>;
}

export interface ConfirmedFinding {
  title: string;
  summary: string;
  severity: FindingSeverity;
  pageUrl: string | null;
  reproductionSteps: string;
  screenshotHint: string | null;
  dedupeKey: string;
}

export interface FalsePositiveFinding {
  title: string;
  reason: string;
}

export interface AiIterationEvaluation {
  iterationSummary: string;
  confirmedFindings: ConfirmedFinding[];
  falsePositives: FalsePositiveFinding[];
  nextGoal: string;
  stopReason: string | null;
  continueTesting: boolean;
  confidence: number;
}

export interface FinalReport {
  executiveSummary: string;
  keyThemes: string[];
  totalFindings: number;
  severityBreakdown: Record<FindingSeverity, number>;
  recommendedNextSteps: string[];
}

export interface QaRunRecord {
  id: string;
  target_url: string;
  github_url: string;
  status: QaRunStatus;
  current_phase: string | null;
  phase_started_at: string | null;
  last_heartbeat_at: string | null;
  stuck_at: string | null;
  stuck_reason: string | null;
  current_iteration: number;
  total_iterations: number;
  final_report: FinalReport | null;
  repo_digest: RepoDigest | null;
  latest_error: string | null;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface QaIterationRecord {
  id: string;
  run_id: string;
  iteration_number: number;
  goal: string;
  retry_count: number;
  tinyfish_run_id: string | null;
  tinyfish_status: string | null;
  tinyfish_streaming_url: string | null;
  tinyfish_result: Record<string, unknown> | null;
  ai_evaluation: AiIterationEvaluation | null;
  created_at: string;
  completed_at: string | null;
}

export interface QaArtifactRecord {
  id: string;
  run_id: string;
  iteration_id: string | null;
  kind: ArtifactKind;
  path: string;
  public_url: string | null;
  source_url: string | null;
  mime_type: string | null;
  meta: Record<string, unknown> | null;
  created_at: string;
}

export interface QaFindingRecord {
  id: string;
  run_id: string;
  iteration_id: string | null;
  title: string;
  summary: string;
  severity: FindingSeverity;
  page_url: string | null;
  reproduction_steps: string;
  screenshot_artifact_id: string | null;
  dedupe_key: string;
  ai_confidence: number | null;
  meta: Record<string, unknown> | null;
  created_at: string;
}

export interface QaNetworkEventRecord {
  id: string;
  run_id: string;
  iteration_id: string | null;
  request_url: string;
  method: string | null;
  status_code: number | null;
  ok: boolean | null;
  resource_type: string | null;
  meta: Record<string, unknown> | null;
  created_at: string;
}

export interface QaRunEventRecord {
  id: string;
  run_id: string;
  iteration_number: number | null;
  phase_key: string;
  state: QaRunEventState;
  message: string;
  provider: QaRunEventProvider;
  error_code: string | null;
  error_detail: string | null;
  meta: Record<string, unknown> | null;
  created_at: string;
}

export interface QaLiveRunStatus {
  currentPhase: string | null;
  currentPhaseLabel: string | null;
  currentIteration: number;
  completedPhases: string[];
  isActive: boolean;
  isStuck: boolean;
  stuckReason: string | null;
  lastHeartbeatAt: string | null;
  phaseElapsedMs: number | null;
}

export interface QaRunDetail {
  run: QaRunRecord;
  iterations: QaIterationRecord[];
  findings: QaFindingRecord[];
  artifacts: QaArtifactRecord[];
  networkEvents: QaNetworkEventRecord[];
  events: QaRunEventRecord[];
  liveStatus: QaLiveRunStatus;
}
