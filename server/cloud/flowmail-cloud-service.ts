import {
  casePacks,
  getCasePackById,
  type CasePackId,
} from '../../src/lib/case-packs';
import type { WorkflowStatus } from '../../src/types';
import {
  buildRuleBaselineCandidates,
  buildRuleStatusReview,
  getDefaultCandidateCasePacks,
} from './rule-baseline';
import type {
  CasePackClassificationResult,
  CloudThreadInput,
  FlowMailCloudCapabilities,
  FlowMailCloudProviderResolution,
  ReviewStatusResult,
} from './types';

interface ClassifyCasePackModelOutput {
  selectedCasePackId: CasePackId | null;
  qualified: boolean;
  confidence: number;
  reasoning: string;
  suggestedStatus: WorkflowStatus | null;
}

interface ReviewStatusModelOutput {
  suggestedStatus: WorkflowStatus;
  confidence: number;
  reasoning: string;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const round = (value: number): number => Math.round(value * 100) / 100;

const parseCandidateIds = (candidateIds?: string[]): CasePackId[] => {
  if (!candidateIds?.length) {
    return getDefaultCandidateCasePacks();
  }

  const valid = candidateIds.filter((candidateId): candidateId is CasePackId =>
    casePacks.some((item) => item.id === candidateId),
  );

  return valid.length > 0 ? valid : getDefaultCandidateCasePacks();
};

const buildCandidatePrompt = (candidateIds: CasePackId[]): string =>
  candidateIds
    .map((casePackId) => {
      const casePack = getCasePackById(casePackId);
      return `- ${casePack.id}: ${casePack.name}\n  Description: ${casePack.description}\n  Signals: ${casePack.qualificationRules.join('; ')}\n  Examples: ${casePack.examples.join(', ')}`;
    })
    .join('\n');

const attachmentSummary = (thread: CloudThreadInput): string =>
  (thread.attachments ?? [])
    .map(
      (attachment, index) =>
        `${index + 1}. ${attachment.fileName} (${attachment.mimeType ?? 'unknown'})${
          attachment.text ? `\n${attachment.text.slice(0, 800)}` : ''
        }`,
    )
    .join('\n\n');

export class FlowMailCloudService {
  constructor(private readonly resolution: FlowMailCloudProviderResolution) {}

  getCapabilities(): FlowMailCloudCapabilities {
    return {
      provider: this.resolution.providerId,
      model: this.resolution.model,
      ready: this.resolution.ready,
      fallbackStrategy: 'rules_only',
      supportedTasks: ['classify_case_pack', 'review_case_status'],
      reason: this.resolution.reason,
    };
  }

  async classifyCasePack(input: {
    workspaceId: string;
    thread: CloudThreadInput;
    casePackCandidates?: string[];
  }): Promise<CasePackClassificationResult> {
    const candidateIds = parseCandidateIds(input.casePackCandidates);
    const { candidates } = buildRuleBaselineCandidates(input.thread, candidateIds);
    const baseline = candidates[0] ?? null;

    const fallback: CasePackClassificationResult = {
      workspaceId: input.workspaceId,
      strategy: 'rules_only',
      provider: 'rules',
      model: null,
      selectedCasePackId: baseline?.qualified ? baseline.casePackId : null,
      qualified: baseline?.qualified ?? false,
      confidence: baseline?.confidence ?? 0.2,
      reasoning: baseline?.reasoning ?? 'No candidate pack matched the supplied email thread.',
      suggestedStatus: baseline?.workflowStatus ?? null,
      candidates,
    };

    if (!this.resolution.provider) {
      return fallback;
    }

    const providerResult = await this.resolution.provider.generateObject<ClassifyCasePackModelOutput>({
      schemaName: 'flowmail_case_pack_classification',
      temperature: 0,
      systemPrompt:
        'You classify business email threads into a single FlowMail case pack. Prefer the supplied rule baseline when the evidence is clear. Only select a case pack from the provided candidates.',
      userPrompt: [
        'Candidate case packs:',
        buildCandidatePrompt(candidateIds),
        '',
        'Rule baseline candidates:',
        JSON.stringify(candidates, null, 2),
        '',
        'Thread:',
        JSON.stringify(
          {
            subject: input.thread.subject,
            body: input.thread.body,
            sender: input.thread.sender ?? null,
            recipients: input.thread.recipients ?? [],
            attachments: attachmentSummary(input.thread),
          },
          null,
          2,
        ),
        '',
        'Return JSON only.',
      ].join('\n'),
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          selectedCasePackId: {
            type: ['string', 'null'],
            enum: [...candidateIds, null],
          },
          qualified: { type: 'boolean' },
          confidence: { type: 'number' },
          reasoning: { type: 'string' },
          suggestedStatus: {
            type: ['string', 'null'],
            enum: [
              'inquiry_received',
              'quote_prepared',
              'quote_sent',
              'purchase_order_received',
              'awaiting_payment',
              'shipment_preparation',
              'shipment_in_progress',
              'documentation_exception',
              null,
            ],
          },
        },
        required: ['selectedCasePackId', 'qualified', 'confidence', 'reasoning', 'suggestedStatus'],
      },
    });

    const selectedCandidate =
      candidates.find((candidate) => candidate.casePackId === providerResult.output.selectedCasePackId) ??
      baseline ??
      null;

    return {
      workspaceId: input.workspaceId,
      strategy: 'provider_augmented',
      provider: providerResult.provider,
      model: providerResult.model,
      selectedCasePackId:
        providerResult.output.selectedCasePackId && selectedCandidate
          ? providerResult.output.selectedCasePackId
          : fallback.selectedCasePackId,
      qualified: providerResult.output.selectedCasePackId
        ? providerResult.output.qualified
        : fallback.qualified,
      confidence: round(clamp(providerResult.output.confidence, 0, 1)),
      reasoning: providerResult.output.reasoning || fallback.reasoning,
      suggestedStatus:
        providerResult.output.suggestedStatus ??
        selectedCandidate?.workflowStatus ??
        fallback.suggestedStatus,
      candidates,
    };
  }

  async reviewStatus(input: {
    workspaceId: string;
    casePackId: CasePackId;
    currentStatus?: WorkflowStatus | null;
    thread: CloudThreadInput;
  }): Promise<ReviewStatusResult> {
    const fallback = buildRuleStatusReview(
      input.workspaceId,
      input.casePackId,
      input.thread,
      input.currentStatus ?? null,
    );

    if (!this.resolution.provider) {
      return fallback;
    }

    const casePack = getCasePackById(input.casePackId);
    const providerResult = await this.resolution.provider.generateObject<ReviewStatusModelOutput>({
      schemaName: 'flowmail_status_review',
      temperature: 0,
      systemPrompt:
        'You review workflow status for a FlowMail business email case. Use the supplied rule baseline, but correct it when the thread clearly implies a different workflow stage.',
      userPrompt: [
        `Case pack: ${casePack.name}`,
        `Description: ${casePack.description}`,
        `Qualification rules: ${casePack.qualificationRules.join('; ')}`,
        '',
        `Current status: ${input.currentStatus ?? 'unknown'}`,
        `Rule baseline: ${JSON.stringify(fallback, null, 2)}`,
        '',
        'Thread:',
        JSON.stringify(
          {
            subject: input.thread.subject,
            body: input.thread.body,
            sender: input.thread.sender ?? null,
            recipients: input.thread.recipients ?? [],
            attachments: attachmentSummary(input.thread),
          },
          null,
          2,
        ),
        '',
        'Return JSON only.',
      ].join('\n'),
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          suggestedStatus: {
            type: 'string',
            enum: [
              'inquiry_received',
              'quote_prepared',
              'quote_sent',
              'purchase_order_received',
              'awaiting_payment',
              'shipment_preparation',
              'shipment_in_progress',
              'documentation_exception',
            ],
          },
          confidence: { type: 'number' },
          reasoning: { type: 'string' },
        },
        required: ['suggestedStatus', 'confidence', 'reasoning'],
      },
    });

    return {
      workspaceId: input.workspaceId,
      strategy: 'provider_augmented',
      provider: providerResult.provider,
      model: providerResult.model,
      casePackId: input.casePackId,
      currentStatus: input.currentStatus ?? null,
      suggestedStatus: providerResult.output.suggestedStatus,
      confidence: round(clamp(providerResult.output.confidence, 0, 1)),
      reasoning: providerResult.output.reasoning || fallback.reasoning,
      missingData: fallback.missingData,
      nextActionLabels: fallback.nextActionLabels,
    };
  }
}
