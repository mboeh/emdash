# Gitea/Forgejo Support Design

## Overview

Add Gitea/Forgejo integration parallel to existing GitHub support using the `tea` CLI tool. Users can select forge type per-project, enabling issue linking and PR creation workflows for self-hosted Gitea instances.

**Goals:**
- Full parity with GitHub issue/PR features
- User-selected forge type per project (not auto-detection)
- Rely on tea CLI's existing login management (no custom auth UI)
- AI-powered PR title/description generation (same as GitHub)

## Architecture

Parallel service architecture matching existing GitHub implementation. New `GiteaService` mirrors `GitHubService` patterns without modifying existing code.

**Component structure:**

```
Main Process
├── GiteaService (new) — tea CLI wrapper for issues/PRs
├── giteaIpc.ts (new) — IPC handlers
└── gitIpc.ts (modified) — forge-aware PR creation

Renderer Process
├── useGiteaStatus (new) — tea CLI status/logins
├── useGiteaIssues (new) — issue fetching
├── useGiteaPullRequests (new) — PR fetching
├── GiteaIssueSelector (new) — issue picker component
├── IntegrationsCard (modified) — Gitea row
└── useCreatePR (modified) — forge-aware PR creation
```

**Data flow:**

1. User configures project forge type in settings (GitHub/Gitea/None)
2. If Gitea: user selects which tea login to use (for multi-instance support)
3. Issue/PR operations route through GiteaService using `tea` CLI
4. PR generation uses existing PrGenerationService (forge-agnostic)
5. Final PR creation uses `tea pulls create` instead of `gh pr create`

## Existing Patterns

Investigation found these patterns in the existing codebase:

**Service pattern** (`src/main/services/GitHubService.ts`):
- Singleton class export
- `execGH()` wrapper for CLI commands with JSON output parsing
- Auth status check via CLI command (`gh auth status`)
- Graceful error handling (return empty arrays, null, false instead of throwing)
- Token storage via `keytar` (not needed for Gitea - tea manages its own auth)

**IPC pattern** (`src/main/ipc/githubIpc.ts`):
- Handler naming: `service:resource:action` (e.g., `github:issues:list`)
- Return format: `{ success: boolean, data?: any, error?: string }`
- Input validation with early returns
- Error extraction: `error instanceof Error ? error.message : 'Generic'`

**Database pattern** (`src/main/db/schema.ts`):
- GitHub uses `githubRepository` (text) and `githubConnected` (integer 0/1)
- Gitea will follow same pattern with `giteaRepository`, `giteaConnected`

**UI pattern** (`src/renderer/components/IntegrationsCard.tsx`):
- `IntegrationRow` component for each service
- Props: logoSrc, name, status, accountLabel, onConnect, onDisconnect

This design follows all existing patterns. No divergence required.

## Contracts

### GiteaService Interface

```typescript
export interface GiteaUser {
  id: number;
  login: string;
  full_name: string;
  email: string;
  avatar_url: string;
}

export interface GiteaIssue {
  number: number;
  title: string;
  body?: string;
  state: string;
  html_url: string;
  updated_at?: string;
  assignees?: Array<{ login: string }>;
  labels?: Array<{ name: string; color: string }>;
}

export interface GiteaPullRequest {
  number: number;
  title: string;
  head: { ref: string };
  base: { ref: string };
  html_url: string;
  draft?: boolean;
  updated_at?: string;
  user?: { login: string };
}

export class GiteaService {
  // Auth/status
  isAuthenticated(): Promise<boolean>;
  getLogins(): Promise<string[]>;

  // Issues
  listIssues(projectPath: string, limit?: number, teaLogin?: string): Promise<GiteaIssue[]>;
  searchIssues(projectPath: string, searchTerm: string, limit?: number, teaLogin?: string): Promise<GiteaIssue[]>;
  getIssue(projectPath: string, number: number, teaLogin?: string): Promise<GiteaIssue | null>;

  // PRs
  getPullRequests(projectPath: string, teaLogin?: string): Promise<GiteaPullRequest[]>;
  createPullRequest(projectPath: string, options: CreatePROptions): Promise<{ success: boolean; url?: string; error?: string }>;
}
```

### IPC Handlers

```typescript
// Status
'gitea:getStatus' → { installed: boolean; authenticated: boolean; logins: string[] }
'gitea:getLogins' → { success: boolean; logins?: string[]; error?: string }

// Issues
'gitea:issues:list' (projectPath, limit?, teaLogin?) → { success: boolean; issues?: GiteaIssue[]; error?: string }
'gitea:issues:search' (projectPath, searchTerm, limit?, teaLogin?) → { success: boolean; issues?: GiteaIssue[]; error?: string }
'gitea:issues:get' (projectPath, number, teaLogin?) → { success: boolean; issue?: GiteaIssue; error?: string }

// PRs
'gitea:listPullRequests' ({ projectPath, teaLogin? }) → { success: boolean; prs?: GiteaPullRequest[]; error?: string }
```

### Database Schema Addition

```typescript
// New columns in projects table
forgeType: text('forge_type'),           // 'github' | 'gitea' | null
giteaRepository: text('gitea_repository'), // 'owner/repo' format
giteaConnected: integer('gitea_connected'), // 0/1 boolean
teaLogin: text('tea_login'),              // named tea login for multi-instance
```

## Implementation Phases

### Phase 1: Foundation

**Goal:** Database schema, service skeleton, tea CLI detection

**Components:**
- Migration `drizzle/0010_add_gitea_support.sql` — ALTER TABLE for new columns
- Schema update `src/main/db/schema.ts` — add forgeType, giteaRepository, giteaConnected, teaLogin
- DatabaseService update `src/main/services/DatabaseService.ts` — map new fields to Project interface
- GiteaService skeleton `src/main/services/GiteaService.ts` — class with `isInstalled()`, `getLogins()`

**Dependencies:** None

**Done when:** Migration runs successfully, `tea --version` detection works, `tea login list` returns parsed logins

### Phase 2: Core Service Methods

**Goal:** Issue and PR fetching via tea CLI

**Components:**
- GiteaService methods `src/main/services/GiteaService.ts`:
  - `execTea()` wrapper with `--login` and `--output json` support
  - `listIssues()`, `searchIssues()`, `getIssue()`
  - `getPullRequests()`
- IPC handlers `src/main/ipc/giteaIpc.ts` — all issue/PR handlers
- IPC registration `src/main/ipc/index.ts` — add `registerGiteaIpc()`
- Type definitions `src/renderer/types/electron-api.d.ts` — Gitea methods

**Dependencies:** Phase 1

**Done when:** IPC calls return issue/PR data from a Gitea instance, JSON parsing works correctly

### Phase 3: UI Integration - Status and Settings

**Goal:** Gitea row in IntegrationsCard, forge selection in project settings

**Components:**
- useGiteaStatus hook `src/renderer/hooks/useGiteaStatus.ts` — status caching, refresh
- IntegrationsCard update `src/renderer/components/IntegrationsCard.tsx` — Gitea row with login count
- Gitea logo asset `src/renderer/assets/gitea-logo.svg`
- Project settings forge selector — dropdown for GitHub/Gitea/None, tea login picker

**Dependencies:** Phase 2

**Done when:** Gitea appears in Connections tab, shows installed/authenticated status, project can be configured for Gitea

### Phase 4: Issue Selector

**Goal:** Link Gitea issues to tasks

**Components:**
- useGiteaIssues hook `src/renderer/hooks/useGiteaIssues.ts` — fetch, search, caching
- GiteaIssueSelector component `src/renderer/components/GiteaIssueSelector.tsx` — mirrors GitHubIssueSelector
- GiteaIssuePreviewTooltip component `src/renderer/components/GiteaIssuePreviewTooltip.tsx`
- TaskAdvancedSettings update `src/renderer/components/TaskAdvancedSettings.tsx` — show correct selector based on forgeType

**Dependencies:** Phase 3

**Done when:** Gitea issues can be searched and linked to tasks, preview tooltips work

### Phase 5: PR Support

**Goal:** Create PRs on Gitea with AI-generated content

**Components:**
- useGiteaPullRequests hook `src/renderer/hooks/useGiteaPullRequests.ts`
- GiteaService.createPullRequest method — `tea pulls create` with title/description
- gitIpc.ts update `src/main/ipc/gitIpc.ts` — `git:create-pr` accepts forgeType, routes to tea CLI
- useCreatePR update `src/renderer/hooks/useCreatePR.tsx` — pass forgeType, handle Gitea response

**Dependencies:** Phase 4

**Done when:** PRs can be created on Gitea with AI-generated title/description, PR URL returned

### Phase 6: Polish

**Goal:** Error handling, edge cases, loading states

**Components:**
- Error messages for tea CLI not installed
- Instructions modal for setting up tea login
- Loading spinners during tea CLI operations
- Handle missing/invalid tea login gracefully
- Handle network errors to Gitea instance

**Dependencies:** Phase 5

**Done when:** All error states show helpful messages, no unhandled exceptions

## Additional Considerations

**Multi-instance support:** Tea CLI supports multiple named logins. The `teaLogin` field stores which login to use per-project. This allows users to work with multiple Gitea instances (e.g., work and personal).

**No auth UI in MVP:** Users configure tea logins externally via `tea login add`. The app shows instructions but doesn't implement device flow or token management. This can be added later if needed.

**PR generation is forge-agnostic:** PrGenerationService generates content from git diff/commits. Only the final CLI command differs (`gh pr create` vs `tea pulls create`).
