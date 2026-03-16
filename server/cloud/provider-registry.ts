import { OpenAICompatibleStructuredOutputProvider } from './providers/openai-compatible';
import { GeminiNativeStructuredOutputProvider } from './providers/gemini-native';
import type { FlowMailCloudProviderResolution } from './types';

const normalizeProviderId = (value?: string | null): string =>
  value?.trim().toLowerCase() || 'rules-only';

export const resolveFlowMailCloudProvider = (): FlowMailCloudProviderResolution => {
  const providerId = normalizeProviderId(process.env.FLOWMAIL_LLM_PROVIDER);

  if (providerId === 'rules-only' || providerId === 'none' || providerId === 'disabled') {
    return {
      provider: null,
      providerId: 'rules-only',
      model: null,
      ready: false,
      reason: 'No cloud provider configured. FlowMail will use rule-only classification.',
    };
  }

  const apiKey = process.env.FLOWMAIL_LLM_API_KEY?.trim();
  const baseUrl = process.env.FLOWMAIL_LLM_BASE_URL?.trim() || 'https://api.openai.com/v1';
  const model =
    process.env.FLOWMAIL_LLM_MODEL?.trim() ||
    (providerId === 'gemini-native' || providerId === 'evolink-gemini-native'
      ? 'gemini-3-flash-preview'
      : 'gpt-5-nano');

  if (!apiKey) {
    return {
      provider: null,
      providerId,
      model,
      ready: false,
      reason: 'FLOWMAIL_LLM_API_KEY is missing. FlowMail will use rule-only classification.',
    };
  }

  if (providerId === 'openai-compatible' || providerId === 'openai') {
    return {
      provider: new OpenAICompatibleStructuredOutputProvider({
        provider: providerId,
        apiKey,
        baseUrl,
        model,
      }),
      providerId,
      model,
      ready: true,
      reason: `Using ${providerId} structured output provider.`,
    };
  }

  if (
    providerId === 'gemini-native' ||
    providerId === 'google-native' ||
    providerId === 'evolink-gemini-native'
  ) {
    return {
      provider: new GeminiNativeStructuredOutputProvider({
        provider: providerId,
        apiKey,
        baseUrl:
          process.env.FLOWMAIL_LLM_BASE_URL?.trim() || 'https://api.evolink.ai',
        model,
      }),
      providerId,
      model,
      ready: true,
      reason: `Using ${providerId} structured output provider.`,
    };
  }

  return {
    provider: null,
    providerId,
    model,
    ready: false,
    reason: `Unknown FLOWMAIL_LLM_PROVIDER "${providerId}". FlowMail will use rule-only classification.`,
  };
};
