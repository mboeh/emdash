import { exec } from 'child_process';
import { promisify } from 'util';
import { log } from '../lib/logger';

const execAsync = promisify(exec);

export class TeaCliNotFoundError extends Error {
  constructor() {
    super('tea CLI not found. Install with: go install code.gitea.io/tea@latest');
    this.name = 'TeaCliNotFoundError';
  }
}

export class TeaLoginNotConfiguredError extends Error {
  constructor(loginName?: string) {
    super(
      loginName
        ? `tea login '${loginName}' not found. Run: tea login add --name ${loginName}`
        : 'No tea logins configured. Run: tea login add'
    );
    this.name = 'TeaLoginNotConfiguredError';
  }
}

export class GiteaNetworkError extends Error {
  cause?: Error;

  constructor(url: string, cause?: Error) {
    super(`Failed to connect to Gitea instance at ${url}`);
    this.name = 'GiteaNetworkError';
    this.cause = cause;
  }
}

export interface GiteaLogin {
  name: string;
  url: string;
  active: boolean;
}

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

export interface CreateGiteaPROptions {
  title: string;
  description?: string;
  base?: string;
  head?: string;
  teaLogin?: string;
}

// Raw response from `tea login list --output json` CLI command
interface RawGiteaLogin {
  name?: string;
  url?: string;
  active?: boolean;
  [key: string]: unknown;
}

/**
 * Escape a string for safe use as a shell argument, preserving newlines.
 * Uses single quotes with escaped single quotes inside.
 */
function shellEscape(str: string): string {
  // Single quotes preserve everything literally except single quotes themselves
  // To include a single quote: end the single-quoted string, add an escaped single quote, start a new single-quoted string
  return "'" + str.replace(/'/g, "'\\''") + "'";
}

export class GiteaService {
  /**
   * Check if tea CLI is installed
   */
  async isInstalled(): Promise<boolean> {
    try {
      await execAsync('tea --version');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Throw if tea CLI is not installed
   */
  private async requireInstalled(): Promise<void> {
    const installed = await this.isInstalled();
    if (!installed) {
      throw new TeaCliNotFoundError();
    }
  }

  /**
   * Check if tea CLI has any configured logins
   */
  async isAuthenticated(): Promise<boolean> {
    try {
      const logins = await this.getLogins();
      return logins.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Get list of configured tea logins
   */
  async getLogins(): Promise<GiteaLogin[]> {
    try {
      const { stdout } = await execAsync('tea login list --output json');
      const logins = JSON.parse(stdout || '[]');
      if (!Array.isArray(logins)) return [];
      return logins.map((login: RawGiteaLogin) => ({
        name: login.name || '',
        url: login.url || '',
        active: !!login.active,
      }));
    } catch (error) {
      log.error('Failed to get tea logins:', error);
      return [];
    }
  }

  /**
   * Get the active tea login name
   */
  async getActiveLogin(): Promise<string | null> {
    const logins = await this.getLogins();
    const active = logins.find((l) => l.active);
    return active?.name ?? null;
  }

  /**
   * Extract owner/repo slug from a git remote URL.
   * Supports SSH (git@host:owner/repo.git) and HTTPS (https://host/owner/repo.git) formats.
   */
  private extractRepoSlug(remoteUrl: string): string | null {
    // SSH format: git@host:owner/repo.git
    const sshMatch = remoteUrl.match(/git@[^:]+:(.+?)(?:\.git)?$/);
    if (sshMatch) {
      return sshMatch[1];
    }

    // HTTPS format: https://host/owner/repo.git
    const httpsMatch = remoteUrl.match(/https?:\/\/[^/]+\/(.+?)(?:\.git)?$/);
    if (httpsMatch) {
      return httpsMatch[1];
    }

    return null;
  }

  /**
   * Get the owner/repo slug for a project by reading its git remote.
   */
  private async getRepoSlug(projectPath: string): Promise<string | null> {
    try {
      const { stdout } = await execAsync('git remote get-url origin', {
        cwd: projectPath,
      });
      const remoteUrl = stdout.trim();
      if (!remoteUrl) return null;
      return this.extractRepoSlug(remoteUrl);
    } catch {
      return null;
    }
  }

  /**
   * Check if a project's git remote matches any configured tea login.
   * Returns the matching login name if found, or null if no match.
   */
  async checkProjectConnection(projectPath: string): Promise<{
    connected: boolean;
    teaLogin?: string;
    remoteUrl?: string;
  }> {
    try {
      // Get the git remote origin URL
      const { stdout } = await execAsync('git remote get-url origin', {
        cwd: projectPath,
      });
      const remoteUrl = stdout.trim();

      if (!remoteUrl) {
        return { connected: false };
      }

      // Extract hostname from remote URL (supports both SSH and HTTPS formats)
      // SSH: git@gitea.example.com:user/repo.git
      // HTTPS: https://gitea.example.com/user/repo.git
      let remoteHost: string | null = null;

      const httpsMatch = remoteUrl.match(/https?:\/\/([^/:]+)/);
      if (httpsMatch) {
        remoteHost = httpsMatch[1].toLowerCase();
      } else {
        const sshMatch = remoteUrl.match(/git@([^:]+):/);
        if (sshMatch) {
          remoteHost = sshMatch[1].toLowerCase();
        }
      }

      if (!remoteHost) {
        return { connected: false, remoteUrl };
      }

      // Skip GitHub - it should use the GitHub integration, not Gitea
      if (remoteHost === 'github.com') {
        return { connected: false, remoteUrl };
      }

      // Get tea logins and check if any match the remote host
      const logins = await this.getLogins();
      if (logins.length === 0) {
        return { connected: false, remoteUrl };
      }

      for (const login of logins) {
        try {
          const loginUrl = new URL(login.url);
          const loginHost = loginUrl.hostname.toLowerCase();

          if (loginHost === remoteHost) {
            return {
              connected: true,
              teaLogin: login.name,
              remoteUrl,
            };
          }
        } catch {
          // Skip invalid URLs
        }
      }

      return { connected: false, remoteUrl };
    } catch (error) {
      log.error('Failed to check project Gitea connection:', error);
      return { connected: false };
    }
  }

  /**
   * Execute tea command with optional login override
   * @param command - The tea CLI command (without 'tea' prefix)
   * @param options - Exec options, plus optional teaLogin
   */
  private async execTea(
    command: string,
    options?: { cwd?: string; teaLogin?: string }
  ): Promise<{ stdout: string; stderr: string }> {
    const loginFlag = options?.teaLogin ? ` --login ${JSON.stringify(options.teaLogin)}` : '';
    const fullCommand = `tea ${command}${loginFlag}`;

    try {
      const result = await execAsync(fullCommand, {
        encoding: 'utf8',
        cwd: options?.cwd,
        timeout: 30000, // 30 second timeout for network operations
      });
      return {
        stdout: String(result.stdout),
        stderr: String(result.stderr),
      };
    } catch (error: any) {
      const stderr = String(error.stderr || '');
      const stdout = String(error.stdout || '');

      // Check for login not found
      if (stderr.includes('login') && stderr.includes('not found')) {
        throw new TeaLoginNotConfiguredError(options?.teaLogin);
      }

      // Check for network errors
      if (
        stderr.includes('connection refused') ||
        stderr.includes('no such host') ||
        stderr.includes('timeout') ||
        error.code === 'ETIMEDOUT'
      ) {
        const urlMatch = stderr.match(/https?:\/\/[^\s]+/);
        throw new GiteaNetworkError(urlMatch?.[0] || 'unknown', error);
      }

      // Log error but re-throw with context
      log.error('tea CLI command failed:', fullCommand, error.message);
      throw new Error(`tea CLI error: ${stderr || stdout || error.message}`);
    }
  }

  /**
   * List open issues for a repository
   * @param repoPath - The repository path (owner/repo format or local repo path)
   * @param limit - Maximum number of issues to return
   * @param teaLogin - Optional tea login name for multi-instance support
   */
  async listIssues(repoPath: string, limit: number = 50, teaLogin?: string): Promise<GiteaIssue[]> {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);

    try {
      const { stdout } = await this.execTea(
        `issues list --state open --limit ${safeLimit} --output json`,
        { cwd: repoPath, teaLogin }
      );

      const list = JSON.parse(stdout || '[]');
      if (!Array.isArray(list)) return [];

      return list.map((item: any) => this.mapIssue(item));
    } catch (error) {
      log.error('Failed to list Gitea issues:', error);
      return [];
    }
  }

  /**
   * Search issues by keyword
   */
  async searchIssues(
    repoPath: string,
    searchTerm: string,
    limit: number = 20,
    teaLogin?: string
  ): Promise<GiteaIssue[]> {
    const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 200);
    const term = String(searchTerm || '').trim();
    if (!term) return [];

    try {
      // tea CLI uses --keyword for search filtering
      const { stdout } = await this.execTea(
        `issues list --state open --keyword ${JSON.stringify(term)} --limit ${safeLimit} --output json`,
        { cwd: repoPath, teaLogin }
      );

      const list = JSON.parse(stdout || '[]');
      if (!Array.isArray(list)) return [];

      return list.map((item: any) => this.mapIssue(item));
    } catch (error) {
      log.error('Failed to search Gitea issues:', error);
      return [];
    }
  }

  /**
   * Get a single issue by number
   */
  async getIssue(
    repoPath: string,
    issueNumber: number,
    teaLogin?: string
  ): Promise<GiteaIssue | null> {
    try {
      // tea issues uses 'index' for issue number in output, view command uses issue number as argument
      const { stdout } = await this.execTea(`issues list --state all --output json`, {
        cwd: repoPath,
        teaLogin,
      });

      const list = JSON.parse(stdout || '[]');
      if (!Array.isArray(list)) return null;

      // Find the issue by index (tea calls it 'index' not 'number')
      const issue = list.find((item: any) => item.index === issueNumber);
      if (!issue) return null;

      return this.mapIssue(issue);
    } catch (error) {
      log.error('Failed to get Gitea issue:', error);
      return null;
    }
  }

  /**
   * Map tea CLI issue output to GiteaIssue interface
   */
  private mapIssue(item: any): GiteaIssue {
    return {
      number: Number(item.index ?? item.number ?? 0),
      title: item.title || '',
      body: item.body || undefined,
      state: item.state || 'open',
      html_url: item.url || '',
      updated_at: item.updated || item.updated_at || undefined,
      assignees: Array.isArray(item.assignees)
        ? item.assignees.map((a: any) => ({ login: typeof a === 'string' ? a : a.login || '' }))
        : undefined,
      labels: Array.isArray(item.labels)
        ? item.labels.map((l: any) => ({
            name: typeof l === 'string' ? l : l.name || '',
            color: typeof l === 'object' ? l.color || '' : '',
          }))
        : undefined,
    };
  }

  /**
   * List open pull requests for a repository
   */
  async getPullRequests(repoPath: string, teaLogin?: string): Promise<GiteaPullRequest[]> {
    try {
      const { stdout } = await this.execTea(`pulls list --state open --output json`, {
        cwd: repoPath,
        teaLogin,
      });

      const list = JSON.parse(stdout || '[]');
      if (!Array.isArray(list)) return [];

      return list.map((item: any) => this.mapPullRequest(item));
    } catch (error) {
      log.error('Failed to list Gitea pull requests:', error);
      return [];
    }
  }

  /**
   * Map tea CLI pull request output to GiteaPullRequest interface
   */
  private mapPullRequest(item: any): GiteaPullRequest {
    return {
      number: Number(item.index ?? item.number ?? 0),
      title: item.title || '',
      head: {
        ref: item.head?.name || item.head?.ref || item.head || '',
      },
      base: {
        ref: item.base?.name || item.base?.ref || item.base || '',
      },
      html_url: item.url || '',
      draft: item.draft ?? false,
      updated_at: item.updated || item.updated_at || undefined,
      user: item.author
        ? { login: typeof item.author === 'string' ? item.author : item.author.login || '' }
        : undefined,
    };
  }

  /**
   * Create a pull request on Gitea
   */
  async createPullRequest(
    repoPath: string,
    options: CreateGiteaPROptions
  ): Promise<{ success: boolean; url?: string; error?: string }> {
    const { title, description, base, head, teaLogin } = options;

    try {
      // Get the repo slug (owner/repo) from the git remote
      const repoSlug = await this.getRepoSlug(repoPath);

      // Get current branch name if head not specified
      // (needed when --repo is used, as tea doesn't auto-detect the branch)
      let headBranch = head;
      if (!headBranch) {
        try {
          const { stdout } = await execAsync('git rev-parse --abbrev-ref HEAD', {
            cwd: repoPath,
          });
          headBranch = stdout.trim();
        } catch {
          // Fall back to letting tea try to detect
        }
      }

      // Build tea pulls create command
      const flags: string[] = [];
      flags.push(`--title ${JSON.stringify(title)}`);

      if (description) {
        // Use shell escaping that preserves actual newlines (not \n literals)
        flags.push(`--description ${shellEscape(description)}`);
      }

      if (base) {
        flags.push(`--base ${JSON.stringify(base)}`);
      }

      if (headBranch) {
        flags.push(`--head ${JSON.stringify(headBranch)}`);
      }

      // Explicitly pass repo slug to help tea find the right repository
      if (repoSlug) {
        flags.push(`--repo ${JSON.stringify(repoSlug)}`);
      }

      // Add output json to get the PR URL
      flags.push('--output json');

      const { stdout } = await this.execTea(`pulls create ${flags.join(' ')}`, {
        cwd: repoPath,
        teaLogin,
      });

      // Parse the JSON response to get PR URL
      try {
        const result = JSON.parse(stdout || '{}');
        const prUrl = result.url || result.html_url || '';

        if (prUrl) {
          return { success: true, url: prUrl };
        }

        // If no URL in response but command succeeded, return success
        return { success: true };
      } catch {
        // If JSON parsing fails but command succeeded, check if URL is in raw output
        const urlMatch = stdout.match(/https?:\/\/[^\s]+\/pulls?\/\d+/);
        if (urlMatch) {
          return { success: true, url: urlMatch[0] };
        }
        return { success: true };
      }
    } catch (error: any) {
      const errorMessage = error?.message || error?.stderr || String(error);

      // Check for "PR already exists" scenario
      if (
        errorMessage.includes('already exists') ||
        errorMessage.includes('already has') ||
        errorMessage.includes('pull request for branch')
      ) {
        return {
          success: false,
          error: 'A pull request already exists for this branch',
        };
      }

      log.error('Failed to create Gitea PR:', errorMessage);
      return {
        success: false,
        error: errorMessage || 'Failed to create pull request',
      };
    }
  }
}

export const giteaService = new GiteaService();
