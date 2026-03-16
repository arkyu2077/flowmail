import test from 'node:test';
import assert from 'node:assert/strict';
import { deferCase, dismissCase, markHandled } from '../src/services/actions';
import { buildThread, createTempStore, seedCase } from './helpers';

test('markHandled persists handled state to the case, thread, and action log', async () => {
  const fixture = await createTempStore();

  try {
    const item = await seedCase(fixture.store, {
      thread: buildThread({
        threadId: 'thread-actions-1',
        subject: 'Purchase order PO-12345',
        body: 'Purchase order PO-12345 attached. Delivery date 2026-04-20.',
        attachments: [
          {
            id: 'att-po',
            fileName: 'purchase-order.pdf',
            mimeType: 'application/pdf',
            text: 'Purchase order PO-12345. Delivery date 2026-04-20.',
          },
        ],
      }),
    });

    const result = await markHandled(
      fixture.store,
      item.id,
      'Already reviewed by the account owner.',
    );

    assert.deepEqual(result, {
      ok: true,
      caseId: item.id,
      handledState: 'handled',
    });

    const state = await fixture.store.read();
    assert.equal(state.cases[item.id]?.handledState, 'handled');
    assert.equal(state.threads[item.thread.threadId]?.handledState, 'handled');
    assert.equal(state.actions[0]?.targetType, 'case');
    assert.equal(state.actions[0]?.targetId, item.id);
    assert.equal(state.actions[0]?.action, 'handled');
    assert.equal(state.actions[0]?.reason, 'Already reviewed by the account owner.');
    assert.equal(state.actions[0]?.actor, 'agent');
  } finally {
    await fixture.cleanup();
  }
});

test('deferCase and dismissCase update visibility state consistently', async () => {
  const fixture = await createTempStore();

  try {
    const item = await seedCase(fixture.store, {
      thread: buildThread({
        threadId: 'thread-actions-2',
        subject: 'Commercial invoice INV-5001',
        body: 'Commercial invoice INV-5001. Delivery date 2026-04-24.',
        attachments: [
          {
            id: 'att-invoice',
            fileName: 'commercial-invoice.pdf',
            mimeType: 'application/pdf',
            text: 'Commercial invoice INV-5001. Delivery date 2026-04-24.',
          },
        ],
      }),
    });

    const deferUntil = '2099-01-01T00:00:00.000Z';
    const deferred = await deferCase(
      fixture.store,
      item.id,
      deferUntil,
      'Waiting for supplier confirmation.',
    );
    assert.equal(deferred.handledState, 'deferred');
    assert.equal(deferred.deferUntil, deferUntil);

    let state = await fixture.store.read();
    assert.equal(state.cases[item.id]?.handledState, 'deferred');
    assert.equal(state.cases[item.id]?.deferUntil, deferUntil);
    assert.equal(state.threads[item.thread.threadId]?.handledState, 'deferred');

    const dismissed = await dismissCase(
      fixture.store,
      item.id,
      'Closed as duplicate thread.',
    );
    assert.equal(dismissed.handledState, 'dismissed');

    state = await fixture.store.read();
    assert.equal(state.cases[item.id]?.handledState, 'dismissed');
    assert.equal(state.cases[item.id]?.deferUntil, null);
    assert.equal(state.threads[item.thread.threadId]?.handledState, 'dismissed');
    assert.equal(state.threads[item.thread.threadId]?.deferUntil, null);
    assert.equal(state.actions[0]?.action, 'dismissed');
    assert.equal(state.actions[1]?.action, 'deferred');
  } finally {
    await fixture.cleanup();
  }
});

test('actions throw when the target case does not exist', async () => {
  const fixture = await createTempStore();

  try {
    await assert.rejects(
      () => markHandled(fixture.store, 'case:missing', null),
      /Case not found: case:missing/,
    );
  } finally {
    await fixture.cleanup();
  }
});
