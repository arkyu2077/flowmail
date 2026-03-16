import type {
  StructuredGenerationInput,
  StructuredGenerationResult,
  StructuredOutputProvider,
} from '../types';

export interface OpenAICompatibleProviderOptions {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

const extractTextContent = (content: unknown): string => {
  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') {
          return item;
        }
        if (item && typeof item === 'object' && 'text' in item && typeof item.text === 'string') {
          return item.text;
        }
        return '';
      })
      .join('\n');
  }

  return '';
};

const extractFirstJsonObject = (value: string): string => {
  const trimmed = value.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    return trimmed;
  }

  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('The provider did not return a JSON object.');
  }

  return trimmed.slice(start, end + 1);
};

export class OpenAICompatibleStructuredOutputProvider implements StructuredOutputProvider {
  readonly provider: string;
  readonly model: string;

  constructor(private readonly options: OpenAICompatibleProviderOptions) {
    this.provider = options.provider;
    this.model = options.model;
  }

  async generateObject<TOutput>(
    input: StructuredGenerationInput<TOutput>,
  ): Promise<StructuredGenerationResult<TOutput>> {
    const response = await fetch(`${this.options.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.options.apiKey}`,
      },
      body: JSON.stringify({
        model: this.options.model,
        temperature: input.temperature ?? 0,
        messages: [
          {
            role: 'system',
            content: `${input.systemPrompt}\n\nReturn a single JSON object that matches the provided schema exactly.`,
          },
          {
            role: 'user',
            content: input.userPrompt,
          },
        ],
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(
        `${this.options.provider} chat completion failed with ${response.status}: ${body || response.statusText}`,
      );
    }

    const payload = (await response.json()) as {
      choices?: Array<{
        message?: {
          content?: unknown;
        };
      }>;
    };
    const rawText = extractTextContent(payload.choices?.[0]?.message?.content);
    const parsed = JSON.parse(extractFirstJsonObject(rawText)) as TOutput;

    return {
      provider: this.provider,
      model: this.model,
      output: parsed,
      rawText,
    };
  }
}
