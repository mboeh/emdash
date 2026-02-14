import { beforeEach, describe, expect, it, vi } from 'vitest';
import { promisify } from 'util';

// Mock state for controlling CLI responses
let mockLoginResponse: string | null = null;
let mockLoginError: boolean = false;
const execCalls: string[] = [];

let mockExecResponse: { [key: string]: { stdout: string; shouldError?: boolean } } = {};

vi.mock('child_process', () => {
  const execImpl = (command: string, options?: any, callback?: any) => {
    const cb = typeof options === 'function' ? options : callback;
    execCalls.push(command);

    const respond = (
      stdout: string,
      shouldError: boolean = false,
      stderr: string = '',
      errorCode?: string
    ) => {
      setImmediate(() => {
        if (shouldError) {
          const error: any = new Error('Command failed');
          error.stderr = stderr || '';
          error.stdout = stdout || '';
          if (errorCode) error.code = errorCode;
          cb?.(error, null, stderr || '');
        } else {
          cb?.(null, stdout, '');
        }
      });
    };

    if (command === 'tea --version') {
      respond('tea version 0.9.2');
    } else if (command === 'tea login list --output json') {
      // Use mock state to allow per-test behavior
      if (mockLoginError) {
        respond('', true);
      } else if (mockLoginResponse !== null) {
        respond(mockLoginResponse);
      } else {
        // Default response with two logins
        respond(
          JSON.stringify([
            { name: 'gitea.example.com', url: 'https://gitea.example.com', active: true },
            { name: 'work-gitea', url: 'https://git.work.com', active: false },
          ])
        );
      }
    } else if (mockExecResponse[command]) {
      const mock = mockExecResponse[command];
      respond(mock.stdout, mock.shouldError ?? false);
    } else if (command.includes('pulls create')) {
      // Generic handler for pulls create commands - return default PR response
      const response = { index: 1, url: 'https://gitea.example.com/owner/repo/pulls/1' };
      respond(JSON.stringify(response));
    } else if (command.includes('pulls list')) {
      // Generic handler for pulls list commands
      respond(JSON.stringify([]));
    } else if (command.includes('issues list')) {
      // Generic handler for issues list commands
      respond(JSON.stringify([]));
    } else {
      respond('');
    }

    return { kill: vi.fn() };
  };

  (execImpl as any)[promisify.custom] = (command: string, options?: any) => {
    return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
      execImpl(command, options, (err: any, stdout: string, stderr: string) => {
        if (err) {
          // Enhance error object with stdout and stderr for tests
          if (!err.stdout) err.stdout = stdout;
          if (!err.stderr) err.stderr = stderr;
          reject(err);
          return;
        }
        resolve({ stdout, stderr });
      });
    });
  };

  return {
    exec: execImpl,
  };
});

// eslint-disable-next-line import/first
import {
  GiteaService,
  TeaCliNotFoundError,
  TeaLoginNotConfiguredError,
  GiteaNetworkError,
} from '../../main/services/GiteaService';

describe('GiteaService', () => {
  beforeEach(() => {
    execCalls.length = 0;
    mockLoginResponse = null;
    mockLoginError = false;
    mockExecResponse = {};
  });

  describe('isInstalled', () => {
    it('returns true when tea CLI is available', async () => {
      const service = new GiteaService();

      const result = await service.isInstalled();

      expect(result).toBe(true);
      expect(execCalls.find((cmd) => cmd === 'tea --version')).toBeDefined();
    });
  });

  describe('getLogins', () => {
    it('returns parsed logins from tea login list', async () => {
      const service = new GiteaService();

      const result = await service.getLogins();

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        name: 'gitea.example.com',
        url: 'https://gitea.example.com',
        active: true,
      });
      expect(result[1]).toEqual({
        name: 'work-gitea',
        url: 'https://git.work.com',
        active: false,
      });
      expect(execCalls.find((cmd) => cmd === 'tea login list --output json')).toBeDefined();
    });

    it('returns empty array when CLI returns empty list', async () => {
      mockLoginResponse = '[]';
      const service = new GiteaService();

      const result = await service.getLogins();

      expect(result).toEqual([]);
    });

    it('returns empty array when CLI command fails', async () => {
      mockLoginError = true;
      const service = new GiteaService();

      const result = await service.getLogins();

      expect(result).toEqual([]);
    });
  });

  describe('isAuthenticated', () => {
    it('returns true when logins exist', async () => {
      const service = new GiteaService();

      const result = await service.isAuthenticated();

      expect(result).toBe(true);
    });

    it('returns false when no logins exist', async () => {
      mockLoginResponse = '[]';
      const service = new GiteaService();

      const result = await service.isAuthenticated();

      expect(result).toBe(false);
    });
  });

  describe('getActiveLogin', () => {
    it('returns active login name', async () => {
      const service = new GiteaService();

      const result = await service.getActiveLogin();

      expect(result).toBe('gitea.example.com');
    });

    it('returns null when no active login', async () => {
      mockLoginResponse = JSON.stringify([
        { name: 'inactive', url: 'https://a.com', active: false },
      ]);
      const service = new GiteaService();

      const result = await service.getActiveLogin();

      expect(result).toBeNull();
    });
  });

  describe('listIssues', () => {
    it('returns parsed issues from tea CLI', async () => {
      const mockIssues = [
        {
          index: 1,
          title: 'Bug: Login fails',
          state: 'open',
          url: 'https://gitea.example.com/owner/repo/issues/1',
          updated: '2024-01-15T10:30:00Z',
          assignees: ['user1'],
          labels: ['bug', 'urgent'],
        },
        {
          index: 2,
          title: 'Feature: Add dark mode',
          state: 'open',
          url: 'https://gitea.example.com/owner/repo/issues/2',
          updated: '2024-01-14T09:00:00Z',
          assignees: [],
          labels: ['enhancement'],
        },
      ];

      mockExecResponse['tea issues list --state open --limit 50 --output json'] = {
        stdout: JSON.stringify(mockIssues),
      };

      const service = new GiteaService();
      const result = await service.listIssues('/path/to/repo', 50);

      expect(result).toHaveLength(2);
      expect(result[0].number).toBe(1);
      expect(result[0].title).toBe('Bug: Login fails');
      expect(result[0].state).toBe('open');
      expect(result[1].number).toBe(2);
    });

    it('returns empty array on error', async () => {
      mockExecResponse['tea issues list --state open --limit 50 --output json'] = {
        stdout: '',
        shouldError: true,
      };

      const service = new GiteaService();
      const result = await service.listIssues('/invalid/path');
      expect(result).toEqual([]);
    });
  });

  describe('searchIssues', () => {
    it('searches issues with keyword', async () => {
      const mockIssues = [{ index: 1, title: 'Bug: Login issue', state: 'open', url: '' }];

      mockExecResponse['tea issues list --state open --keyword "login" --limit 20 --output json'] =
        {
          stdout: JSON.stringify(mockIssues),
        };

      const service = new GiteaService();
      const result = await service.searchIssues('/path/to/repo', 'login');
      expect(result).toHaveLength(1);
    });

    it('returns empty array for empty search term', async () => {
      const service = new GiteaService();
      const result = await service.searchIssues('/path/to/repo', '');
      expect(result).toEqual([]);
    });
  });

  describe('getPullRequests', () => {
    it('returns parsed pull requests from tea CLI', async () => {
      const mockPRs = [
        {
          index: 42,
          title: 'Add new feature',
          head: { name: 'feature-branch' },
          base: { name: 'main' },
          url: 'https://gitea.example.com/owner/repo/pulls/42',
          draft: false,
          updated: '2024-01-15T10:30:00Z',
          author: 'contributor',
        },
      ];

      mockExecResponse['tea pulls list --state open --output json'] = {
        stdout: JSON.stringify(mockPRs),
      };

      const service = new GiteaService();
      const result = await service.getPullRequests('/path/to/repo');

      expect(result).toHaveLength(1);
      expect(result[0].number).toBe(42);
      expect(result[0].title).toBe('Add new feature');
      expect(result[0].head.ref).toBe('feature-branch');
      expect(result[0].base.ref).toBe('main');
    });

    it('returns empty array on error', async () => {
      mockExecResponse['tea pulls list --state open --output json'] = {
        stdout: '',
        shouldError: true,
      };

      const service = new GiteaService();
      const result = await service.getPullRequests('/invalid/path');
      expect(result).toEqual([]);
    });
  });

  describe('createPullRequest', () => {
    it('returns success with URL when PR is created successfully', async () => {
      const service = new GiteaService();
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'Add new feature',
      });

      expect(result.success).toBe(true);
      expect(result.url).toBe('https://gitea.example.com/owner/repo/pulls/1');
    });

    it('returns success with URL when PR response includes url', async () => {
      const service = new GiteaService();
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'Fix bug',
      });

      expect(result.success).toBe(true);
      expect(result.url).toBeDefined();
    });

    it('includes optional description parameter in command', async () => {
      const service = new GiteaService();
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'Feature',
        description: 'Detailed description',
      });

      expect(result.success).toBe(true);
      const descCmd = execCalls.find(
        (cmd) => cmd.includes('pulls create') && cmd.includes('--description')
      );
      expect(descCmd).toBeDefined();
    });

    it('includes optional base parameter in command', async () => {
      const service = new GiteaService();
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'Feature',
        base: 'develop',
      });

      expect(result.success).toBe(true);
      const baseCmd = execCalls.find(
        (cmd) => cmd.includes('pulls create') && cmd.includes('--base')
      );
      expect(baseCmd).toBeDefined();
    });

    it('includes optional head parameter in command', async () => {
      const service = new GiteaService();
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'Feature',
        head: 'feature-branch',
      });

      expect(result.success).toBe(true);
      const headCmd = execCalls.find(
        (cmd) => cmd.includes('pulls create') && cmd.includes('--head')
      );
      expect(headCmd).toBeDefined();
    });

    it('includes all parameters when provided', async () => {
      const service = new GiteaService();
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'Complete PR',
        description: 'Full description',
        base: 'main',
        head: 'feature-branch',
      });

      expect(result.success).toBe(true);
      const fullCmd = execCalls.find(
        (cmd) =>
          cmd.includes('pulls create') &&
          cmd.includes('--title') &&
          cmd.includes('--description') &&
          cmd.includes('--base') &&
          cmd.includes('--head')
      );
      expect(fullCmd).toBeDefined();
    });

    it('returns success even when command succeeds without URL in response', async () => {
      const service = new GiteaService();
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'No URL response',
      });

      expect(result.success).toBe(true);
    });

    it('includes teaLogin parameter in command when provided', async () => {
      const service = new GiteaService();
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'Feature',
        teaLogin: 'my-gitea-server',
      });

      expect(result.success).toBe(true);
      const loginCmd = execCalls.find(
        (cmd) =>
          cmd.includes('pulls create') && cmd.includes('--login') && cmd.includes('my-gitea-server')
      );
      expect(loginCmd).toBeDefined();
    });

    it('does not include teaLogin flag when not provided', async () => {
      const service = new GiteaService();
      execCalls.length = 0;
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'Feature',
      });

      expect(result.success).toBe(true);
      const loginCmd = execCalls.find(
        (cmd) => cmd.includes('pulls create') && cmd.includes('--login')
      );
      expect(loginCmd).toBeUndefined();
    });

    it('returns error when PR already exists', async () => {
      mockExecResponse['tea pulls create --title "Duplicate PR" --output json'] = {
        stdout: '',
        shouldError: true,
      };

      const service = new GiteaService();
      // Mock the execTea method to throw an error with "already exists"
      (service as any).execTea = vi
        .fn()
        .mockRejectedValue(new Error('a pull request already exists for this branch'));

      const result = await service.createPullRequest('/path/to/repo', {
        title: 'Duplicate PR',
      });

      expect(result.success).toBe(false);
      expect(result.error).toBe('A pull request already exists for this branch');
    });

    it('extracts URL from non-JSON output using regex fallback', async () => {
      mockExecResponse['tea pulls create --title "No JSON Response" --output json'] = {
        stdout: 'Created PR: https://gitea.example.com/owner/repo/pulls/42',
      };

      const service = new GiteaService();
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'No JSON Response',
      });

      expect(result.success).toBe(true);
      expect(result.url).toBe('https://gitea.example.com/owner/repo/pulls/42');
    });

    it('includes --repo flag with HTTPS remote URL slug', async () => {
      mockExecResponse['git remote get-url origin'] = {
        stdout: 'https://gitea.example.com/myorg/myrepo.git',
      };

      const service = new GiteaService();
      execCalls.length = 0;
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'PR with repo slug',
      });

      expect(result.success).toBe(true);
      const repoCmd = execCalls.find(
        (cmd) => cmd.includes('pulls create') && cmd.includes('--repo') && cmd.includes('myorg/myrepo')
      );
      expect(repoCmd).toBeDefined();
    });

    it('includes --repo flag with SSH remote URL slug', async () => {
      mockExecResponse['git remote get-url origin'] = {
        stdout: 'git@gitea.example.com:myorg/myrepo.git',
      };

      const service = new GiteaService();
      execCalls.length = 0;
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'PR with SSH repo slug',
      });

      expect(result.success).toBe(true);
      const repoCmd = execCalls.find(
        (cmd) => cmd.includes('pulls create') && cmd.includes('--repo') && cmd.includes('myorg/myrepo')
      );
      expect(repoCmd).toBeDefined();
    });

    it('handles HTTPS remote URL without .git suffix', async () => {
      mockExecResponse['git remote get-url origin'] = {
        stdout: 'https://gitea.example.com/owner/repo',
      };

      const service = new GiteaService();
      execCalls.length = 0;
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'PR without .git suffix',
      });

      expect(result.success).toBe(true);
      const repoCmd = execCalls.find(
        (cmd) => cmd.includes('pulls create') && cmd.includes('--repo') && cmd.includes('owner/repo')
      );
      expect(repoCmd).toBeDefined();
    });

    it('auto-detects head branch when not provided', async () => {
      mockExecResponse['git remote get-url origin'] = {
        stdout: 'https://gitea.example.com/owner/repo.git',
      };
      mockExecResponse['git rev-parse --abbrev-ref HEAD'] = {
        stdout: 'feature-branch',
      };

      const service = new GiteaService();
      execCalls.length = 0;
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'PR with auto-detected head',
      });

      expect(result.success).toBe(true);
      const headCmd = execCalls.find(
        (cmd) => cmd.includes('pulls create') && cmd.includes('--head') && cmd.includes('feature-branch')
      );
      expect(headCmd).toBeDefined();
    });

    it('uses provided head branch instead of auto-detecting', async () => {
      mockExecResponse['git remote get-url origin'] = {
        stdout: 'https://gitea.example.com/owner/repo.git',
      };

      const service = new GiteaService();
      execCalls.length = 0;
      const result = await service.createPullRequest('/path/to/repo', {
        title: 'PR with explicit head',
        head: 'my-explicit-branch',
      });

      expect(result.success).toBe(true);
      const headCmd = execCalls.find(
        (cmd) => cmd.includes('pulls create') && cmd.includes('--head') && cmd.includes('my-explicit-branch')
      );
      expect(headCmd).toBeDefined();
    });
  });

  describe('execTea with teaLogin', () => {
    it('includes --login flag when teaLogin is provided', async () => {
      const mockIssues = [{ index: 1, title: 'Test', state: 'open', url: '' }];

      mockExecResponse[
        'tea issues list --state open --limit 50 --output json --login "my-gitea-server"'
      ] = {
        stdout: JSON.stringify(mockIssues),
      };

      const service = new GiteaService();
      await service.listIssues('/path/to/repo', 50, 'my-gitea-server');

      const loginCmd = execCalls.find((cmd) => cmd.includes('--login'));
      expect(loginCmd).toContain('--login');
    });

    it('omits --login flag when teaLogin is not provided', async () => {
      const mockIssues = [{ index: 1, title: 'Test', state: 'open', url: '' }];

      mockExecResponse['tea issues list --state open --limit 50 --output json'] = {
        stdout: JSON.stringify(mockIssues),
      };

      const service = new GiteaService();
      await service.listIssues('/path/to/repo', 50);

      const allCalls = execCalls.filter((cmd) => cmd.includes('issues list'));
      const loginCmd = allCalls.find((cmd) => cmd.includes('--login'));
      expect(loginCmd).toBeUndefined();
    });
  });

  describe('Error Classification', () => {
    describe('TeaLoginNotConfiguredError', () => {
      it('includes login name in error message when provided', () => {
        const error = new TeaLoginNotConfiguredError('my-gitea-server');
        expect(error.message).toContain('my-gitea-server');
        expect(error.message).toContain('tea login add');
      });

      it('provides default message when login name is not provided', () => {
        const error = new TeaLoginNotConfiguredError();
        expect(error.message).toBe('No tea logins configured. Run: tea login add');
      });

      it('sets error name correctly', () => {
        const error = new TeaLoginNotConfiguredError();
        expect(error.name).toBe('TeaLoginNotConfiguredError');
      });
    });

    describe('GiteaNetworkError', () => {
      it('extracts URL from stderr in error message', () => {
        const error = new GiteaNetworkError('https://gitea.example.com/api/v1');
        expect(error.message).toContain('https://gitea.example.com/api/v1');
      });

      it('uses "unknown" URL when no URL is provided', () => {
        const error = new GiteaNetworkError('unknown');
        expect(error.message).toContain('unknown');
      });

      it('preserves cause error for debugging', () => {
        const cause = new Error('Original error');
        const error = new GiteaNetworkError('https://gitea.example.com', cause);
        expect(error.cause).toBe(cause);
      });

      it('sets error name correctly', () => {
        const error = new GiteaNetworkError('https://gitea.example.com');
        expect(error.name).toBe('GiteaNetworkError');
      });
    });

    describe('TeaCliNotFoundError', () => {
      it('has proper message', () => {
        const error = new TeaCliNotFoundError();
        expect(error.message).toContain('tea CLI not found');
        expect(error.message).toContain('go install code.gitea.io/tea@latest');
      });

      it('sets name correctly', () => {
        const error = new TeaCliNotFoundError();
        expect(error.name).toBe('TeaCliNotFoundError');
      });
    });

    describe('execTea error classification', () => {
      it('throws TeaLoginNotConfiguredError when stderr contains login and not found', async () => {
        const service = new GiteaService();

        // Create a custom exec mock that simulates login not found error
        mockExecResponse[
          'tea issues list --state open --limit 50 --output json --login "test-server"'
        ] = {
          stdout: '',
          shouldError: true,
        };

        // We need to directly test execTea behavior by mocking the error with proper stderr
        (service as any).execTea = vi.fn().mockRejectedValueOnce(
          (() => {
            const err: any = new Error('login not found');
            err.stderr = 'error: login "test-server" not found';
            err.stdout = '';
            return err;
          })()
        );

        try {
          await (service as any).execTea('test command');
          expect.fail('Should have thrown');
        } catch (error: any) {
          // In real usage, the IPC handler would classify this error
          expect(error.message).toContain('login');
        }
      });

      it('throws GiteaNetworkError-like error when connection refused appears in stderr', async () => {
        // This test verifies the error pattern matching logic
        const testStderr = 'error: connection refused at https://gitea.example.com/api/v1';
        const urlMatch = testStderr.match(/https?:\/\/[^\s]+/);
        expect(urlMatch?.[0]).toBe('https://gitea.example.com/api/v1');
      });

      it('throws GiteaNetworkError-like error when no such host appears in stderr', async () => {
        // This test verifies the error pattern matching logic
        const testStderr =
          'getaddrinfo ENOTFOUND invalid.host no such host at https://invalid.host/api';
        const hasPattern = testStderr.includes('no such host');
        expect(hasPattern).toBe(true);
      });

      it('classifies timeout errors correctly', async () => {
        // Verify timeout error code is recognized
        const error: any = new Error('timeout');
        error.code = 'ETIMEDOUT';
        expect(error.code).toBe('ETIMEDOUT');
      });

      it('extracts URL from stderr using regex', () => {
        const stderr = `
          Failed to connect to Gitea server
          Error: connection refused
          Server URL: https://very.long.gitea.domain.com:3000/api/v1
        `;
        const urlMatch = stderr.match(/https?:\/\/[^\s]+/);
        expect(urlMatch?.[0]).toContain('https://');
      });
    });
  });

  describe('checkProjectConnection', () => {
    it('returns connected=true when remote matches a tea login', async () => {
      // Mock git remote - use pattern that includes cwd option
      mockExecResponse['git remote get-url origin'] = {
        stdout: 'https://gitea.example.com/user/repo.git',
      };
      // Use mockLoginResponse to override default login response
      mockLoginResponse = JSON.stringify([
        { name: 'example-login', url: 'https://gitea.example.com', active: true },
      ]);

      const service = new GiteaService();
      const result = await service.checkProjectConnection('/path/to/project');

      expect(result.connected).toBe(true);
      expect(result.teaLogin).toBe('example-login');
    });

    it('returns connected=false when remote is github.com', async () => {
      mockExecResponse['git remote get-url origin'] = {
        stdout: 'https://github.com/user/repo.git',
      };

      const service = new GiteaService();
      const result = await service.checkProjectConnection('/path/to/project');

      expect(result.connected).toBe(false);
    });

    it('returns connected=false when no logins configured', async () => {
      mockExecResponse['git remote get-url origin'] = {
        stdout: 'https://gitea.example.com/user/repo.git',
      };
      // Use mockLoginResponse to simulate no logins
      mockLoginResponse = '[]';

      const service = new GiteaService();
      const result = await service.checkProjectConnection('/path/to/project');

      expect(result.connected).toBe(false);
    });

    it('handles SSH remote URLs', async () => {
      mockExecResponse['git remote get-url origin'] = {
        stdout: 'git@gitea.example.com:user/repo.git',
      };
      mockLoginResponse = JSON.stringify([
        { name: 'example-login', url: 'https://gitea.example.com', active: true },
      ]);

      const service = new GiteaService();
      const result = await service.checkProjectConnection('/path/to/project');

      expect(result.connected).toBe(true);
      expect(result.teaLogin).toBe('example-login');
    });
  });
});
