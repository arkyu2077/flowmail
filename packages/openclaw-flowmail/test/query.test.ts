import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCase,
  listCases,
  listMissingDocuments,
  listStuckCases,
  readStatus,
} from '../src/services/query';
import { buildThread, createTempStore, seedCase } from './helpers';

test('listCases hides handled and active deferred cases, while preserving newest-first order', async () => {
  const fixture = await createTempStore();

  try {
    const openCase = await seedCase(fixture.store, {
      thread: buildThread({
        threadId: 'thread-query-open',
        subject: 'Packing list request',
        latestMessageAt: '2026-03-13T09:00:00.000Z',
        body: 'Packing list needed before shipment.',
        attachments: [
          {
            id: 'att-pack',
            fileName: 'packing-list.pdf',
            mimeType: 'application/pdf',
            text: 'Packing list and ship date 2026-04-21.',
          },
        ],
      }),
      statusOverride: 'shipment_preparation',
    });

    await seedCase(fixture.store, {
      thread: buildThread({
        threadId: 'thread-query-handled',
        subject: 'Handled RFQ',
        latestMessageAt: '2026-03-13T08:00:00.000Z',
        body: 'Quote already sent.',
      }),
      handledState: 'handled',
    });

    await seedCase(fixture.store, {
      thread: buildThread({
        threadId: 'thread-query-deferred',
        subject: 'Deferred invoice follow-up',
        latestMessageAt: '2026-03-13T10:00:00.000Z',
        body: 'Need to revisit once finance responds.',
      }),
      handledState: 'deferred',
      deferUntil: '2099-01-01T00:00:00.000Z',
    });

    const staleDeferredCase = await seedCase(fixture.store, {
      thread: buildThread({
        threadId: 'thread-query-stale-deferred',
        subject: 'Stale deferred case',
        latestMessageAt: '2026-03-13T07:30:00.000Z',
        body: 'The old defer date has already passed.',
      }),
      handledState: 'deferred',
      deferUntil: '2020-01-01T00:00:00.000Z',
      statusOverride: 'quote_prepared',
    });

    const items = await listCases(fixture.store);

    assert.deepEqual(
      items.map((item) => item.id),
      [openCase.id, staleDeferredCase.id],
    );
    assert.equal(items[0]?.latestMessageAt, '2026-03-13T09:00:00.000Z');
    assert.equal(items[1]?.latestMessageAt, '2026-03-13T07:30:00.000Z');
  } finally {
    await fixture.cleanup();
  }
});

test('query helpers expose filtered, stuck, missing-document, and status views', async () => {
  const fixture = await createTempStore();

  try {
    const awaitingPayment = await seedCase(fixture.store, {
      thread: buildThread({
        threadId: 'thread-query-awaiting',
        subject: 'PO confirmation',
        latestMessageAt: '2026-03-13T09:30:00.000Z',
        body: 'Purchase order PO-2048 attached. Please confirm payment timeline.',
        attachments: [
          {
            id: 'att-po',
            fileName: 'purchase-order.pdf',
            mimeType: 'application/pdf',
            text: 'Purchase order PO-2048. Awaiting payment confirmation.',
          },
        ],
      }),
      statusOverride: 'awaiting_payment',
    });

    const docException = await seedCase(fixture.store, {
      thread: buildThread({
        threadId: 'thread-query-doc-ex',
        subject: 'Shipment schedule issue',
        latestMessageAt: '2026-03-13T08:30:00.000Z',
        body: 'Shipment booked but the bill of lading is still missing.',
      }),
      statusOverride: 'documentation_exception',
    });

    const filtered = await listCases(fixture.store, {
      status: 'awaiting_payment',
      missingOnly: true,
    });
    assert.deepEqual(filtered.map((item) => item.id), [awaitingPayment.id]);
    assert.ok(filtered[0]?.missingData.includes('Delivery date'));

    const stuck = await listStuckCases(fixture.store);
    assert.deepEqual(
      stuck.map((item) => item.id).sort(),
      [awaitingPayment.id, docException.id].sort(),
    );

    const missingDocs = await listMissingDocuments(fixture.store);
    assert.deepEqual(
      missingDocs.map((item) => item.id).sort(),
      [awaitingPayment.id, docException.id].sort(),
    );
    assert.ok(missingDocs.every((item) => item.missingData.length > 0));

    const status = await readStatus(fixture.store);
    assert.equal(status.casePack, 'External Trade Order');
    assert.equal(status.totalCases, 2);
    assert.equal(status.visibleCases, 2);
    assert.equal(status.trackedThreads, 2);

    const fullCase = await getCase(fixture.store, awaitingPayment.id);
    assert.ok(fullCase);
    assert.equal(fullCase?.statusLabel, 'Awaiting payment');

    const missingCase = await getCase(fixture.store, 'case:missing');
    assert.equal(missingCase, null);
  } finally {
    await fixture.cleanup();
  }
});
