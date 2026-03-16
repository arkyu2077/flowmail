import type { CasePackId } from '../../src/lib/case-packs';
import type { WorkflowStatus } from '../../src/types';

export interface CloudAttachmentInput {
  fileName: string;
  mimeType?: string;
  text?: string;
}

export interface CloudThreadInput {
  subject: string;
  body: string;
  sender?: string;
  recipients?: string[];
  sentAt?: string;
  account?: string;
  region?: string;
  attachments?: CloudAttachmentInput[];
}

export interface CasePackCandidateDecision {
  casePackId: CasePackId;
  qualified: boolean;
  confidence: number;
  reasoning: string;
  workflowStatus: WorkflowStatus;
  missingData: string[];
  matchedKeywords: string[];
  matchedDocTypes: string[];
}

export interface CasePackClassificationResult {
  workspaceId: string;
  strategy: 'rules_only' | 'provider_augmented';
  provider: string;
  model: string | null;
  selectedCasePackId: CasePackId | null;
  qualified: boolean;
  confidence: number;
  reasoning: string;
  suggestedStatus: WorkflowStatus | null;
  candidates: CasePackCandidateDecision[];
}

export interface ReviewStatusResult {
  workspaceId: string;
  strategy: 'rules_only' | 'provider_augmented';
  provider: string;
  model: string | null;
  casePackId: CasePackId;
  currentStatus: WorkflowStatus | null;
  suggestedStatus: WorkflowStatus;
  confidence: number;
  reasoning: string;
  missingData: string[];
  nextActionLabels: string[];
}

export interface StructuredGenerationInput<TOutput> {
  systemPrompt: string;
  userPrompt: string;
  schemaName: string;
  schema: Record<string, unknown>;
  temperature?: number;
  metadata?: Record<string, unknown>;
}

export interface StructuredGenerationResult<TOutput> {
  provider: string;
  model: string | null;
  output: TOutput;
  rawText: string;
}

export interface StructuredOutputProvider {
  readonly provider: string;
  readonly model: string | null;
  generateObject<TOutput>(
    input: StructuredGenerationInput<TOutput>,
  ): Promise<StructuredGenerationResult<TOutput>>;
}

export interface FlowMailCloudProviderResolution {
  provider: StructuredOutputProvider | null;
  providerId: string;
  model: string | null;
  ready: boolean;
  reason: string;
}

export interface FlowMailCloudCapabilities {
  provider: string;
  model: string | null;
  ready: boolean;
  fallbackStrategy: 'rules_only';
  supportedTasks: Array<'classify_case_pack' | 'review_case_status'>;
  reason: string;
}
