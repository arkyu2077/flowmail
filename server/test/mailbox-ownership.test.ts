import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMailboxOwnershipError,
  findMailboxConflict,
  normalizeMailboxAddress,
} from '../mailbox-ownership';
import type { StoredMailboxConnection } from '../store';

const baseConnection: StoredMailboxConnection = {
  id: 'conn_1',
  workspaceId: 'ws_alpha',
  provider: 'gmail',
  mode: 'read_only',
  status: 'connected',
  scopes: ['gmail.readonly'],
  emailAddress: 'owner@example.com',
  createdAt: '2026-03-13T00:00:00.000Z',
  connectedAt: '2026-03-13T00:00:00.000Z',
  lastSyncedAt: null,
  syncedCaseCount: 0,
  syncedThreadCount: 0,
  lastError: null,
  returnUrl: null,
  authSessionId: null,
  tokens: {
    accessToken: null,
    refreshToken: null,
    scope: null,
    tokenType: null,
    expiryDate: null,
  },
};

test('normalizeMailboxAddress canonicalizes mailbox identifiers', () => {
  assert.equal(normalizeMailboxAddress(' Owner@Example.com '), 'owner@example.com');
  assert.equal(normalizeMailboxAddress(''), null);
  assert.equal(normalizeMailboxAddress(null), null);
});

test('findMailboxConflict blocks the same mailbox from crossing workspace boundaries', () => {
  const conflictingConnection = findMailboxConflict(
    [
      baseConnection,
      {
        ...baseConnection,
        id: 'conn_2',
        workspaceId: 'ws_beta',
        emailAddress: 'finance@example.com',
      },
    ],
    'conn_3',
    'gmail',
    'OWNER@example.com',
    'ws_gamma',
  );

  assert.equal(conflictingConnection?.id, 'conn_1');
  assert.match(
    buildMailboxOwnershipError('gmail', 'owner@example.com', conflictingConnection?.workspaceId ?? '')
      .message,
    /already connected to workspace ws_alpha/i,
  );
});

test('findMailboxConflict allows the same workspace to reconnect its own mailbox', () => {
  const conflictingConnection = findMailboxConflict(
    [baseConnection],
    'conn_1',
    'gmail',
    'owner@example.com',
    'ws_alpha',
  );

  assert.equal(conflictingConnection, null);
});
