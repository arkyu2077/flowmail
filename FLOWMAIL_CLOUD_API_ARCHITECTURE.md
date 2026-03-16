# FlowMail Cloud API Architecture

FlowMail Cloud API is designed as a task-oriented layer on top of the local rule engine.

The core rule is:

`routes know tasks`
`services know workflows`
`providers only know structured generation`

## Layers

### 1. Route layer

Current cloud routes:

- `GET /api/workspaces/:workspaceId/cloud/capabilities`
- `POST /api/workspaces/:workspaceId/cloud/classify`
- `POST /api/workspaces/:workspaceId/cloud/review-status`
- `GET /api/plugin/bootstrap`
- `POST /api/plugin/cloud/classify`
- `POST /api/plugin/cloud/review-status`

Routes do not know which LLM vendor is used.
They only validate auth, parse payloads, and delegate to the cloud service.

The split is intentional:

- `workspace` routes are for dashboard/admin/internal clients
- `plugin` routes are for OpenClaw plugins and other headless clients

The plugin routes are simpler because they do not require `workspaceId` in config.
They derive the workspace directly from the FlowMail API key.

### 2. Cloud service layer

`server/cloud/flowmail-cloud-service.ts`

This layer owns:

- rule-first baselines
- task orchestration
- provider fallback behavior
- final response shaping

Tasks currently implemented:

- `classify_case_pack`
- `review_case_status`

### 3. Rule baseline layer

`server/cloud/rule-baseline.ts`

This layer converts a raw cloud thread payload into the existing FlowMail trade-case shape, then reuses the current rule engine:

- `analyzeCaseQualification`
- `analyzeCase`

This keeps cloud results aligned with the local plugin.

### 4. Provider layer

`server/cloud/providers/*`

Providers implement a single abstraction:

- `StructuredOutputProvider`

They receive prompts and a JSON schema.
They return a parsed structured object.

Current provider implementations:

- `openai-compatible`
- `gemini-native`

Provider selection happens in:

- `server/cloud/provider-registry.ts`

## Why this is pluggable

The business tasks do not depend on:

- OpenAI SDK
- Gemini SDK
- a specific REST response shape

To add another provider later, implement:

- `StructuredOutputProvider`

No route changes are required.
No cloud service changes are required unless the task itself changes.

## Workspace and mailbox model

FlowMail cloud routes assume this ownership model:

- one mailbox belongs to one workspace
- one workspace can enable many case modules
- one workspace still has a `selectedCasePackId` for the default view
- raw mailbox data is stored once per workspace and projected into case views by pack

Current workspace shape:

```ts
workspace {
  id,
  name,
  selectedCasePackId,
  enabledCasePacks: [
    {
      casePackId: "external_trade_order",
      enabled: true,
      priority: 100
    },
    {
      casePackId: "saas_revenue_order",
      enabled: true,
      priority: 80
    }
  ]
}
```

The classify route defaults to `enabledCasePacks`.
The UI and list endpoints still default to `selectedCasePackId`.

This keeps the data model migration-safe for later one-click cloud sync:

- local plugin state can be attached to a single workspace
- cloud classification can fan out across enabled modules
- the mailbox does not need to be duplicated per case pack

## Current environment variables

- `FLOWMAIL_LLM_PROVIDER`
- `FLOWMAIL_LLM_API_KEY`
- `FLOWMAIL_LLM_BASE_URL`
- `FLOWMAIL_LLM_MODEL`

Recommended values for the first managed build:

- `FLOWMAIL_LLM_PROVIDER=openai-compatible`
- `FLOWMAIL_LLM_BASE_URL=https://api.openai.com/v1`
- `FLOWMAIL_LLM_MODEL=gpt-5-nano`

Example for EvoLink Gemini native API:

- `FLOWMAIL_LLM_PROVIDER=gemini-native`
- `FLOWMAIL_LLM_BASE_URL=https://api.evolink.ai`
- `FLOWMAIL_LLM_MODEL=gemini-3-flash-preview`

If no provider is configured, FlowMail stays fully functional in `rules_only` mode.

## Minimal usage

### Plugin-facing integration

This is the recommended release shape for OpenClaw:

- plugin config:
  - `gmailAccount`
  - `workflow`
  - optional `flowmailApiKey`
- `cloudApiBaseUrl` defaults to `https://flowmail.email`
- the plugin sends only one bearer token
- the server resolves:
  - workspace
  - enabled case modules
  - selected default workflow

#### Bootstrap

```bash
curl \
  -H "Authorization: Bearer fm_xxx" \
  https://flowmail.email/api/plugin/bootstrap
```

#### Plugin classify

```bash
curl \
  -X POST \
  -H "Authorization: Bearer fm_xxx" \
  -H "Content-Type: application/json" \
  https://flowmail.email/api/plugin/cloud/classify \
  -d '{
    "thread": {
      "subject": "Invoice INV-2048 overdue",
      "body": "Your subscription invoice is overdue. Please remit payment."
    }
  }'
```

#### Plugin review-status

```bash
curl \
  -X POST \
  -H "Authorization: Bearer fm_xxx" \
  -H "Content-Type: application/json" \
  https://flowmail.email/api/plugin/cloud/review-status \
  -d '{
    "casePackId": "saas_revenue_order",
    "currentStatus": "quote_sent",
    "thread": {
      "subject": "Payment failed for Acme renewal",
      "body": "The customer renewal payment failed and access will pause in 3 days."
    }
  }'
```

### Workspace-scoped integration

The internal and dashboard-facing routes still live under a workspace and accept the existing workspace bearer token.

### Capabilities

```bash
curl \
  -H "Authorization: Bearer fm_xxx" \
  http://localhost:3027/api/workspaces/ws_xxx/cloud/capabilities
```

### Classify a thread

```bash
curl \
  -X POST \
  -H "Authorization: Bearer fm_xxx" \
  -H "Content-Type: application/json" \
  http://localhost:3027/api/workspaces/ws_xxx/cloud/classify \
  -d '{
    "casePackCandidates": ["external_trade_order", "saas_revenue_order"],
    "thread": {
      "subject": "Invoice INV-2048 overdue",
      "body": "Your subscription invoice is overdue. Please remit payment.",
      "sender": "billing@example.com",
      "attachments": [
        {
          "fileName": "invoice-2048.pdf",
          "mimeType": "application/pdf",
          "text": "Invoice INV-2048 amount USD 249 due immediately"
        }
      ]
    }
  }'
```

### Review a status decision

```bash
curl \
  -X POST \
  -H "Authorization: Bearer fm_xxx" \
  -H "Content-Type: application/json" \
  http://localhost:3027/api/workspaces/ws_xxx/cloud/review-status \
  -d '{
    "casePackId": "saas_revenue_order",
    "currentStatus": "quote_sent",
    "thread": {
      "subject": "Payment failed for Acme renewal",
      "body": "The customer renewal payment failed and access will pause in 3 days.",
      "sender": "billing@example.com"
    }
  }'
```

## Simulation harness

FlowMail also includes a minimal simulation harness that reuses the same provider abstraction to generate synthetic email threads for testing.

Run it with:

```bash
FLOWMAIL_LLM_PROVIDER=gemini-native \
FLOWMAIL_LLM_BASE_URL=https://api.evolink.ai \
FLOWMAIL_LLM_MODEL=gemini-3-flash-preview \
FLOWMAIL_LLM_API_KEY=... \
npm run simulate -- --case-pack saas_revenue_order --count 3 --difficulty medium --output .tmp/saas-sim.json
```

This produces structured test scenarios that can later be turned into fixed regression fixtures.
