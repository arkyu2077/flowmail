import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { resolveFlowMailCloudProvider } from '../server/cloud/provider-registry';
import { FlowMailSimulationHarness } from '../server/simulation/harness';
import { projectRoot } from '../server/env';
import type { CasePackId } from '../src/lib/case-packs';

const parseArgs = () => {
  const args = process.argv.slice(2);
  const getArg = (flag: string): string | null => {
    const index = args.indexOf(flag);
    if (index === -1) {
      return null;
    }
    return args[index + 1] ?? null;
  };

  return {
    casePackId: (getArg('--case-pack') ?? 'external_trade_order') as CasePackId,
    count: Number.parseInt(getArg('--count') ?? '3', 10),
    difficulty: (getArg('--difficulty') ?? 'medium') as 'easy' | 'medium' | 'hard',
    outputFile: getArg('--output') ?? null,
  };
};

const main = async () => {
  const options = parseArgs();
  const resolution = resolveFlowMailCloudProvider();
  if (!resolution.provider) {
    throw new Error(
      `FlowMail cloud provider is not ready: ${resolution.reason}. Set FLOWMAIL_LLM_PROVIDER, FLOWMAIL_LLM_API_KEY, FLOWMAIL_LLM_BASE_URL, and FLOWMAIL_LLM_MODEL first.`,
    );
  }

  const harness = new FlowMailSimulationHarness(resolution.provider);
  const scenarios = await harness.generateScenarios({
    casePackId: options.casePackId,
    count: options.count,
    difficulty: options.difficulty,
  });

  const payload = {
    generatedAt: new Date().toISOString(),
    provider: resolution.providerId,
    model: resolution.model,
    casePackId: options.casePackId,
    difficulty: options.difficulty,
    scenarios,
  };

  if (options.outputFile) {
    const outputPath = path.isAbsolute(options.outputFile)
      ? options.outputFile
      : path.join(projectRoot, options.outputFile);
    await writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    console.log(`Saved ${scenarios.length} scenario(s) to ${outputPath}`);
    return;
  }

  console.log(JSON.stringify(payload, null, 2));
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Unknown simulation failure.');
  process.exitCode = 1;
});
