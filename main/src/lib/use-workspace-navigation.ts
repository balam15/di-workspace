"use client";
import { useEffect, useMemo, useState, useRef, type Dispatch, type SetStateAction } from "react";
import { appPath } from "@/lib/paths";
import { DEFAULT_NAVIGATION, parseNavigation, navigationSearch, historyAction, updateNavigation, detailLocation, type DetailLocation, type NavigationState } from "@/lib/workspace-navigation";

export function useWorkspaceNavigation(isAdmin: boolean) {
  const [route, setRoute] = useState<NavigationState>(() => ({ ...DEFAULT_NAVIGATION }));
  const [ready, setReady] = useState(false);
  const last = useRef<NavigationState | null>(null);
  const restoring = useRef(false);
  const setters = useMemo(() => {
    function field<K extends keyof NavigationState>(key: K): Dispatch<SetStateAction<NavigationState[K]>> {
      return value => setRoute(prev => {
        const next = typeof value === "function" ? (value as (old: NavigationState[K]) => NavigationState[K])(prev[key]) : value;
        return updateNavigation(prev,key,next);
      });
    }
    return {
      setDetail: (patch: Partial<DetailLocation>) => setRoute(prev => ({...prev,...detailLocation({...prev,...patch})})),
      setPage: field("page"), setEnv: field("env"), setProjectFilter: field("projectFilter"), setAppFilter: field("appFilter"),
      setPlatformFilter: field("platformFilter"), setServerTypeFilter: field("serverTypeFilter"), setOsFilter: field("osFilter"), setMonitorFilter: field("monitorFilter"), setQualityFilter: field("qualityFilter"),
      setStatusFilter: field("statusFilter"), setSortKey: field("sortKey"), setAscending: field("ascending"), setPg: field("pg"),
      setReportType: field("reportType"), setSettingsTab: field("settingsTab"), setWorkspaceProject: field("workspaceProject"), setWorkspaceTab: field("workspaceTab"),
    };
  }, []);
  useEffect(() => {
    function restore() {
      restoring.current = true;
      const current = parseNavigation(window.location.search, isAdmin);
      last.current = current;
      setRoute(current);
      setReady(true);
    }
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [isAdmin]);
  useEffect(() => {
    if (!ready) return;
    const base = appPath("/");
    if (window.location.pathname !== base && window.location.pathname !== `${base}/`) return;
    const target = navigationSearch(route);
    const action = restoring.current || !last.current ? "replace" : historyAction(last.current, route);
    const hash = action === "replace" ? window.location.hash : "";
    restoring.current = false;
    last.current = route;
    if (window.location.search === target) return;
    // Native History API works with Next.js App Router on the existing authenticated page.
    // Query-only navigation avoids a server reload, new Nginx routes or unmounting the shell.
    if (action === "push") window.history.pushState(null, "", `${base}${target}`);
    else window.history.replaceState(null, "", `${base}${target}${hash}`);
  }, [ready, route]);
  return { route, setters, ready };
}
