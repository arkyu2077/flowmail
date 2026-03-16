import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyzeThread, rebuildAnalysisWithStatus } from '../src/engine/analyze';
import { qualifyThread } from '../src/engine/qualify';
import { JsonStateStore } from '../src/state/store';
import type {
  CasePackId,
  HandledState,
  NormalizedAttachment,
  NormalizedThread,
  StoredCase,
  StoredThreadState,
  WorkflowStatus,
} from '../src/types';

type BuildThreadOptions = {
  threadId: string;
  subject: string;
  account?: string;
  region?: string;
  latestMessageAt?: string;
  body?: string;
  sender?: string;
  recipients?: string[];
  attachments?: NormalizedAttachment[];
};

type SeedCaseOptions = {
  thread: NormalizedThread;
  casePackId?: CasePackId;
  handledState?: HandledState;
  deferUntil?: string | null;
  statusOverride?: WorkflowStatus;
};

export const buildThread = ({
  threadId,
  subject,
  account = 'Acme Corp',
  region = 'US',
  latestMessageAt = '2026-03-13T09:00:00.000Z',
  body = 'Please review the attached order documents.',
  sender = 'buyer@acme.com',
  recipients = ['ops@example.com'],
  attachments = [],
}: BuildThreadOptions): NormalizedThread => ({
  threadId,
  subject,
  account,
  region,
  latestMessageAt,
  fingerprint: `fp-${threadId}`,
  messages: [
    {
      id: `msg-${threadId}`,
      sender,
      recipients,
      sentAt: latestMessageAt,
      subject,
      body,
    },
  ],
  attachments,
});

export const createTempStore = async (casePackId: CasePackId = 'external_trade_order') => {
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowmail-test-'));
  return {
    stateDir,
    store: new JsonStateStore(stateDir, casePackId),
    cleanup: async () => {
      await fs.rm(stateDir, { recursive: true, force: true });
    },
  };
};

const createStoredThread = (
  thread: NormalizedThread,
  caseId: string,
  handledState: HandledState,
  deferUntil: string | null,
): StoredThreadState => ({
  threadId: thread.threadId,
  fingerprint: thread.fingerprint,
  subject: thread.subject,
  latestMessageAt: thread.latestMessageAt,
  caseId,
  handledState,
  deferUntil,
  lastSeenAt: thread.latestMessageAt,
});

const createStoredCase = (
  thread: NormalizedThread,
  casePackId: CasePackId,
  handledState: HandledState,
  deferUntil: string | null,
  statusOverride?: WorkflowStatus,
): StoredCase => {
  const qualification = qualifyThread(thread, casePackId);
  const initialAnalysis = analyzeThread(thread, casePackId);
  const analysis = statusOverride
    ? rebuildAnalysisWithStatus(
        thread,
        casePackId,
        initialAnalysis,
        statusOverride,
        'Test override applied.',
      )
    : initialAnalysis;
  const caseId = `case:${thread.threadId}`;

  return {
    id: caseId,
    casePackId,
    title: thread.subject,
    account: thread.account,
    region: thread.region,
    latestSubject: thread.subject,
    latestMessageAt: thread.latestMessageAt,
    handledState,
    deferUntil,
    qualification,
    analysis,
    thread,
    createdAt: thread.latestMessageAt,
    updatedAt: thread.latestMessageAt,
  };
};

export const seedCase = async (
  store: JsonStateStore,
  {
    thread,
    casePackId = 'external_trade_order',
    handledState = 'open',
    deferUntil = null,
    statusOverride,
  }: SeedCaseOptions,
) => {
  const item = createStoredCase(
    thread,
    casePackId,
    handledState,
    deferUntil,
    statusOverride,
  );
  const threadState = createStoredThread(thread, item.id, handledState, deferUntil);

  await store.update((state) => {
    state.casePackId = casePackId;
    store.upsertCase(state, item);
    store.upsertThread(state, threadState);
    return state;
  });

  return item;
};
