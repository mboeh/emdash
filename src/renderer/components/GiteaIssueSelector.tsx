import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Input } from './ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger } from './ui/select';
import { Search, AlertCircle, RefreshCw } from 'lucide-react';
import giteaLogo from '../../assets/images/gitea.png';
import { Separator } from './ui/separator';
import { Badge } from './ui/badge';
import { Spinner } from './ui/spinner';
import { type GiteaIssueSummary, type GiteaIssueLink } from '../types/gitea';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip';
import { GiteaIssuePreviewTooltip } from './GiteaIssuePreviewTooltip';

interface GiteaIssueSelectorProps {
  projectPath: string;
  teaLogin?: string;
  selectedIssue: GiteaIssueSummary | null;
  onIssueChange: (issue: GiteaIssueSummary | null) => void;
  linkedIssueMap?: ReadonlyMap<number, GiteaIssueLink>;
  linkedIssueMode?: 'disable' | 'hide';
  isOpen?: boolean;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
}

const EMPTY_LINKED_ISSUE_MAP = new Map<number, GiteaIssueLink>();

export const GiteaIssueSelector: React.FC<GiteaIssueSelectorProps> = ({
  projectPath,
  teaLogin,
  selectedIssue,
  onIssueChange,
  linkedIssueMap,
  linkedIssueMode = 'disable',
  isOpen = false,
  className = '',
  disabled = false,
  placeholder: customPlaceholder,
}) => {
  const [availableIssues, setAvailableIssues] = useState<GiteaIssueSummary[]>([]);
  const [isLoadingIssues, setIsLoadingIssues] = useState(false);
  const [issueListError, setIssueListError] = useState<string | null>(null);
  const [issueListErrorCode, setIssueListErrorCode] = useState<string | null>(null);
  const [hasRequestedIssues, setHasRequestedIssues] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<GiteaIssueSummary[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [visibleCount, setVisibleCount] = useState(10);
  const isMountedRef = useRef(true);

  const api = typeof window !== 'undefined' ? (window as any).electronAPI : null;
  const canListGitea = !!api?.giteaListIssues && !!projectPath;
  const issuesLoaded = availableIssues.length > 0;
  const noIssuesAvailable =
    hasRequestedIssues && !isLoadingIssues && !issuesLoaded && !issueListError;

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setAvailableIssues([]);
      setHasRequestedIssues(false);
      setIssueListError(null);
      setIssueListErrorCode(null);
      setIsLoadingIssues(false);
      setSearchTerm('');
      setSearchResults([]);
      setIsSearching(false);
      onIssueChange(null);
      setVisibleCount(10);
    }
  }, [isOpen, onIssueChange]);

  const loadIssues = useCallback(async () => {
    if (!canListGitea) return;

    setIsLoadingIssues(true);
    setIssueListError(null);
    setIssueListErrorCode(null);
    try {
      const result = await api.giteaListIssues({ projectPath, limit: 50, teaLogin });
      if (!isMountedRef.current) return;
      if (!result?.success) {
        setIssueListErrorCode(result?.errorCode ?? 'UNKNOWN');
        throw new Error(result?.error || 'Failed to load Gitea issues.');
      }
      setAvailableIssues(result.issues ?? []);
      setIssueListError(null);
      setIssueListErrorCode(null);
    } catch (error) {
      if (!isMountedRef.current) return;
      setAvailableIssues([]);
      setIssueListError(error instanceof Error ? error.message : 'Failed to load Gitea issues.');
    } finally {
      if (!isMountedRef.current) return;
      setIsLoadingIssues(false);
      setHasRequestedIssues(true);
    }
  }, [api, canListGitea, projectPath, teaLogin]);

  useEffect(() => {
    if (!isOpen || !canListGitea || isLoadingIssues || hasRequestedIssues) return;
    loadIssues();
  }, [isOpen, canListGitea, isLoadingIssues, hasRequestedIssues, loadIssues]);

  const searchIssues = useCallback(
    async (term: string) => {
      if (!term.trim()) {
        setSearchResults([]);
        setIsSearching(false);
        return;
      }
      if (!api?.giteaSearchIssues) return;
      setIsSearching(true);
      try {
        const result = await api.giteaSearchIssues({
          projectPath,
          searchTerm: term.trim(),
          limit: 20,
          teaLogin,
        });
        if (!isMountedRef.current) return;
        if (result?.success) setSearchResults(result.issues ?? []);
        else setSearchResults([]);
      } catch {
        if (!isMountedRef.current) return;
        setSearchResults([]);
      } finally {
        if (isMountedRef.current) setIsSearching(false);
      }
    },
    [api, projectPath, teaLogin]
  );

  useEffect(() => {
    const debounce = setTimeout(() => {
      if (searchTerm.trim()) searchIssues(searchTerm);
    }, 300);
    return () => clearTimeout(debounce);
  }, [searchTerm, searchIssues]);

  const effectiveLinkedMap = linkedIssueMap ?? EMPTY_LINKED_ISSUE_MAP;
  const displayIssues = searchTerm.trim() ? searchResults : availableIssues;

  const filteredIssues = useMemo(() => {
    if (linkedIssueMode === 'hide') {
      return displayIssues.filter((issue) => !effectiveLinkedMap.has(issue.number));
    }
    return displayIssues;
  }, [displayIssues, effectiveLinkedMap, linkedIssueMode]);

  const visibleIssues = filteredIssues.slice(0, visibleCount);
  const hasMore = filteredIssues.length > visibleCount;

  const placeholder = customPlaceholder ?? 'Select Gitea issue…';

  const handleSelect = useCallback(
    (val: string) => {
      if (val === '__none__') {
        onIssueChange(null);
        return;
      }
      const issueNum = parseInt(val, 10);
      const found = displayIssues.find((i) => i.number === issueNum);
      if (found) onIssueChange(found);
    },
    [displayIssues, onIssueChange]
  );

  const handleShowMore = () => setVisibleCount((c) => c + 10);

  return (
    <div className={`space-y-2 ${className}`}>
      <Select
        value={selectedIssue ? String(selectedIssue.number) : '__none__'}
        onValueChange={handleSelect}
        disabled={disabled || !canListGitea}
      >
        <SelectTrigger className="w-full">
          <div className="flex items-center gap-2 truncate">
            <img src={giteaLogo} alt="Gitea" className="h-4 w-4" />
            {selectedIssue ? (
              <span className="truncate">
                #{selectedIssue.number} {selectedIssue.title}
              </span>
            ) : (
              <span className="text-muted-foreground">{placeholder}</span>
            )}
          </div>
        </SelectTrigger>
        <SelectContent className="max-h-[300px]">
          <div className="sticky top-0 z-10 bg-popover p-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search issues…"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>
          <Separator />

          <SelectItem value="__none__">
            <span className="text-muted-foreground">No issue</span>
          </SelectItem>

          {isLoadingIssues || isSearching ? (
            <div className="flex items-center justify-center py-4">
              <Spinner />
            </div>
          ) : issueListError ? (
            <div className="space-y-2 px-2 py-4">
              <div className="flex items-center gap-2 text-sm text-destructive">
                <AlertCircle className="h-4 w-4" />
                {issueListError}
              </div>
              {issueListErrorCode === 'TEA_NOT_FOUND' && (
                <div className="text-xs text-muted-foreground">
                  <code className="rounded bg-muted px-1 py-0.5">
                    go install code.gitea.io/tea@latest
                  </code>
                </div>
              )}
              {issueListErrorCode === 'LOGIN_NOT_CONFIGURED' && (
                <div className="text-xs text-muted-foreground">
                  <code className="rounded bg-muted px-1 py-0.5">tea login add</code>
                </div>
              )}
              <button
                onClick={() => void loadIssues()}
                className="flex items-center gap-1 text-xs text-primary hover:underline"
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </button>
            </div>
          ) : noIssuesAvailable ? (
            <div className="px-2 py-4 text-center text-sm text-muted-foreground">
              No open issues found
            </div>
          ) : (
            <>
              {visibleIssues.map((issue) => {
                const isLinked = effectiveLinkedMap.has(issue.number);
                const linkedTask = effectiveLinkedMap.get(issue.number);
                const isDisabled = linkedIssueMode === 'disable' && isLinked;

                return (
                  <TooltipProvider key={issue.number} delayDuration={500}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <SelectItem
                          value={String(issue.number)}
                          disabled={isDisabled}
                          className="cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className="shrink-0 text-xs text-muted-foreground">
                              #{issue.number}
                            </span>
                            <span className="truncate">{issue.title}</span>
                            {issue.labels?.slice(0, 2).map((label, i) => (
                              <Badge
                                key={i}
                                variant="outline"
                                className="ml-1 text-xs"
                                style={
                                  label.color
                                    ? { borderColor: `#${label.color}`, color: `#${label.color}` }
                                    : undefined
                                }
                              >
                                {label.name}
                              </Badge>
                            ))}
                            {isLinked && linkedTask && (
                              <span className="ml-auto text-xs text-muted-foreground">
                                → {linkedTask.taskName}
                              </span>
                            )}
                          </div>
                        </SelectItem>
                      </TooltipTrigger>
                      <TooltipContent side="right" align="start" className="p-0">
                        <GiteaIssuePreviewTooltip
                          projectPath={projectPath}
                          issueNumber={issue.number}
                          teaLogin={teaLogin}
                        />
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                );
              })}
              {hasMore && (
                <button
                  onClick={handleShowMore}
                  className="w-full px-2 py-2 text-center text-sm text-primary hover:underline"
                >
                  Show more…
                </button>
              )}
            </>
          )}
        </SelectContent>
      </Select>
    </div>
  );
};
