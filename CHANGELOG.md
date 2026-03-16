# Changelog

## 0.1.1 - 2026-03-16

- Simplified FlowMail plugin setup to two primary modes:
  - local rules-only
  - cloud-assisted with a single `flowmailApiKey`
- Added plugin-facing cloud endpoints so OpenClaw clients no longer need a manual `workspaceId`
- Added multi-module workspace support:
  - one mailbox belongs to one workspace
  - one workspace can enable many case modules
- Added provider-agnostic cloud classification architecture with:
  - rules-first fallback
  - low-confidence cloud classification
  - status review
- Added Gemini native provider support and a simulation harness for synthetic email testing
- Expanded automated coverage for:
  - plugin config
  - sync behavior
  - cloud client
  - plugin routes
  - mailbox ownership
  - server-side case-pack logic
- Published npm package:
  - `@flowmail/openclaw-flowmail@0.1.1`
