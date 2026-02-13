import { exec } from 'child_process';
import { promisify } from 'util';
import { log } from '../lib/logger';

const execAsync = promisify(exec);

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

// Raw response from `tea login list --output json` CLI command
interface RawGiteaLogin {
  name?: string;
  url?: string;
  active?: boolean;
  [key: string]: unknown;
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
      });
      return {
        stdout: String(result.stdout),
        stderr: String(result.stderr),
      };
    } catch (error: any) {
      // Log error but re-throw for caller to handle
      log.error('tea CLI command failed:', fullCommand, error.message);
      throw error;
    }
  }
}

export const giteaService = new GiteaService();
