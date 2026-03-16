import test from 'node:test';
import assert from 'node:assert/strict';

import { getPluginConfig, PLUGIN_ID } from '../src/config';
import type { FlowMailPluginApi } from '../src/types';

const createApi = (config: Record<string, unknown>): FlowMailPluginApi => ({
  pluginConfig: config,
  config: {
    plugins: {
      entries: {
        [PLUGIN_ID]: {
          config,
        },
      },
    },
  },
});

test('getPluginConfig supports workflow and flowmailApiKey aliases', () => {
  const config = getPluginConfig(
    createApi({
      gmailAccount: 'ops@example.com',
      workflow: 'saas_revenue_order',
      flowmailApiKey: 'fm_test',
    }),
  );

  assert.equal(config.gmailAccount, 'ops@example.com');
  assert.equal(config.workflow, 'saas_revenue_order');
  assert.equal(config.casePackId, 'saas_revenue_order');
  assert.equal(config.flowmailApiKey, 'fm_test');
  assert.equal(config.cloudAccessToken, 'fm_test');
  assert.equal(config.cloudClassificationMode, 'low_confidence');
  assert.equal(config.cloudApiBaseUrl, 'https://flowmail.email');
});

test('getPluginConfig remains backward compatible with casePackId and cloudAccessToken', () => {
  const config = getPluginConfig(
    createApi({
      gmailAccount: 'ops@example.com',
      casePackId: 'external_trade_order',
      cloudAccessToken: 'tce_test',
      cloudApiBaseUrl: 'https://api.flowmail.test',
      cloudClassificationMode: 'off',
    }),
  );

  assert.equal(config.workflow, 'external_trade_order');
  assert.equal(config.casePackId, 'external_trade_order');
  assert.equal(config.flowmailApiKey, 'tce_test');
  assert.equal(config.cloudAccessToken, 'tce_test');
  assert.equal(config.cloudApiBaseUrl, 'https://api.flowmail.test');
  assert.equal(config.cloudClassificationMode, 'off');
});
