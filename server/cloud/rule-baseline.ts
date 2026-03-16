import { randomUUID } from 'node:crypto';
import { analyzeCase } from '../../src/lib/analysis';
import { casePacks, getCasePackById, type CasePackId } from '../../src/lib/case-packs';
import { analyzeCaseQualification } from '../../src/lib/qualification';
import type { TradeCase } from '../../src/types';
import type {
  CasePackCandidateDecision,
  CloudThreadInput,
  ReviewStatusResult,
} from './types';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const round = (value: number): number => Math.round(value * 100) / 100;

export const getDefaultCandidateCasePacks = (): CasePackId[] =>
  casePacks.filter((item) => item.status === 'active' || item.status === 'ready').map((item) => item.id);

export const buildSyntheticTradeCase = (thread: CloudThreadInput): TradeCase => {
  const sentAt = thread.sentAt ?? new Date().toISOString();
  const sender = thread.sender?.trim() || 'unknown@flowmail.local';
  const recipients =
    thread.recipients?.map((item) => item.trim()).filter(Boolean) ?? [];

  return {
    id: `cloud-case-${randomUUID()}`,
    label: thread.subject?.trim() || 'Imported email thread',
    account: thread.account?.trim() || sender,
    region: thread.region?.trim() || 'Unknown',
    messages: [
      {
        id: `cloud-msg-${randomUUID()}`,
        sender,
        recipients,
        sentAt,
        subject: thread.subject?.trim() || 'Imported email thread',
        body: thread.body?.trim() || '',
      },
    ],
    attachments: (thread.attachments ?? []).map((attachment, index) => ({
      id: `cloud-attachment-${index + 1}`,
      fileName: attachment.fileName?.trim() || `attachment-${index + 1}`,
      mimeType: attachment.mimeType?.trim() || 'application/octet-stream',
      text: attachment.text?.trim() || '',
    })),
  };
};

const toRuleConfidence = (qualified: boolean, score: number, attachmentCount: number): number => {
  if (qualified) {
    return round(clamp(0.48 + score * 0.08 + attachmentCount * 0.03, 0.51, 0.97));
  }

  return round(clamp(0.08 + score * 0.04 + attachmentCount * 0.01, 0.05, 0.49));
};

export const buildRuleCandidateDecision = (
  tradeCase: TradeCase,
  casePackId: CasePackId,
): CasePackCandidateDecision => {
  const qualification = analyzeCaseQualification(tradeCase, casePackId);
  const analysis = analyzeCase(tradeCase, casePackId);
  const casePack = getCasePackById(casePackId);

  return {
    casePackId,
    qualified: qualification.qualified,
    confidence: toRuleConfidence(
      qualification.qualified,
      qualification.score,
      tradeCase.attachments.length,
    ),
    reasoning: qualification.qualified
      ? `Rules matched ${qualification.rule}. ${casePack.name} fit is supported by ${qualification.matchedKeywords.slice(0, 3).join(', ') || 'document evidence'}.`
      : `Rules rejected the thread for ${casePack.name}. Strongest evidence was ${qualification.matchedKeywords.slice(0, 2).join(', ') || 'insufficient matching signals'}.`,
    workflowStatus: analysis.status,
    missingData: analysis.missingData,
    matchedKeywords: qualification.matchedKeywords,
    matchedDocTypes: qualification.matchedDocTypes,
  };
};

export const buildRuleBaselineCandidates = (
  thread: CloudThreadInput,
  casePackCandidates: CasePackId[],
): {
  tradeCase: TradeCase;
  candidates: CasePackCandidateDecision[];
} => {
  const tradeCase = buildSyntheticTradeCase(thread);
  const candidates = casePackCandidates
    .map((casePackId) => buildRuleCandidateDecision(tradeCase, casePackId))
    .sort((left, right) => {
      if (right.qualified !== left.qualified) {
        return Number(right.qualified) - Number(left.qualified);
      }
      return right.confidence - left.confidence;
    });

  return {
    tradeCase,
    candidates,
  };
};

export const buildRuleStatusReview = (
  workspaceId: string,
  casePackId: CasePackId,
  thread: CloudThreadInput,
  currentStatus: ReviewStatusResult['currentStatus'],
): ReviewStatusResult => {
  const tradeCase = buildSyntheticTradeCase(thread);
  const analysis = analyzeCase(tradeCase, casePackId);

  return {
    workspaceId,
    strategy: 'rules_only',
    provider: 'rules',
    model: null,
    casePackId,
    currentStatus,
    suggestedStatus: analysis.status,
    confidence: round(currentStatus === analysis.status ? 0.84 : 0.71),
    reasoning:
      currentStatus === analysis.status
        ? 'Rule-based status inference confirms the current workflow stage.'
        : 'Rule-based status inference suggests a different workflow stage from the current status.',
    missingData: analysis.missingData,
    nextActionLabels: analysis.nextActions.map((item) => item.label),
  };
};
