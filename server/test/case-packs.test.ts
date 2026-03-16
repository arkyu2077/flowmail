import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeWorkspaceCasePackBindings } from '../../src/lib/case-packs';

test('normalizeWorkspaceCasePackBindings always keeps the selected pack enabled', () => {
  const bindings = normalizeWorkspaceCasePackBindings('external_trade_order', [
    {
      casePackId: 'external_trade_order',
      enabled: false,
      priority: 50,
    },
    {
      casePackId: 'saas_revenue_order',
      enabled: true,
      priority: 80,
    },
  ]);

  assert.equal(bindings.length, 2);
  assert.equal(bindings.find((binding) => binding.casePackId === 'external_trade_order')?.enabled, true);
  assert.equal(bindings.find((binding) => binding.casePackId === 'saas_revenue_order')?.enabled, true);
});

test('normalizeWorkspaceCasePackBindings drops unknown packs and preserves priority order', () => {
  const bindings = normalizeWorkspaceCasePackBindings('external_trade_order', [
    {
      casePackId: 'external_trade_order',
      enabled: true,
      priority: 40,
    },
    {
      casePackId: 'saas_revenue_order',
      enabled: true,
      priority: 90,
    },
    {
      casePackId: 'not_a_real_pack' as never,
      enabled: true,
      priority: 1000,
    },
  ]);

  assert.deepEqual(
    bindings.map((binding) => binding.casePackId),
    ['saas_revenue_order', 'external_trade_order'],
  );
});
