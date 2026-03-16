import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeGogPayload,
  normalizeGogThreadRecord,
} from '../src/adapters/gog';

test('normalizeGogPayload handles wrapped thread arrays and infers account/region from counterparties', () => {
  const payload = {
    threads: [
      {
        threadId: 'thread-gog-1',
        messages: [
          {
            id: 'msg-1',
            from: 'FlowMail Ops <ops@flowmail.email>',
            to: 'Yuki Tanaka <buyer@tokyo-trading.jp>',
            subject: 'Earlier message',
            bodyPlain: 'Initial outreach.',
            sentAt: '2026-03-12T09:00:00.000Z',
          },
          {
            id: 'msg-2',
            from: 'Yuki Tanaka <buyer@tokyo-trading.jp>',
            to: 'FlowMail Ops <ops@flowmail.email>',
            subject: 'PO-7788 ready',
            bodyPlain: 'Please find the purchase order attached.',
            sentAt: '2026-03-13T09:00:00.000Z',
            attachments: [
              {
                id: 'att-1',
                filename: 'PO-7788.pdf',
                mimeType: 'application/pdf',
                text: 'Purchase order PO-7788. Delivery date 2026-04-18.',
              },
            ],
          },
        ],
      },
    ],
  };

  const threads = normalizeGogPayload(payload, 'ops@flowmail.email');
  assert.equal(threads.length, 1);

  const thread = threads[0];
  assert.equal(thread.threadId, 'thread-gog-1');
  assert.equal(thread.subject, 'PO-7788 ready');
  assert.equal(thread.account, 'Yuki Tanaka');
  assert.equal(thread.region, 'JP');
  assert.equal(thread.attachments.length, 1);
  assert.equal(thread.attachments[0]?.fileName, 'PO-7788.pdf');
  assert.equal(thread.attachments[0]?.id, 'att-1');
});

test('normalizeGogThreadRecord supports single-record payloads, timestamp conversion, and attachment fallbacks', () => {
  const thread = normalizeGogThreadRecord(
    {
      subject: 'Invoice 5017 overdue',
      from: 'Billing <billing@vendor.co.uk>',
      to: 'ops@flowmail.email',
      bodyText: 'Invoice 5017 remains overdue.',
      internalDate: '1760000000000',
      files: [
        {
          name: 'invoice-5017.txt',
          mime_type: 'text/plain',
          excerpt: 'Invoice 5017 remains overdue.',
        },
      ],
    },
    'ops@flowmail.email',
    'fallback-thread-id',
  );

  assert.equal(thread.threadId, 'fallback-thread-id');
  assert.equal(thread.account, 'Billing');
  assert.equal(thread.region, 'UK');
  assert.equal(thread.messages.length, 1);
  assert.equal(thread.messages[0]?.id, 'fallback-thread-id:2025-10-09T08:53:20.000Z');
  assert.equal(thread.messages[0]?.body, 'Invoice 5017 remains overdue.');
  assert.equal(thread.latestMessageAt, '2025-10-09T08:53:20.000Z');
  assert.equal(thread.attachments[0]?.id, 'fallback-thread-id:invoice-5017.txt');
  assert.equal(thread.attachments[0]?.fileName, 'invoice-5017.txt');
  assert.match(thread.fingerprint, /^[a-f0-9]{40}$/);
});
