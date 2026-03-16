import test from 'node:test';
import assert from 'node:assert/strict';

import { createTradeCaseApp } from '../app';
import type { TradeCaseRepository } from '../repository';
import type { StoredMailboxConnection, StoredWorkspaceAccessToken, StoredWorkspaceMeta, WorkspaceRole } from '../store';

const workspace: StoredWorkspaceMeta = {
  id: 'ws_plugin',
  name: 'Plugin Workspace',
  slug: 'plugin-workspace',
  ownerUserId: 'user_owner',
  selectedCasePackId: 'external_trade_order',
  enabledCasePacks: [
    { casePackId: 'external_trade_order', enabled: true, priority: 100 },
    { casePackId: 'saas_revenue_order', enabled: true, priority: 80 },
  ],
  createdAt: '2026-03-16T00:00:00.000Z',
};

const accessToken: StoredWorkspaceAccessToken = {
  id: 'token_1',
  workspaceId: workspace.id,
  name: 'Plugin key',
  createdByUserId: 'user_owner',
  tokenHash: 'hash',
  tokenPreview: 'fm_xxx',
  scopes: ['engine', 'cloud'],
  createdAt: '2026-03-16T00:00:00.000Z',
  lastUsedAt: null,
  revokedAt: null,
};

const createRepositoryStub = (): TradeCaseRepository =>
  ({
    listUserWorkspaces: async () => [{ ...workspace, role: 'owner' as WorkspaceRole }],
    getUserBySessionToken: async () => null,
    getWorkspaceAccessTokenByToken: async (token: string) => (token === 'fm_test' ? accessToken : null),
    getWorkspaceMembership: async () => null,
    createUserWithWorkspace: async () => {
      throw new Error('Not implemented.');
    },
    loginUser: async () => {
      throw new Error('Not implemented.');
    },
    createGoogleLoginSession: async () => {
      throw new Error('Not implemented.');
    },
    getGoogleLoginSession: async () => null,
    completeGoogleLoginSession: async () => null,
    loginOrCreateGoogleUser: async () => {
      throw new Error('Not implemented.');
    },
    deleteUserSession: async () => {},
    getWorkspaceMeta: async (workspaceId: string) => (workspaceId === workspace.id ? workspace : null),
    createWorkspaceForUser: async () => {
      throw new Error('Not implemented.');
    },
    updateWorkspaceCasePack: async () => null,
    updateWorkspaceEnabledCasePacks: async () => null,
    listMailboxConnections: async (_workspaceId: string): Promise<StoredMailboxConnection[]> => [],
    getMailboxConnection: async () => null,
    getMailboxConnectionByProvider: async () => null,
    createOrUpdatePendingConnection: async () => {
      throw new Error('Not implemented.');
    },
    completeAuthSession: async () => null,
    getAuthSession: async () => null,
    updateMailboxConnection: async () => null,
    saveWorkspaceCases: async () => {},
    getWorkspaceCases: async () => [],
    listExportTargets: async () => [],
    getExportTarget: async () => null,
    listWorkspaceAccessTokens: async () => [accessToken],
    createWorkspaceAccessToken: async () => {
      throw new Error('Not implemented.');
    },
    revokeWorkspaceAccessToken: async () => null,
    upsertExportTarget: async () => {
      throw new Error('Not implemented.');
    },
  }) as TradeCaseRepository;

const withRulesOnlyProvider = async <T>(callback: () => Promise<T>) => {
  const previousProvider = process.env.FLOWMAIL_LLM_PROVIDER;
  const previousApiKey = process.env.FLOWMAIL_LLM_API_KEY;

  process.env.FLOWMAIL_LLM_PROVIDER = 'rules-only';
  delete process.env.FLOWMAIL_LLM_API_KEY;

  try {
    return await callback();
  } finally {
    if (previousProvider === undefined) {
      delete process.env.FLOWMAIL_LLM_PROVIDER;
    } else {
      process.env.FLOWMAIL_LLM_PROVIDER = previousProvider;
    }

    if (previousApiKey === undefined) {
      delete process.env.FLOWMAIL_LLM_API_KEY;
    } else {
      process.env.FLOWMAIL_LLM_API_KEY = previousApiKey;
    }
  }
};

test('plugin bootstrap resolves workspace from FlowMail API key', async () => {
  await withRulesOnlyProvider(async () => {
    const app = createTradeCaseApp({
      repository: createRepositoryStub(),
      frontendBaseUrl: 'http://localhost:3017',
      secureCookies: false,
    });

    const response = await app.request('/api/plugin/bootstrap', {
      headers: {
        Authorization: 'Bearer fm_test',
      },
    });

    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.workspaceId, workspace.id);
    assert.equal(payload.selectedCasePackId, 'external_trade_order');
    assert.equal(payload.enabledCasePacks.length, 2);
    assert.equal(payload.capabilities.provider, 'rules-only');
  });
});

test('plugin cloud classify uses token workspace without explicit workspace id', async () => {
  await withRulesOnlyProvider(async () => {
    const app = createTradeCaseApp({
      repository: createRepositoryStub(),
      frontendBaseUrl: 'http://localhost:3017',
      secureCookies: false,
    });

    const response = await app.request('/api/plugin/cloud/classify', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer fm_test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        thread: {
          subject: 'PO 10027 attached',
          body: 'Please confirm the purchase order and shipment timeline.',
          attachments: [{ fileName: 'po-10027.pdf', text: 'Purchase Order 10027' }],
        },
      }),
    });

    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.workspaceId, workspace.id);
    assert.equal(payload.strategy, 'rules_only');
    assert.ok(Array.isArray(payload.candidates));
  });
});
