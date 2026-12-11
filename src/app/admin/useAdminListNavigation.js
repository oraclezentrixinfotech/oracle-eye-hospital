"use client";

import { useCallback, useEffect, useTransition, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export function useAdminListNavigation(serverState) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const hasServerState = Boolean(serverState);
  const committedSearch = serverState?.search || "";
  const [search, setSearch] = useState(serverState?.search || "");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (serverState) setSearch(serverState.search || "");
  }, [serverState?.search]);

  const updateQuery = useCallback((updates) => {
    if (!hasServerState) return;

    const params = new URLSearchParams(queryString);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === undefined || value === "") {
        params.delete(key);
      } else {
        params.set(key, String(value));
      }
    }

    const query = params.toString();
    startTransition(() => {
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  }, [hasServerState, pathname, queryString, router, startTransition]);

  useEffect(() => {
    if (!hasServerState || search === committedSearch) return undefined;

    const timeout = window.setTimeout(() => {
      updateQuery({ q: search.trim() || null, page: 1 });
    }, 400);

    return () => window.clearTimeout(timeout);
  }, [committedSearch, hasServerState, search, updateQuery]);

  return { search, setSearch, updateQuery, isPending };
}
