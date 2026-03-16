import type {
  AnalysisResult,
  CasePackId,
  NormalizedThread,
  PluginConfig,
  QualificationResult,
  WorkflowStatus,
} from '../types';

interface CloudClassifyCandidate {
  casePackId: CasePackId;
  qualified: boolean;
  confidence: number;
  reasoning: string;
  matchedKeywords: string[];
  matchedDocTypes: string[];
}

interface CloudClassifyResponse {
  workspaceId: string;
  strategy: 'rules_only' | 'provider_augmented';
  provider: string;
  model: string | null;
  selectedCasePackId: CasePackId | null;
  qualified: boolean;
  confidence: number;
  reasoning: string;
  candidates: CloudClassifyCandidate[];
}

interface CloudReviewStatusResponse {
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

interface FlowMailPluginBootstrapResponse {
  workspaceId: string;
  selectedCasePackId: CasePackId;
  enabledCasePacks: Array<{
    casePackId: CasePackId;
    enabled: boolean;
    priority: number;
  }>;
  capabilities: {
    provider: string;
    model: string | null;
    ready: boolean;
    fallbackStrategy: 'rules_only';
    supportedTasks: Array<'classify_case_pack' | 'review_case_status'>;
    reason: string;
  };
}

const union = (left: string[], right: string[]): string[] => [...new Set([...left, ...right])];

const withTimeout = async <T>(
  factory: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> => {
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await factory(controller.signal);
  } finally {
    clearTimeout(timeoutHandle);
  }
};

const isLowConfidenceQualification = (qualification: QualificationResult): boolean => {
  if (qualification.qualified) {
    return qualification.rule !== 'doc_match' || qualification.score < 7;
  }

  return (
    qualification.score >= 3 ||
    qualification.matchedKeywords.length > 0 ||
    qualification.matchedDocTypes.length > 0
  );
};

const mapThreadToCloudPayload = (thread: NormalizedThread) => ({
  subject: thread.subject,
  body: thread.messages.map((message) => `${message.subject}\n${message.body}`).join('\n\n'),
  sender: thread.messages[0]?.sender,
  recipients: thread.messages[0]?.recipients ?? [],
  sentAt: thread.latestMessageAt,
  account: thread.account,
  region: thread.region,
  attachments: thread.attachments.map((attachment) => ({
    fileName: attachment.fileName,
    mimeType: attachment.mimeType,
    text: attachment.text,
  })),
});

export class FlowMailCloudClient {
  private bootstrapPromise: Promise<FlowMailPluginBootstrapResponse> | null = null;

  constructor(private readonly config: PluginConfig) {}

  isEnabled(): boolean {
    return (
      this.config.cloudClassificationMode === 'low_confidence' &&
      Boolean(this.config.cloudApiBaseUrl.trim()) &&
      Boolean(this.config.cloudAccessToken.trim())
    );
  }

  private async getBootstrap(): Promise<FlowMailPluginBootstrapResponse> {
    if (this.bootstrapPromise) {
      return this.bootstrapPromise;
    }

    const baseUrl = this.config.cloudApiBaseUrl.replace(/\/$/, '');
    this.bootstrapPromise = withTimeout(
      (signal) =>
        fetch(`${baseUrl}/api/plugin/bootstrap`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${this.config.cloudAccessToken}`,
          },
          signal,
        }).then(async (response) => {
          if (!response.ok) {
            throw new Error(`Cloud bootstrap failed with ${response.status}`);
          }
          return (await response.json()) as FlowMailPluginBootstrapResponse;
        }),
      this.config.cloudTimeoutMs,
    ).catch((error) => {
      this.bootstrapPromise = null;
      throw error;
    });

    return this.bootstrapPromise;
  }

  shouldClassify(qualification: QualificationResult): boolean {
    return this.isEnabled() && isLowConfidenceQualification(qualification);
  }

  shouldReviewStatus(
    qualification: QualificationResult,
    analysis: AnalysisResult,
  ): boolean {
    if (!this.isEnabled() || !qualification.qualified) {
      return false;
    }

    return (
      qualification.rule !== 'doc_match' ||
      analysis.status === 'inquiry_received' ||
      analysis.status === 'quote_prepared' ||
      analysis.status === 'documentation_exception'
    );
  }

  async classifyQualification(
    thread: NormalizedThread,
    casePackId: CasePackId,
    qualification: QualificationResult,
  ): Promise<QualificationResult> {
    if (!this.shouldClassify(qualification)) {
      return qualification;
    }

    await this.getBootstrap();
    const baseUrl = this.config.cloudApiBaseUrl.replace(/\/$/, '');
    const response = await withTimeout(
      (signal) =>
        fetch(`${baseUrl}/api/plugin/cloud/classify`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.cloudAccessToken}`,
          },
          body: JSON.stringify({
            casePackCandidates: [casePackId],
            thread: mapThreadToCloudPayload(thread),
          }),
          signal,
        }),
      this.config.cloudTimeoutMs,
    );
    if (!response.ok) {
      throw new Error(`Cloud classify failed with ${response.status}`);
    }

    const payload = (await response.json()) as CloudClassifyResponse;
    const selectedCandidate =
      payload.candidates.find((candidate) => candidate.casePackId === casePackId) ?? null;
    const cloudQualified =
      payload.selectedCasePackId === casePackId ? payload.qualified : selectedCandidate?.qualified ?? false;

    return {
      qualified: cloudQualified,
      score: Math.max(qualification.score, Math.round((selectedCandidate?.confidence ?? payload.confidence) * 10)),
      rule: cloudQualified
        ? qualification.qualified
          ? qualification.rule
          : 'keyword_density'
        : 'rejected',
      explanation: payload.reasoning || qualification.explanation,
      matchedKeywords: union(
        qualification.matchedKeywords,
        selectedCandidate?.matchedKeywords ?? [],
      ),
      matchedDocTypes: union(
        qualification.matchedDocTypes,
        selectedCandidate?.matchedDocTypes ?? [],
      ),
    };
  }

  async reviewStatus(
    thread: NormalizedThread,
    casePackId: CasePackId,
    currentStatus: WorkflowStatus,
  ): Promise<{
    suggestedStatus: WorkflowStatus;
    confidence: number;
    reasoning: string;
  }> {
    if (!this.isEnabled()) {
      return {
        suggestedStatus: currentStatus,
        confidence: 1,
        reasoning: 'Cloud review disabled.',
      };
    }

    await this.getBootstrap();
    const baseUrl = this.config.cloudApiBaseUrl.replace(/\/$/, '');
    const response = await withTimeout(
      (signal) =>
        fetch(`${baseUrl}/api/plugin/cloud/review-status`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.cloudAccessToken}`,
          },
          body: JSON.stringify({
            casePackId,
            currentStatus,
            thread: mapThreadToCloudPayload(thread),
          }),
          signal,
        }),
      this.config.cloudTimeoutMs,
    );
    if (!response.ok) {
      throw new Error(`Cloud status review failed with ${response.status}`);
    }

    const payload = (await response.json()) as CloudReviewStatusResponse;
    return {
      suggestedStatus: payload.suggestedStatus,
      confidence: payload.confidence,
      reasoning: payload.reasoning,
    };
  }
}
