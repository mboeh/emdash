import { useCallback, useRef, useState } from 'react';
import { type GiteaIssueSummary } from '../types/gitea';

interface UseGiteaIssuesOptions {
  projectPath: string;
  teaLogin?: string;
}

export function useGiteaIssues({ projectPath, teaLogin }: UseGiteaIssuesOptions) {
  const [issues, setIssues] = useState<GiteaIssueSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const isMountedRef = useRef(true);

  const api = typeof window !== 'undefined' ? (window as any).electronAPI : null;

  const loadIssues = useCallback(async (limit: number = 50) => {
    if (!api?.giteaListIssues || !projectPath) {
      setError('Gitea integration not available');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const result = await api.giteaListIssues({ projectPath, limit, teaLogin });

      if (!isMountedRef.current) return;

      if (!result?.success) {
        throw new Error(result?.error || 'Failed to load Gitea issues');
      }

      // Map to GiteaIssueSummary format
      const mappedIssues: GiteaIssueSummary[] = (result.issues ?? []).map((issue: any) => ({
        number: issue.number,
        title: issue.title,
        body: issue.body ?? null,
        state: issue.state ?? null,
        html_url: issue.html_url ?? null,
        updated_at: issue.updated_at ?? null,
        assignees: issue.assignees ?? null,
        labels: issue.labels ?? null,
      }));

      setIssues(mappedIssues);
      setHasLoaded(true);
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load Gitea issues');
      setIssues([]);
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [api, projectPath, teaLogin]);

  const searchIssues = useCallback(async (searchTerm: string, limit: number = 20) => {
    if (!api?.giteaSearchIssues || !projectPath) {
      return [];
    }

    if (!searchTerm.trim()) {
      return issues;
    }

    try {
      const result = await api.giteaSearchIssues({ projectPath, searchTerm, limit, teaLogin });

      if (!result?.success) {
        return [];
      }

      return (result.issues ?? []).map((issue: any) => ({
        number: issue.number,
        title: issue.title,
        body: issue.body ?? null,
        state: issue.state ?? null,
        html_url: issue.html_url ?? null,
        updated_at: issue.updated_at ?? null,
        assignees: issue.assignees ?? null,
        labels: issue.labels ?? null,
      })) as GiteaIssueSummary[];
    } catch {
      return [];
    }
  }, [api, projectPath, teaLogin, issues]);

  const getIssue = useCallback(async (issueNumber: number) => {
    if (!api?.giteaGetIssue || !projectPath) {
      return null;
    }

    try {
      const result = await api.giteaGetIssue({ projectPath, issueNumber, teaLogin });

      if (!result?.success || !result.issue) {
        return null;
      }

      return {
        number: result.issue.number,
        title: result.issue.title,
        body: result.issue.body ?? null,
        state: result.issue.state ?? null,
        html_url: result.issue.html_url ?? null,
        updated_at: result.issue.updated_at ?? null,
        assignees: result.issue.assignees ?? null,
        labels: result.issue.labels ?? null,
      } as GiteaIssueSummary;
    } catch {
      return null;
    }
  }, [api, projectPath, teaLogin]);

  const reset = useCallback(() => {
    setIssues([]);
    setIsLoading(false);
    setError(null);
    setHasLoaded(false);
  }, []);

  return {
    issues,
    isLoading,
    error,
    hasLoaded,
    loadIssues,
    searchIssues,
    getIssue,
    reset,
  };
}
