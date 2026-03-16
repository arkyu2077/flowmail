import test from 'node:test';
import assert from 'node:assert/strict';
import { FlowMailCloudClient } from '../src/cloud/client';
import type {
  NormalizedThread,
  PluginConfig,
  QualificationResult,
} from '../src/types';

const createConfig = (patch: Partial<PluginConfig> = {}): PluginConfig => ({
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
  stateDir: '/tmp/flowmail-test',
  cloudApiBaseUrl: 'https://flowmail.email',
  cloudAccessToken: 'tce_test',
  flowmailApiKey: 'tce_test',
  cloudClassificationMode: 'low_confidence',
  cloudTimeoutMs: 2000,
  ...patch,
});

const sampleThread: NormalizedThread = {
  threadId: 'thread-1',
  subject: 'Quote request for 500 pcs',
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
      subject: 'Quote request for 500 pcs',
      body: 'Please share your quote and lead time for 500 pcs.',
    },
  ],
  attachments: [],
};

const lowConfidenceQualification: QualificationResult = {
  qualified: true,
  score: 5,
  rule: 'keyword_density',
  explanation: 'Multiple trade workflow signals were found in the thread.',
  matchedKeywords: ['quote', 'shipment'],
  matchedDocTypes: [],
};

test('FlowMailCloudClient is disabled when cloud configuration is missing', () => {
  const client = new FlowMailCloudClient(
    createConfig({
      cloudApiBaseUrl: '',
      cloudAccessToken: '',
      flowmailApiKey: '',
      cloudClassificationMode: 'off',
    }),
  );

  assert.equal(client.isEnabled(), false);
  assert.equal(client.shouldClassify(lowConfidenceQualification), false);
});

test('FlowMailCloudClient merges cloud classify results into qualification', async () => {
  const originalFetch = globalThis.fetch;
  const seenUrls: string[] = [];
  globalThis.fetch = (async (input) => {
    const url = String(input);
    seenUrls.push(url);
    if (url.endsWith('/api/plugin/bootstrap')) {
      return new Response(
        JSON.stringify({
          workspaceId: 'ws_test',
          selectedCasePackId: 'external_trade_order',
          enabledCasePacks: [{ casePackId: 'external_trade_order', enabled: true, priority: 100 }],
          capabilities: {
            provider: 'openai-compatible',
            model: 'gpt-5-nano',
            ready: true,
            fallbackStrategy: 'rules_only',
            supportedTasks: ['classify_case_pack', 'review_case_status'],
            reason: 'ready',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(
      JSON.stringify({
        workspaceId: 'ws_test',
        strategy: 'provider_augmented',
        provider: 'openai-compatible',
        model: 'gpt-5-nano',
        selectedCasePackId: 'external_trade_order',
        qualified: true,
        confidence: 0.91,
        reasoning: 'The attachment and subject strongly indicate a trade quote workflow.',
        candidates: [
          {
            casePackId: 'external_trade_order',
            qualified: true,
            confidence: 0.91,
            reasoning: 'Strong trade indicators.',
            matchedKeywords: ['quote', 'lead time'],
            matchedDocTypes: ['quote'],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const client = new FlowMailCloudClient(createConfig());
    const result = await client.classifyQualification(
      sampleThread,
      'external_trade_order',
      lowConfidenceQualification,
    );

    assert.equal(result.qualified, true);
    assert.equal(result.explanation, 'The attachment and subject strongly indicate a trade quote workflow.');
    assert.ok(result.score >= 9);
    assert.deepEqual(result.matchedKeywords.sort(), ['lead time', 'quote', 'shipment'].sort());
    assert.deepEqual(result.matchedDocTypes, ['quote']);
    assert.deepEqual(seenUrls, [
      'https://flowmail.email/api/plugin/bootstrap',
      'https://flowmail.email/api/plugin/cloud/classify',
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
