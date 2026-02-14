import { ipcMain } from 'electron';
import { log } from '../lib/logger';
import {
  giteaService,
  type GiteaIssue,
  type GiteaPullRequest,
  TeaCliNotFoundError,
  TeaLoginNotConfiguredError,
  GiteaNetworkError,
} from '../services/GiteaService';

function classifyError(error: unknown): { error: string; errorCode: string } {
  if (error instanceof TeaCliNotFoundError) {
    return { error: error.message, errorCode: 'TEA_NOT_FOUND' };
  }
  if (error instanceof TeaLoginNotConfiguredError) {
    return { error: error.message, errorCode: 'LOGIN_NOT_CONFIGURED' };
  }
  if (error instanceof GiteaNetworkError) {
    return { error: error.message, errorCode: 'NETWORK_ERROR' };
  }
  const message = error instanceof Error ? error.message : 'Unknown error';
  return { error: message, errorCode: 'UNKNOWN' };
}

export function registerGiteaIpc() {
  // Status: Check if tea CLI is installed and has logins
  ipcMain.handle('gitea:getStatus', async () => {
    try {
      const installed = await giteaService.isInstalled();
      if (!installed) {
        return { success: true, installed: false, authenticated: false, logins: [] };
      }

      const logins = await giteaService.getLogins();
      return {
        success: true,
        installed: true,
        authenticated: logins.length > 0,
        logins: logins.map((l) => l.name),
      };
    } catch (error) {
      log.error('Failed to get Gitea status:', error);
      return {
        success: false,
        installed: false,
        authenticated: false,
        logins: [],
        ...classifyError(error),
      };
    }
  });

  // Get list of tea logins
  ipcMain.handle('gitea:getLogins', async () => {
    try {
      const logins = await giteaService.getLogins();
      return { success: true, logins };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to get logins';
      return { success: false, error: message };
    }
  });

  // Check if a project is connected to a Gitea instance
  ipcMain.handle(
    'gitea:checkProjectConnection',
    async (
      _,
      args: { projectPath: string }
    ): Promise<{ success: boolean; connected: boolean; teaLogin?: string; error?: string }> => {
      const { projectPath } = args || {};
      if (!projectPath) {
        return { success: false, connected: false, error: 'Project path is required' };
      }

      try {
        const installed = await giteaService.isInstalled();
        if (!installed) {
          return { success: true, connected: false };
        }

        const result = await giteaService.checkProjectConnection(projectPath);
        return {
          success: true,
          connected: result.connected,
          teaLogin: result.teaLogin,
        };
      } catch (error) {
        log.error('Failed to check Gitea project connection:', error);
        return { success: false, connected: false, ...classifyError(error) };
      }
    }
  );

  // List issues for a project
  ipcMain.handle(
    'gitea:issues:list',
    async (
      _,
      args: { projectPath: string; limit?: number; teaLogin?: string }
    ): Promise<{ success: boolean; issues?: GiteaIssue[]; error?: string; errorCode?: string }> => {
      const { projectPath, limit, teaLogin } = args || {};
      if (!projectPath) {
        return { success: false, error: 'Project path is required' };
      }

      try {
        const issues = await giteaService.listIssues(projectPath, limit ?? 50, teaLogin);
        return { success: true, issues };
      } catch (error) {
        log.error('Failed to list Gitea issues:', error);
        return { success: false, ...classifyError(error) };
      }
    }
  );

  // Search issues
  ipcMain.handle(
    'gitea:issues:search',
    async (
      _,
      args: { projectPath: string; searchTerm: string; limit?: number; teaLogin?: string }
    ): Promise<{ success: boolean; issues?: GiteaIssue[]; error?: string; errorCode?: string }> => {
      const { projectPath, searchTerm, limit, teaLogin } = args || {};
      if (!projectPath) {
        return { success: false, error: 'Project path is required' };
      }
      if (!searchTerm || typeof searchTerm !== 'string') {
        return { success: false, error: 'Search term is required' };
      }

      try {
        const issues = await giteaService.searchIssues(
          projectPath,
          searchTerm,
          limit ?? 20,
          teaLogin
        );
        return { success: true, issues };
      } catch (error) {
        log.error('Failed to search Gitea issues:', error);
        return { success: false, ...classifyError(error) };
      }
    }
  );

  // Get single issue
  ipcMain.handle(
    'gitea:issues:get',
    async (
      _,
      args: { projectPath: string; issueNumber: number; teaLogin?: string }
    ): Promise<{ success: boolean; issue?: GiteaIssue; error?: string; errorCode?: string }> => {
      const { projectPath, issueNumber, teaLogin } = args || {};
      if (!projectPath) {
        return { success: false, error: 'Project path is required' };
      }
      if (!issueNumber || !Number.isFinite(issueNumber)) {
        return { success: false, error: 'Issue number is required' };
      }

      try {
        const issue = await giteaService.getIssue(projectPath, issueNumber, teaLogin);
        return { success: !!issue, issue: issue ?? undefined };
      } catch (error) {
        log.error('Failed to get Gitea issue:', error);
        return { success: false, ...classifyError(error) };
      }
    }
  );

  // List pull requests
  ipcMain.handle(
    'gitea:listPullRequests',
    async (
      _,
      args: { projectPath: string; teaLogin?: string }
    ): Promise<{
      success: boolean;
      prs?: GiteaPullRequest[];
      error?: string;
      errorCode?: string;
    }> => {
      const { projectPath, teaLogin } = args || {};
      if (!projectPath) {
        return { success: false, error: 'Project path is required' };
      }

      try {
        const prs = await giteaService.getPullRequests(projectPath, teaLogin);
        return { success: true, prs };
      } catch (error) {
        log.error('Failed to list Gitea pull requests:', error);
        return { success: false, ...classifyError(error) };
      }
    }
  );

  // Create pull request
  ipcMain.handle(
    'gitea:createPullRequest',
    async (
      _,
      args: {
        projectPath: string;
        title: string;
        description?: string;
        base?: string;
        head?: string;
        teaLogin?: string;
      }
    ): Promise<{ success: boolean; url?: string; error?: string }> => {
      const { projectPath, title, description, base, head, teaLogin } = args || {};

      if (!projectPath) {
        return { success: false, error: 'Project path is required' };
      }
      if (!title) {
        return { success: false, error: 'PR title is required' };
      }

      try {
        const result = await giteaService.createPullRequest(projectPath, {
          title,
          description,
          base,
          head,
          teaLogin,
        });
        return result;
      } catch (error) {
        log.error('Failed to create Gitea pull request:', error);
        const message = error instanceof Error ? error.message : 'Unable to create pull request';
        return { success: false, error: message };
      }
    }
  );
}
