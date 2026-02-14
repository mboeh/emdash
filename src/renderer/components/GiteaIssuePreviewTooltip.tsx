import React, { useEffect, useState } from 'react';
import { type GiteaIssueSummary } from '../types/gitea';

interface GiteaIssuePreviewTooltipProps {
  projectPath: string;
  issueNumber: number;
  teaLogin?: string;
}

export const GiteaIssuePreviewTooltip: React.FC<GiteaIssuePreviewTooltipProps> = ({
  projectPath,
  issueNumber,
  teaLogin,
}) => {
  const [issue, setIssue] = useState<GiteaIssueSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    const fetchIssue = async () => {
      const api = (window as any).electronAPI;
      if (!api?.giteaGetIssue) {
        setError('Gitea API not available');
        setIsLoading(false);
        return;
      }

      try {
        const result = await api.giteaGetIssue({ projectPath, issueNumber, teaLogin });
        if (!mounted) return;

        if (result?.success && result.issue) {
          setIssue({
            number: result.issue.number,
            title: result.issue.title,
            body: result.issue.body ?? null,
            state: result.issue.state ?? null,
            html_url: result.issue.html_url ?? null,
            updated_at: result.issue.updated_at ?? null,
            assignees: result.issue.assignees ?? null,
            labels: result.issue.labels ?? null,
          });
        } else {
          setError(result?.error || 'Issue not found');
        }
      } catch (err) {
        if (!mounted) return;
        setError('Failed to load issue');
      } finally {
        if (mounted) setIsLoading(false);
      }
    };

    fetchIssue();

    return () => {
      mounted = false;
    };
  }, [projectPath, issueNumber, teaLogin]);

  if (isLoading) {
    return (
      <div className="max-w-xs p-2">
        <div className="animate-pulse space-y-2">
          <div className="h-4 w-3/4 rounded bg-muted" />
          <div className="h-3 w-full rounded bg-muted" />
          <div className="h-3 w-2/3 rounded bg-muted" />
        </div>
      </div>
    );
  }

  if (error || !issue) {
    return (
      <div className="max-w-xs p-2 text-sm text-muted-foreground">{error || 'Issue not found'}</div>
    );
  }

  // Truncate body to reasonable preview length
  const truncatedBody = issue.body
    ? issue.body.length > 200
      ? issue.body.slice(0, 200) + '…'
      : issue.body
    : null;

  return (
    <div className="max-w-sm space-y-2 p-2">
      <div className="flex items-start gap-2">
        <span className="text-xs font-medium text-muted-foreground">#{issue.number}</span>
        <span className="font-medium">{issue.title}</span>
      </div>

      {truncatedBody && <p className="text-sm text-muted-foreground">{truncatedBody}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {issue.state && (
          <span
            className={`rounded-full px-2 py-0.5 text-xs ${
              issue.state === 'open'
                ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100'
                : 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-100'
            }`}
          >
            {issue.state}
          </span>
        )}

        {issue.labels?.map((label, i) => (
          <span
            key={i}
            className="rounded-full bg-muted px-2 py-0.5 text-xs"
            style={
              label.color
                ? { backgroundColor: `#${label.color}20`, color: `#${label.color}` }
                : undefined
            }
          >
            {label.name}
          </span>
        ))}
      </div>

      {issue.assignees && issue.assignees.length > 0 && (
        <div className="text-xs text-muted-foreground">
          Assigned to: {issue.assignees.map((a) => a.login).join(', ')}
        </div>
      )}
    </div>
  );
};
