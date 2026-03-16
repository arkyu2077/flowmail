import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import plugin from '../src/index';
import type { FlowMailPluginApi } from '../src/types';

test('plugin registers the expected FlowMail tool surface', async () => {
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowmail-plugin-test-'));
  const registeredTools: Array<{ name: string; execute: (...args: unknown[]) => Promise<unknown> }> = [];

  const api: FlowMailPluginApi = {
    pluginConfig: {
      gmailAccount: '',
      gogPath: 'gog',
      listCommandTemplate: 'gog gmail search --account "{{gmailAccount}}" --query "{{syncQuery}}" --limit {{maxThreads}} --json',
      threadCommandTemplate: '',
      syncQuery: 'newer_than:30d',
      casePackId: 'external_trade_order',
      workflow: 'external_trade_order',
      maxThreads: 25,
      pollIntervalMinutes: 10,
      autoPoll: false,
      stateDir,
      cloudApiBaseUrl: '',
      cloudWorkspaceId: '',
      cloudAccessToken: '',
      flowmailApiKey: '',
      cloudClassificationMode: 'off',
      cloudTimeoutMs: 2000,
    },
    registerTool: (tool) => {
      registeredTools.push({
        name: tool.name,
        execute: tool.execute as (...args: unknown[]) => Promise<unknown>,
      });
    },
  };

  try {
    plugin.register(api);

    assert.equal(plugin.id, 'openclaw-flowmail');
    assert.equal(plugin.name, 'FlowMail');
    assert.deepEqual(
      registeredTools.map((tool) => tool.name),
      [
        'flowmail_status',
        'flowmail_sync',
        'flowmail_list_cases',
        'flowmail_get_case',
        'flowmail_list_stuck_cases',
        'flowmail_list_missing_documents',
        'flowmail_mark_handled',
        'flowmail_defer_case',
        'flowmail_dismiss_case',
        'flowmail_draft_reply',
      ],
    );

    const statusTool = registeredTools.find((tool) => tool.name === 'flowmail_status');
    assert.ok(statusTool);
    const result = await statusTool!.execute('call-1', {});
    const details = (result as { details: { syncReady: boolean; configWarning: string | null } }).details;

    assert.equal(details.syncReady, false);
    assert.match(details.configWarning ?? '', /gmailAccount/);
  } finally {
    await fs.rm(stateDir, { recursive: true, force: true });
  }
});
