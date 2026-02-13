import { useCallback, useEffect, useState } from 'react';

interface GiteaStatusCache {
  installed: boolean;
  authenticated: boolean;
  logins: string[];
  error?: string;
  errorCode?: string;
}

let cachedGiteaStatus: GiteaStatusCache | null = null;

export function useGiteaStatus() {
  const [installed, setInstalled] = useState<boolean>(() => cachedGiteaStatus?.installed ?? false);
  const [authenticated, setAuthenticated] = useState<boolean>(
    () => cachedGiteaStatus?.authenticated ?? false
  );
  const [logins, setLogins] = useState<string[]>(() => cachedGiteaStatus?.logins ?? []);
  const [isLoading, setIsLoading] = useState<boolean>(!cachedGiteaStatus);
  const [isInitialized, setIsInitialized] = useState<boolean>(!!cachedGiteaStatus);
  const [error, setError] = useState<string | null>(() => cachedGiteaStatus?.error ?? null);
  const [errorCode, setErrorCode] = useState<string | null>(
    () => cachedGiteaStatus?.errorCode ?? null
  );

  const syncCache = useCallback(
    (next: GiteaStatusCache) => {
      cachedGiteaStatus = next;
      setInstalled(next.installed);
      setAuthenticated(next.authenticated);
      setLogins(next.logins);
      setError(next.error ?? null);
      setErrorCode(next.errorCode ?? null);
      setIsInitialized(true);
    },
    []
  );

  const checkStatus = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    setErrorCode(null);
    try {
      const status = await window.electronAPI.giteaGetStatus();

      // Handle both success: false and success: true responses
      if (!status.success) {
        const normalized: GiteaStatusCache = {
          installed: false,
          authenticated: false,
          logins: [],
          error: status.error,
          errorCode: status.errorCode,
        };
        syncCache(normalized);
        return normalized;
      }

      const normalized: GiteaStatusCache = {
        installed: !!status.installed,
        authenticated: !!status.authenticated,
        logins: status.logins || [],
      };
      syncCache(normalized);
      return status;
    } catch (e) {
      console.error('Failed to check Gitea status:', e);
      const fallback: GiteaStatusCache = {
        installed: false,
        authenticated: false,
        logins: [],
        error: e instanceof Error ? e.message : 'Unknown error',
        errorCode: 'UNKNOWN',
      };
      syncCache(fallback);
      return fallback;
    } finally {
      setIsLoading(false);
    }
  }, [syncCache]);

  const refresh = useCallback(async () => {
    return checkStatus();
  }, [checkStatus]);

  useEffect(() => {
    if (cachedGiteaStatus) {
      setIsInitialized(true);
      void checkStatus();
      return;
    }
    void checkStatus();
  }, [checkStatus]);

  return {
    installed,
    authenticated,
    logins,
    isLoading,
    isInitialized,
    error,
    errorCode,
    checkStatus,
    refresh,
  };
}
