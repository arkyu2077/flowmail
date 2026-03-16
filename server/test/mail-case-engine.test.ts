import test from 'node:test';
import assert from 'node:assert/strict';

import { sampleCases } from '../../src/data/sampleCases';
import { sampleSaasCases } from '../../src/data/sampleSaasCases';
import type { TradeCaseRepository } from '../repository';
import type { StoredMailboxConnection, StoredWorkspaceMeta, WorkspaceRole } from '../store';
import { MailCaseEngineService } from '../services/mail-case-engine';

const createRepositoryStub = (
  workspace: StoredWorkspaceMeta,
  cases = [...sampleCases, ...sampleSaasCases],
  connections: StoredMailboxConnection[] = [],
): TradeCaseRepository =>
  ({
    listUserWorkspaces: async () => [{ ...workspace, role: 'owner' as WorkspaceRole }],
    getUserBySessionToken: async () => null,
    getWorkspaceAccessTokenByToken: async () => null,
    getWorkspaceMembership: async () => null,
    createUserWithWorkspace: async () => {
      throw new Error('Not implemented in test stub.');
    },
    loginUser: async () => {
      throw new Error('Not implemented in test stub.');
    },
    createGoogleLoginSession: async () => {
      throw new Error('Not implemented in test stub.');
    },
    getGoogleLoginSession: async () => null,
    completeGoogleLoginSession: async () => null,
    loginOrCreateGoogleUser: async () => {
      throw new Error('Not implemented in test stub.');
    },
    deleteUserSession: async () => {},
    getWorkspaceMeta: async () => workspace,
    createWorkspaceForUser: async () => {
      throw new Error('Not implemented in test stub.');
    },
    updateWorkspaceCasePack: async () => null,
    updateWorkspaceEnabledCasePacks: async () => null,
    listMailboxConnections: async () => connections,
    getMailboxConnection: async () => null,
    getMailboxConnectionByProvider: async () => null,
    createOrUpdatePendingConnection: async () => {
      throw new Error('Not implemented in test stub.');
    },
    completeAuthSession: async () => null,
    getAuthSession: async () => null,
    updateMailboxConnection: async () => null,
    saveWorkspaceCases: async () => {},
    getWorkspaceCases: async () => cases,
    listExportTargets: async () => [],
    getExportTarget: async () => null,
    listWorkspaceAccessTokens: async () => [],
    createWorkspaceAccessToken: async () => {
      throw new Error('Not implemented in test stub.');
    },
    revokeWorkspaceAccessToken: async () => null,
    upsertExportTarget: async () => {
      throw new Error('Not implemented in test stub.');
    },
  }) as TradeCaseRepository;

const baseWorkspace: StoredWorkspaceMeta = {
  id: 'ws_test',
  name: 'FlowMail Test Workspace',
  slug: 'flowmail-test-workspace',
  ownerUserId: 'user_test',
  selectedCasePackId: 'external_trade_order',
  enabledCasePacks: [
    { casePackId: 'external_trade_order', enabled: true, priority: 100 },
    { casePackId: 'saas_revenue_order', enabled: true, priority: 80 },
  ],
  createdAt: '2026-03-13T00:00:00.000Z',
};

test('MailCaseEngineService returns enabled case pack ids for a workspace', async () => {
  const service = new MailCaseEngineService(createRepositoryStub(baseWorkspace));

  const enabledCasePackIds = await service.getWorkspaceEnabledCasePackIds(baseWorkspace.id);

  assert.deepEqual(enabledCasePackIds, ['external_trade_order', 'saas_revenue_order']);
});

test('MailCaseEngineService keeps one raw mailbox store but projects the selected pack view', async () => {
  const service = new MailCaseEngineService(createRepositoryStub(baseWorkspace));

  const externalTradeProjection = await service.listWorkspaceCaseRecords(baseWorkspace.id);

  assert.equal(externalTradeProjection.casePackId, 'external_trade_order');
  assert.ok(externalTradeProjection.records.length > 0);
  assert.ok(
    externalTradeProjection.records.every((record) => record.qualification.qualified),
    'all records in the projection should qualify for the selected case pack',
  );
  assert.ok(
    externalTradeProjection.records.some((record) =>
      sampleCases.some((sampleCase) => sampleCase.id === record.id),
    ),
    'the external-trade projection should surface at least one trade sample case',
  );

  const saasWorkspace: StoredWorkspaceMeta = {
    ...baseWorkspace,
    selectedCasePackId: 'saas_revenue_order',
    enabledCasePacks: [
      { casePackId: 'external_trade_order', enabled: true, priority: 100 },
      { casePackId: 'saas_revenue_order', enabled: true, priority: 120 },
    ],
  };
  const saasService = new MailCaseEngineService(createRepositoryStub(saasWorkspace));

  const saasProjection = await saasService.listWorkspaceCaseRecords(saasWorkspace.id);

  assert.equal(saasProjection.casePackId, 'saas_revenue_order');
  assert.ok(
    saasProjection.records.some((record) =>
      sampleSaasCases.some((sampleCase) => sampleCase.id === record.id),
    ),
    'switching the selected pack should project the same raw mailbox store into the SaaS module view',
  );
  assert.notDeepEqual(
    externalTradeProjection.records.map((record) => record.id),
    saasProjection.records.map((record) => record.id),
    'changing the selected pack should produce a different case projection over the same raw mailbox store',
  );
});
