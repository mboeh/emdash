import { beforeEach, describe, expect, it, vi } from 'vitest';
import { promisify } from 'util';

// Mock state for controlling CLI responses
let mockLoginResponse: string | null = null;
let mockLoginError: boolean = false;
const execCalls: string[] = [];

vi.mock('child_process', () => {
  const execImpl = (command: string, options?: any, callback?: any) => {
    const cb = typeof options === 'function' ? options : callback;
    execCalls.push(command);

    const respond = (stdout: string, shouldError: boolean = false) => {
      setImmediate(() => {
        if (shouldError) {
          cb?.(new Error('Command failed'), null, '');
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
        respond(JSON.stringify([
          { name: 'gitea.example.com', url: 'https://gitea.example.com', active: true },
          { name: 'work-gitea', url: 'https://git.work.com', active: false },
        ]));
      }
    } else {
      respond('');
    }

    return { kill: vi.fn() };
  };

  (execImpl as any)[promisify.custom] = (command: string, options?: any) => {
    return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
      execImpl(command, options, (err: any, stdout: string, stderr: string) => {
        if (err) {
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
import { GiteaService } from '../../main/services/GiteaService';

describe('GiteaService', () => {
  beforeEach(() => {
    execCalls.length = 0;
    mockLoginResponse = null;
    mockLoginError = false;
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
});
