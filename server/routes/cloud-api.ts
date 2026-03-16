import type { Context, Hono } from 'hono';
import type {
  CloudCapabilitiesResponse,
  CloudClassifyThreadRequest,
  CloudClassifyThreadResponse,
  CloudReviewStatusRequest,
  CloudReviewStatusResponse,
} from '../../src/api/contracts';
import type { CasePackId } from '../../src/lib/case-packs';
import type { AppVariables } from '../app';
import type { FlowMailCloudService } from '../cloud/flowmail-cloud-service';

export interface RegisterFlowMailCloudRoutesOptions {
  app: Hono<{ Variables: AppVariables }>;
  cloudService: FlowMailCloudService;
  getWorkspaceEnabledCasePackIds: (workspaceId: string) => Promise<CasePackId[]>;
  requireCloudScope: (
    context: Context<{ Variables: AppVariables }>,
    requiredScopes: string[],
  ) => Response | null;
}

export const registerFlowMailCloudRoutes = ({
  app,
  cloudService,
  getWorkspaceEnabledCasePackIds,
  requireCloudScope,
}: RegisterFlowMailCloudRoutesOptions) => {
  app.get('/api/workspaces/:workspaceId/cloud/capabilities', async (context) => {
    const authError = requireCloudScope(context, ['engine', 'cloud', 'cloud:classify']);
    if (authError) {
      return authError;
    }

    const response: CloudCapabilitiesResponse = {
      workspaceId: context.req.param('workspaceId'),
      capabilities: cloudService.getCapabilities(),
    };
    return context.json(response);
  });

  app.post('/api/workspaces/:workspaceId/cloud/classify', async (context) => {
    const authError = requireCloudScope(context, ['engine', 'cloud', 'cloud:classify']);
    if (authError) {
      return authError;
    }

    const body = (await context.req.json().catch(() => ({}))) as Partial<CloudClassifyThreadRequest>;
    if (!body.thread?.subject?.trim() || !body.thread.body?.trim()) {
      return context.json({ error: 'Provide thread.subject and thread.body.' }, 400);
    }

    const response = await cloudService.classifyCasePack({
      workspaceId: context.req.param('workspaceId'),
      thread: body.thread,
      casePackCandidates:
        (body.casePackCandidates as CasePackId[] | undefined) ??
        (await getWorkspaceEnabledCasePackIds(context.req.param('workspaceId'))),
    });

    return context.json(response satisfies CloudClassifyThreadResponse);
  });

  app.post('/api/workspaces/:workspaceId/cloud/review-status', async (context) => {
    const authError = requireCloudScope(context, ['engine', 'cloud', 'cloud:review-status']);
    if (authError) {
      return authError;
    }

    const body = (await context.req.json().catch(() => ({}))) as Partial<CloudReviewStatusRequest>;
    if (!body.casePackId || !body.thread?.subject?.trim() || !body.thread.body?.trim()) {
      return context.json({ error: 'Provide casePackId, thread.subject, and thread.body.' }, 400);
    }

    const response = await cloudService.reviewStatus({
      workspaceId: context.req.param('workspaceId'),
      casePackId: body.casePackId,
      currentStatus: body.currentStatus ?? null,
      thread: body.thread,
    });

    return context.json(response satisfies CloudReviewStatusResponse);
  });
};
