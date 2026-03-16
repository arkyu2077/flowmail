import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { syncMailbox, type SyncMailboxDependencies } from '../src/services/sync';
import { JsonStateStore } from '../src/state/store';
import type {
  FlowMailPluginApi,
  NormalizedThread,
  PluginConfig,
  QualificationResult,
  WorkflowStatus,
} from '../src/types';

const createConfig = (stateDir: string): PluginConfig => ({
  gmailAccount: 'ops@example.com',
  gogPath: 'gog',
  listCommandTemplate: 'gog list',
  threadCommandTemplate: 'gog get',
  syncQuery: 'newer_than:30d',
  casePackId: 'external_trade_order',
  workflow: 'external_trade_order',
  maxThreads: 25,
  pollIntervalMinutes: 10,
  autoPoll: false,
  stateDir,
  cloudApiBaseUrl: 'https://flowmail.email',
  cloudAccessToken: 'tce_test',
  flowmailApiKey: 'tce_test',
  cloudClassificationMode: 'low_confidence',
  cloudTimeoutMs: 2000,
});

const sampleThread: NormalizedThread = {
  threadId: 'thread-1',
  subject: 'RFQ shipment update',
  account: 'Acme',
  region: 'US',
  latestMessageAt: '2026-03-13T09:00:00.000Z',
  fingerprint: 'fp-1',
  messages: [
    {
      id: 'msg-1',
      sender: 'buyer@acme.com',
      recipients: ['ops@example.com'],
      sentAt: '2026-03-13T09:00:00.000Z',
      subject: 'RFQ shipment update',
      body: 'Please confirm lead time and shipment timing for the quote.',
    },
  ],
  attachments: [
    {
      id: 'att-1',
      fileName: 'quote.pdf',
      mimeType: 'application/pdf',
      text: 'Quotation for 500 pcs. Lead time 14 days.',
    },
  ],
};

const qualification: QualificationResult = {
  qualified: true,
  score: 5,
  rule: 'keyword_attachment',
  explanation: 'Trade workflow language plus at least one attachment was found.',
  matchedKeywords: ['quote', 'shipment'],
  matchedDocTypes: [],
};

const createApi = (): FlowMailPluginApi => ({
  log: {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  },
});

const createDependencies = (
  status: WorkflowStatus,
): SyncMailboxDependencies => ({
  listMailboxThreads: async () => [sampleThread],
  getThreadDetail: async () => sampleThread,
  createCloudClient: () => ({
    shouldClassify: () => true,
    classifyQualification: async () => qualification,
    shouldReviewStatus: () => true,
    reviewStatus: async () => ({
      suggestedStatus: status,
      confidence: 0.93,
      reasoning: 'Cloud review found a later workflow stage.',
    }),
  }),
});

test('syncMailbox persists cloud-reviewed workflow status into local state', async () => {
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowmail-sync-test-'));
  const store = new JsonStateStore(stateDir, 'external_trade_order');

  try {
    const report = await syncMailbox(
      createApi(),
      createConfig(stateDir),
      store,
      createDependencies('awaiting_payment'),
    );

    assert.equal(report.syncedThreadCount, 1);
    assert.equal(report.qualifiedCaseCount, 1);

    const state = await store.read();
    const savedCase = state.cases['case:thread-1'];
    assert.ok(savedCase);
    assert.equal(savedCase.analysis.status, 'awaiting_payment');
    assert.match(savedCase.analysis.summary, /Cloud review:/);
    assert.equal(savedCase.thread.threadId, 'thread-1');
  } finally {
    await fs.rm(stateDir, { recursive: true, force: true });
  }
});
