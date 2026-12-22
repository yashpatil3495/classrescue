import type { AppState } from "@/types/domain";
import {
  APP_STATE_VERSION,
  createInitialAppState,
  STORAGE_KEY,
} from "@/data/seed";

function isValidAppState(value: unknown): value is AppState {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<AppState>;
  return (
    candidate.version === APP_STATE_VERSION &&
    Array.isArray(candidate.lectures) &&
    candidate.lectures.length > 0 &&
    Array.isArray(candidate.activeDisruptions) &&
    Array.isArray(candidate.notices) &&
    Array.isArray(candidate.history)
  );
}

export function loadAppState(): AppState {
  if (typeof window === "undefined") {
    return createInitialAppState();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialAppState();
    const parsed: unknown = JSON.parse(raw);
    if (!isValidAppState(parsed)) {
      return createInitialAppState();
    }
    return parsed;
  } catch {
    return createInitialAppState();
  }
}

export function saveAppState(state: AppState): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearAppState(): AppState {
  const initial = createInitialAppState();
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
    } catch {
      // ignore storage quota / privacy errors
    }
  }
  return initial;
}
