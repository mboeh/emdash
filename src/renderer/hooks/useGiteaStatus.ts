import { useCallback, useEffect, useState } from 'react';

interface GiteaLogin {
  name: string;
  url: string;
  active: boolean;
}

interface GiteaStatusCache {
  installed: boolean;
  authenticated: boolean;
  logins: string[];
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

  const syncCache = useCallback(
    (next: GiteaStatusCache) => {
      cachedGiteaStatus = next;
      setInstalled(next.installed);
      setAuthenticated(next.authenticated);
      setLogins(next.logins);
      setIsInitialized(true);
    },
    []
  );

  const checkStatus = useCallback(async () => {
    setIsLoading(true);
    try {
      const status = await window.electronAPI.giteaGetStatus();
      const normalized: GiteaStatusCache = {
        installed: !!status?.installed,
        authenticated: !!status?.authenticated,
        logins: status?.logins || [],
      };
      syncCache(normalized);
      return status;
    } catch (e) {
      console.error('Failed to check Gitea status:', e);
      const fallback: GiteaStatusCache = { installed: false, authenticated: false, logins: [] };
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
    // If we have cached status, mark as initialized but still refresh in background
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
    checkStatus,
    refresh,
  };
}
