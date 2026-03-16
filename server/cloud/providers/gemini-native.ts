import type {
  StructuredGenerationInput,
  StructuredGenerationResult,
  StructuredOutputProvider,
} from '../types';

export interface GeminiNativeProviderOptions {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

const extractTextFromCandidates = (payload: unknown): string => {
  if (!payload || typeof payload !== 'object' || !('candidates' in payload)) {
    throw new Error('Gemini native provider did not return any candidates.');
  }

  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const firstCandidate = candidates[0];
  if (!firstCandidate || typeof firstCandidate !== 'object' || !('content' in firstCandidate)) {
    throw new Error('Gemini native provider returned an empty candidate set.');
  }

  const content = firstCandidate.content;
  if (!content || typeof content !== 'object' || !('parts' in content)) {
    throw new Error('Gemini native provider returned a candidate without content.');
  }

  const parts = Array.isArray(content.parts) ? content.parts : [];
  const text = parts
    .map((part: unknown) =>
      part && typeof part === 'object' && 'text' in part && typeof part.text === 'string'
        ? part.text
        : '',
    )
    .join('\n')
    .trim();

  if (!text) {
    throw new Error('Gemini native provider returned no text content.');
  }

  return text;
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

export class GeminiNativeStructuredOutputProvider implements StructuredOutputProvider {
  readonly provider: string;
  readonly model: string;

  constructor(private readonly options: GeminiNativeProviderOptions) {
    this.provider = options.provider;
    this.model = options.model;
  }

  async generateObject<TOutput>(
    input: StructuredGenerationInput<TOutput>,
  ): Promise<StructuredGenerationResult<TOutput>> {
    const endpoint = `${this.options.baseUrl.replace(/\/$/, '')}/v1beta/models/${this.options.model}:generateContent`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': this.options.apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: [
                  input.systemPrompt,
                  '',
                  input.userPrompt,
                  '',
                  'Return a single JSON object that matches the requested schema exactly.',
                ].join('\n'),
              },
            ],
          },
        ],
        generationConfig: {
          temperature: input.temperature ?? 0,
          responseMimeType: 'application/json',
          responseSchema: input.schema,
        },
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(
        `${this.options.provider} generateContent failed with ${response.status}: ${body || response.statusText}`,
      );
    }

    const payload = (await response.json()) as unknown;
    const rawText = extractTextFromCandidates(payload);
    const parsed = JSON.parse(extractFirstJsonObject(rawText)) as TOutput;

    return {
      provider: this.provider,
      model: this.model,
      output: parsed,
      rawText,
    };
  }
}
