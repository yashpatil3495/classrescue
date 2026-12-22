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
  Faculty,
  RescueProposal,
  Room,
  TimetableConfig,
  ValidationResult,
} from "@/types/domain";
import {
  createInitialAppState,
  FACULTY_ROSTER,
  ROOM_INVENTORY,
  TIMETABLE_CONFIG,
} from "@/data/seed";
import { clearAppState, loadAppState, saveAppState } from "@/lib/storage";
import {
  applyRescueProposal,
  type ApplyProposalResult,
} from "@/lib/rescue-service";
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

interface AppStateContextValue {
  state: AppState;
  hydrated: boolean;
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
  applyProposal: (proposal: RescueProposal) => ApplyProposalResult;
  resetDemo: () => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(() => createInitialAppState());
  const [hydrated, setHydrated] = useState(false);
  const [aiStatus, setAiStatus] = useState<{
    configured: boolean;
    providerLabel: string;
  } | null>(null);

  // Active resource catalog — defaults to seed until DB-backed API replaces it in Step 1–2
  const faculty = FACULTY_ROSTER;
  const rooms = ROOM_INVENTORY;
  const config = TIMETABLE_CONFIG;

  const classNames = useMemo(
    () =>
      Array.from(new Set(state.lectures.map((l) => l.className))).sort(),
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

  useEffect(() => {
    const loaded = loadAppState();
    setState(loaded);
    setHydrated(true);

    // Fetch server-side AI provider configuration status (no secrets exposed)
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
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveAppState(state);
  }, [state, hydrated]);

  const liveValidation = useMemo(
    () =>
      validateTimetable(state.lectures, state.activeDisruptions, {
        faculty,
        rooms,
        config,
      }),
    [state.lectures, state.activeDisruptions, faculty, rooms, config]
  );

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

  const applyProposal = useCallback(
    (proposal: RescueProposal): ApplyProposalResult => {
      const result = applyRescueProposal(state, proposal, {
        faculty,
        rooms,
        config,
      });
      if (result.ok && result.nextState) {
        setState(result.nextState);
        saveAppState(result.nextState);
      }
      return result;
    },
    [state, faculty, rooms, config]
  );

  const resetDemo = useCallback(() => {
    const resetEntry: ActivityHistoryEntry = {
      id: `hist-reset-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "demo_reset",
      affectedCount: 0,
      resolvedCount: 0,
      unresolvedCount: 0,
      changesSummary: ["Timetable, active disruptions, and notices reset to original seed state."],
      validationPassed: true,
    };
    const fresh = clearAppState();
    const withLog: AppState = {
      ...fresh,
      history: [resetEntry],
    };
    setState(withLog);
    saveAppState(withLog);
  }, []);

  const value = useMemo<AppStateContextValue>(
    () => ({
      state,
      hydrated,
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
      applyProposal,
      resetDemo,
    }),
    [
      state,
      hydrated,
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
      applyProposal,
      resetDemo,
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
