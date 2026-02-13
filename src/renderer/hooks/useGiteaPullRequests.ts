import { useCallback, useState } from 'react';

interface GiteaPullRequest {
  number: number;
  title: string;
  head: { ref: string };
  base: { ref: string };
  html_url: string;
  draft?: boolean;
  updated_at?: string;
  user?: { login: string };
}

interface UseGiteaPullRequestsOptions {
  projectPath: string;
  teaLogin?: string;
}

export function useGiteaPullRequests({ projectPath, teaLogin }: UseGiteaPullRequestsOptions) {
  const [pullRequests, setPullRequests] = useState<GiteaPullRequest[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const api = typeof window !== 'undefined' ? (window as any).electronAPI : null;

  const loadPullRequests = useCallback(async () => {
    if (!api?.giteaListPullRequests || !projectPath) {
      setError('Gitea integration not available');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const result = await api.giteaListPullRequests({ projectPath, teaLogin });

      if (!result?.success) {
        throw new Error(result?.error || 'Failed to load pull requests');
      }

      setPullRequests(result.prs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pull requests');
      setPullRequests([]);
    } finally {
      setIsLoading(false);
    }
  }, [api, projectPath, teaLogin]);

  const createPullRequest = useCallback(
    async (options: {
      title: string;
      description?: string;
      base?: string;
      head?: string;
    }) => {
      if (!api?.giteaCreatePullRequest || !projectPath) {
        return { success: false, error: 'Gitea integration not available' };
      }

      try {
        const result = await api.giteaCreatePullRequest({
          projectPath,
          teaLogin,
          ...options,
        });

        if (result?.success) {
          // Refresh PR list after creation
          await loadPullRequests();
        }

        return result;
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to create pull request',
        };
      }
    },
    [api, projectPath, teaLogin, loadPullRequests]
  );

  return {
    pullRequests,
    isLoading,
    error,
    loadPullRequests,
    createPullRequest,
  };
}
