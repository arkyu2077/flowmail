import { getThreadDetail, listMailboxThreads } from '../adapters/gog';
import { FlowMailCloudClient } from '../cloud/client';
import { analyzeThread, rebuildAnalysisWithStatus } from '../engine/analyze';
import { qualifyThread } from '../engine/qualify';
import type {
  FlowMailPluginApi,
  NormalizedThread,
  PluginConfig,
  StoredCase,
  StoredThreadState,
  SyncReport,
} from '../types';
import { JsonStateStore } from '../state/store';

const nowIso = () => new Date().toISOString();

const buildCaseId = (threadId: string): string => `case:${threadId}`;

const stringifyError = (value: unknown): string => {
  if (value instanceof Error) {
    return value.message;
  }
  return String(value);
};

export interface SyncMailboxCloudClient {
  shouldClassify: ReturnType<typeof createDefaultCloudClient>['shouldClassify'];
  classifyQualification: ReturnType<typeof createDefaultCloudClient>['classifyQualification'];
  shouldReviewStatus: ReturnType<typeof createDefaultCloudClient>['shouldReviewStatus'];
  reviewStatus: ReturnType<typeof createDefaultCloudClient>['reviewStatus'];
}

export interface SyncMailboxDependencies {
  listMailboxThreads: typeof listMailboxThreads;
  getThreadDetail: typeof getThreadDetail;
  createCloudClient: (config: PluginConfig) => SyncMailboxCloudClient;
}

const createDefaultCloudClient = (config: PluginConfig) => new FlowMailCloudClient(config);

const defaultDependencies: SyncMailboxDependencies = {
  listMailboxThreads,
  getThreadDetail,
  createCloudClient: createDefaultCloudClient,
};

export const syncMailbox = async (
  api: FlowMailPluginApi,
  config: PluginConfig,
  store: JsonStateStore,
  dependencies: SyncMailboxDependencies = defaultDependencies,
): Promise<SyncReport> => {
  const listedThreads = await dependencies.listMailboxThreads(config);
  const cloudClient = dependencies.createCloudClient(config);
  let qualifiedCaseCount = 0;
  let changedCaseCount = 0;
  let dismissedCaseCount = 0;

  const detailedThreads: NormalizedThread[] = [];
  for (const listed of listedThreads) {
    try {
      const detail = await dependencies.getThreadDetail(config, listed.threadId);
      detailedThreads.push(detail ?? listed);
    } catch (error) {
      const message = `[flowmail] failed to fetch thread detail ${listed.threadId}: ${stringifyError(error)}`;
      api.logger?.warn?.(message);
      api.log?.warn?.('[flowmail] failed to fetch thread detail', listed.threadId, error);
      detailedThreads.push(listed);
    }
  }

  const evaluatedThreads: Array<{
    thread: NormalizedThread;
    qualification: ReturnType<typeof qualifyThread>;
    analysis: ReturnType<typeof analyzeThread> | null;
  }> = [];

  for (const thread of detailedThreads) {
    let qualification = qualifyThread(thread, config.casePackId);
    if (cloudClient.shouldClassify(qualification)) {
      try {
        qualification = await cloudClient.classifyQualification(
          thread,
          config.casePackId,
          qualification,
        );
      } catch (error) {
        api.log?.warn?.('[flowmail] cloud classify fallback to local rules', thread.threadId, error);
      }
    }

    let analysis = qualification.qualified ? analyzeThread(thread, config.casePackId) : null;
    if (analysis && cloudClient.shouldReviewStatus(qualification, analysis)) {
      try {
        const review = await cloudClient.reviewStatus(
          thread,
          config.casePackId,
          analysis.status,
        );
        if (review.suggestedStatus !== analysis.status) {
          analysis = rebuildAnalysisWithStatus(
            thread,
            config.casePackId,
            analysis,
            review.suggestedStatus,
            `Cloud review: ${review.reasoning}`,
          );
        }
      } catch (error) {
        api.log?.warn?.('[flowmail] cloud status review fallback to local analysis', thread.threadId, error);
      }
    }

    evaluatedThreads.push({
      thread,
      qualification,
      analysis,
    });
  }

  const syncedAt = nowIso();
  await store
    .update((state) => {
      state.casePackId = config.casePackId;
      state.lastSyncAt = syncedAt;
      state.lastSyncError = null;
      state.lastSyncThreadCount = evaluatedThreads.length;

      for (const { thread, qualification, analysis } of evaluatedThreads) {
        const existingThread = state.threads[thread.threadId];
        const threadState: StoredThreadState = {
          threadId: thread.threadId,
          fingerprint: thread.fingerprint,
          subject: thread.subject,
          latestMessageAt: thread.latestMessageAt,
          caseId: existingThread?.caseId ?? null,
          handledState: existingThread?.handledState ?? 'open',
          deferUntil: existingThread?.deferUntil ?? null,
          lastSeenAt: syncedAt,
        };

        if (!qualification.qualified) {
          store.upsertThread(state, threadState);
          continue;
        }

        qualifiedCaseCount += 1;
        if (!analysis) {
          store.upsertThread(state, threadState);
          continue;
        }

        const caseId = buildCaseId(thread.threadId);
        const existingCase = state.cases[caseId];
        const handledState = existingCase?.handledState ?? threadState.handledState;
        const deferUntil = existingCase?.deferUntil ?? threadState.deferUntil;

        const nextCase: StoredCase = {
          id: caseId,
          casePackId: config.casePackId,
          title: `${thread.account} / ${thread.subject}`,
          account: thread.account,
          region: thread.region,
          latestSubject: thread.subject,
          latestMessageAt: thread.latestMessageAt,
          handledState,
          deferUntil,
          qualification,
          analysis,
          thread,
          createdAt: existingCase?.createdAt ?? syncedAt,
          updatedAt: syncedAt,
        };

        const changed =
          !existingCase ||
          existingCase.thread.fingerprint !== thread.fingerprint ||
          existingCase.analysis.status !== analysis.status ||
          existingCase.handledState !== handledState;

        if (changed) {
          changedCaseCount += 1;
        }

        if (handledState === 'dismissed') {
          dismissedCaseCount += 1;
        }

        threadState.caseId = caseId;
        threadState.handledState = handledState;
        threadState.deferUntil = deferUntil;
        store.upsertThread(state, threadState);
        store.upsertCase(state, nextCase);
      }

      state.lastSyncQualifiedCount = qualifiedCaseCount;
      return state;
    })
    .catch(async (error: Error) => {
      await store.update((state) => ({
        ...state,
        lastSyncError: error.message,
      }));
      throw error;
    });

  return {
    mailbox: config.gmailAccount,
    syncedThreadCount: evaluatedThreads.length,
    changedCaseCount,
    qualifiedCaseCount,
    dismissedCaseCount,
    storePath: store.getStateFilePath(),
    lastSyncAt: syncedAt,
  };
};
