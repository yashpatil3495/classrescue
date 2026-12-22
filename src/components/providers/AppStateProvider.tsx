"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  ActivityHistoryEntry,
  AppState,
  Disruption,
  Faculty,
  Lecture,
  Room,
  StudentNotice,
  TimetableConfig,
  ValidationResult,
} from "@/types/domain";
import { APP_STATE_VERSION, TIMETABLE_CONFIG } from "@/data/seed";
import { validateTimetable } from "@/lib/validator";

export interface DashboardMetrics {
  totalLectures: number;
  activeDisruptions: number;
  resolvedLectures: number;
  unresolvedLectures: number;
  detectedConflicts: number;
  changedLectures: number;
  unchangedLectures: number;
}

export interface ServerApplyResult {
  ok: boolean;
  error?: string;
}

export interface ClientAuthState {
  authenticated: boolean;
  role: "coordinator" | "viewer" | null;
  isCoordinator: boolean;
  emailVerified: boolean;
  user: {
    id?: string;
    email: string;
    name?: string | null;
    emailVerified: boolean;
  } | null;
}

interface StateApiResponse {
  ok: boolean;
  error?: string;
  authenticated?: boolean;
  role?: "coordinator" | "viewer" | null;
  isCoordinator?: boolean;
  emailVerified?: boolean;
  user?: ClientAuthState["user"];
  config: TimetableConfig;
  configVersion: number | null;
  faculty: Faculty[];
  rooms: Room[];
  classes: Array<{ id: string; name: string }>;
  lectures: Lecture[];
  activeDisruptions: Disruption[];
  notices: StudentNotice[];
  history: ActivityHistoryEntry[];
  validation: ValidationResult;
}

interface AppStateContextValue {
  state: AppState;
  auth: ClientAuthState;
  hydrated: boolean;
  loading: boolean;
  error: string | null;
  configVersion: number | null;
  faculty: readonly Faculty[];
  rooms: readonly Room[];
  config: TimetableConfig;
  classNames: string[];
  getFacultyName: (id: string) => string;
  getRoomName: (id: string) => string;
  getRoomById: (id: string) => Room | undefined;
  metrics: DashboardMetrics;
  liveValidation: ValidationResult;
  aiStatus: { configured: boolean; providerLabel: string } | null;
  refreshState: () => Promise<void>;
  applyProposalOption: (optionId: string) => Promise<ServerApplyResult>;
  resetDemo: () => Promise<ServerApplyResult>;
  signOut: () => Promise<void>;
}

const EMPTY_STATE: AppState = {
  version: APP_STATE_VERSION,
  lectures: [],
  activeDisruptions: [],
  notices: [],
  history: [],
  lastUpdatedAt: new Date(0).toISOString(),
};

const EMPTY_AUTH: ClientAuthState = {
  authenticated: false,
  role: null,
  isCoordinator: false,
  emailVerified: false,
  user: null,
};

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(EMPTY_STATE);
  const [auth, setAuth] = useState<ClientAuthState>(EMPTY_AUTH);
  const [faculty, setFaculty] = useState<readonly Faculty[]>([]);
  const [rooms, setRooms] = useState<readonly Room[]>([]);
  const [config, setConfig] = useState<TimetableConfig>(TIMETABLE_CONFIG);
  const [configVersion, setConfigVersion] = useState<number | null>(null);
  const [serverValidation, setServerValidation] =
    useState<ValidationResult | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<{
    configured: boolean;
    providerLabel: string;
  } | null>(null);

  const refreshState = useCallback(async () => {
    setLoading(true);
    setError(null);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const res = await fetch("/api/state", {
        cache: "no-store",
        signal: controller.signal,
      });
      const json = (await res.json()) as StateApiResponse;
      if (!res.ok || !json.ok) {
        throw new Error(
          json.error ?? `Server returned HTTP ${res.status} loading timetable.`
        );
      }

      setState({
        version: APP_STATE_VERSION,
        lectures: json.lectures,
        activeDisruptions: json.activeDisruptions,
        notices: json.notices,
        history: json.history,
        lastUpdatedAt: new Date().toISOString(),
      });
      setAuth({
        authenticated: Boolean(json.authenticated),
        role: json.role ?? null,
        isCoordinator: Boolean(json.isCoordinator),
        emailVerified: Boolean(json.emailVerified),
        user: json.user ?? null,
      });
      setFaculty(json.faculty);
      setRooms(json.rooms);
      setConfig(json.config);
      setConfigVersion(json.configVersion ?? null);
      setServerValidation(json.validation);
      setHydrated(true);
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === "AbortError"
          ? "Database request timed out after 15 seconds. Please check connectivity and retry."
          : err instanceof Error
          ? err.message
          : "Unable to reach the database server.";
      setError(msg);
      setHydrated(true);
    } finally {
      clearTimeout(timeout);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshState();

    fetch("/api/parse-disruption")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { configured?: boolean; providerLabel?: string } | null) => {
        if (data && typeof data.configured === "boolean" && data.providerLabel) {
          setAiStatus({
            configured: data.configured,
            providerLabel: data.providerLabel,
          });
        }
      })
      .catch(() => {
        setAiStatus(null);
      });
  }, [refreshState]);

  const classNames = useMemo(
    () => Array.from(new Set(state.lectures.map((l) => l.className))).sort(),
    [state.lectures]
  );

  const getFacultyName = useCallback(
    (id: string) => faculty.find((f) => f.id === id)?.name ?? id,
    [faculty]
  );

  const getRoomById = useCallback(
    (id: string) => rooms.find((r) => r.id === id),
    [rooms]
  );

  const getRoomName = useCallback(
    (id: string) => rooms.find((r) => r.id === id)?.name ?? id,
    [rooms]
  );

  const liveValidation = useMemo<ValidationResult>(() => {
    if (serverValidation) return serverValidation;
    return validateTimetable(state.lectures, state.activeDisruptions, {
      faculty,
      rooms,
      config,
    });
  }, [
    serverValidation,
    state.lectures,
    state.activeDisruptions,
    faculty,
    rooms,
    config,
  ]);

  const metrics = useMemo<DashboardMetrics>(() => {
    const changed = state.lectures.filter((l) => l.status === "changed").length;
    const unchanged = state.lectures.filter(
      (l) => l.status === "unchanged"
    ).length;
    const unresolved = state.lectures.filter(
      (l) => l.status === "unresolved"
    ).length;

    return {
      totalLectures: state.lectures.length,
      activeDisruptions: state.activeDisruptions.length,
      resolvedLectures: changed,
      unresolvedLectures: unresolved,
      detectedConflicts: liveValidation.hardConflicts.length,
      changedLectures: changed,
      unchangedLectures: unchanged,
    };
  }, [state.lectures, state.activeDisruptions.length, liveValidation]);

  const applyProposalOption = useCallback(
    async (optionId: string): Promise<ServerApplyResult> => {
      try {
        const res = await fetch(
          `/api/proposals/${encodeURIComponent(optionId)}/apply`,
          {
            method: "POST",
          }
        );
        const json = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !json.ok) {
          return {
            ok: false,
            error:
              json.error ?? `Failed to apply proposal (HTTP ${res.status}).`,
          };
        }
        await refreshState();
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : "Network error while applying proposal.",
        };
      }
    },
    [refreshState]
  );

  const resetDemo = useCallback(async (): Promise<ServerApplyResult> => {
    setError(null);
    try {
      const res = await fetch("/api/demo/reset", { method: "POST" });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        const msg = json.error ?? `Reset failed (HTTP ${res.status}).`;
        setError(msg);
        return { ok: false, error: msg };
      }
      await refreshState();
      return { ok: true };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Network error while resetting demo data.";
      setError(msg);
      return { ok: false, error: msg };
    }
  }, [refreshState]);

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "include",
      });
    } finally {
      setAuth(EMPTY_AUTH);
      await refreshState();
    }
  }, [refreshState]);

  const value = useMemo<AppStateContextValue>(
    () => ({
      state,
      auth,
      hydrated,
      loading,
      error,
      configVersion,
      faculty,
      rooms,
      config,
      classNames,
      getFacultyName,
      getRoomName,
      getRoomById,
      metrics,
      liveValidation,
      aiStatus,
      refreshState,
      applyProposalOption,
      resetDemo,
      signOut,
    }),
    [
      state,
      auth,
      hydrated,
      loading,
      error,
      configVersion,
      faculty,
      rooms,
      config,
      classNames,
      getFacultyName,
      getRoomName,
      getRoomById,
      metrics,
      liveValidation,
      aiStatus,
      refreshState,
      applyProposalOption,
      resetDemo,
      signOut,
    ]
  );

  return (
    <AppStateContext.Provider value={value}>
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error("useAppState must be used within AppStateProvider");
  }
  return ctx;
}
