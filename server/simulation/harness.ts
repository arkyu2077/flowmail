import {
  casePacks,
  getCasePackById,
  type CasePackId,
} from '../../src/lib/case-packs';
import type { WorkflowStatus } from '../../src/types';
import type { StructuredOutputProvider } from '../cloud/types';

export interface SimulationThread {
  subject: string;
  body: string;
  sender: string;
  recipients: string[];
  attachments: Array<{
    fileName: string;
    mimeType: string;
    text: string;
  }>;
}

export interface SimulationScenario {
  title: string;
  thread: SimulationThread;
  expectedCasePackId: CasePackId;
  expectedStatus: WorkflowStatus;
  notes: string[];
}

export interface GenerateSimulationScenariosInput {
  casePackId: CasePackId;
  count: number;
  difficulty?: 'easy' | 'medium' | 'hard';
}

const workflowStatusEnum: WorkflowStatus[] = [
  'inquiry_received',
  'quote_prepared',
  'quote_sent',
  'purchase_order_received',
  'awaiting_payment',
  'shipment_preparation',
  'shipment_in_progress',
  'documentation_exception',
];

export class FlowMailSimulationHarness {
  constructor(private readonly provider: StructuredOutputProvider) {}

  async generateScenarios(
    input: GenerateSimulationScenariosInput,
  ): Promise<SimulationScenario[]> {
    const casePack = getCasePackById(input.casePackId);
    const count = Math.max(1, Math.min(input.count, 10));

    const result = await this.provider.generateObject<{
      scenarios: SimulationScenario[];
    }>({
      schemaName: 'flowmail_simulation_scenarios',
      temperature: 0.4,
      systemPrompt:
        'You generate realistic business email threads for FlowMail classification testing. Return only structured JSON. Make the threads plausible, varied, and useful for workflow-state evaluation.',
      userPrompt: [
        `Case pack: ${casePack.id}`,
        `Name: ${casePack.name}`,
        `Description: ${casePack.description}`,
        `Qualification rules: ${casePack.qualificationRules.join('; ')}`,
        `Examples: ${casePack.examples.join(', ')}`,
        `Difficulty: ${input.difficulty ?? 'medium'}`,
        `Count: ${count}`,
        '',
        'Generate email-thread scenarios that are likely to match this case pack.',
        'Each scenario must include one main thread body and optional attachment text.',
        'Use realistic business senders, subjects, and structured attachment snippets.',
      ].join('\n'),
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          scenarios: {
            type: 'array',
            minItems: count,
            maxItems: count,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                title: { type: 'string' },
                expectedCasePackId: {
                  type: 'string',
                  enum: casePacks.map((pack) => pack.id),
                },
                expectedStatus: {
                  type: 'string',
                  enum: workflowStatusEnum,
                },
                notes: {
                  type: 'array',
                  items: { type: 'string' },
                },
                thread: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    subject: { type: 'string' },
                    body: { type: 'string' },
                    sender: { type: 'string' },
                    recipients: {
                      type: 'array',
                      items: { type: 'string' },
                    },
                    attachments: {
                      type: 'array',
                      items: {
                        type: 'object',
                        additionalProperties: false,
                        properties: {
                          fileName: { type: 'string' },
                          mimeType: { type: 'string' },
                          text: { type: 'string' },
                        },
                        required: ['fileName', 'mimeType', 'text'],
                      },
                    },
                  },
                  required: ['subject', 'body', 'sender', 'recipients', 'attachments'],
                },
              },
              required: [
                'title',
                'thread',
                'expectedCasePackId',
                'expectedStatus',
                'notes',
              ],
            },
          },
        },
        required: ['scenarios'],
      },
    });

    return result.output.scenarios;
  }
}
