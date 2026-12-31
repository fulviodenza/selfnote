/**
 * The web and desktop vault session: one VaultStore for the signed-in
 * account, a hook that re-renders on its changes, and the device's lock
 * behaviour (idle timer, shortcut, refresh on focus).
 */
import { useEffect, useSyncExternalStore } from "react";
import { VaultStore, indexedDbVaultCache } from "@selfnote/core";
import { req } from "../api";
import { syncUrl } from "../server";

let store: VaultStore | null = null;
let version = 0;
const subs = new Set<() => void>();
const bump = () => {
  version++;
  for (const cb of Array.from(subs)) cb();
};

export function vaultStore(): VaultStore {
  if (!store) {
    store = new VaultStore({
      request: req,
      syncUrl: syncUrl(),
      cache: typeof indexedDB !== "undefined" ? indexedDbVaultCache() : null,
    });
    store.subscribe(bump);
  }
  return store;
}

/** Signing out: drop the keys and the store with them. */
export function dropVaultStore() {
  store?.lock();
  store = null;
  bump();
}

const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
};

/** The store, re-rendering the caller whenever it changes. */
export function useVaults(): VaultStore {
  useSyncExternalStore(subscribe, () => version);
  return vaultStore();
}

/* ------------------------------------------------------------ auto-lock --- */

const LOCK_KEY = "selfnote_vault_lock_minutes";
export const LOCK_CHOICES = [
  { value: "5", label: "5 min" },
  { value: "15", label: "15 min" },
  { value: "60", label: "1 hour" },
  { value: "0", label: "Never" },
] as const;
export type LockChoice = (typeof LOCK_CHOICES)[number]["value"];

export function lockMinutes(): LockChoice {
  try {
    const raw = localStorage.getItem(LOCK_KEY);
    if (LOCK_CHOICES.some((c) => c.value === raw)) return raw as LockChoice;
  } catch {
    /* storage unavailable */
  }
  return "15";
}

export function setLockMinutes(value: LockChoice) {
  try {
    localStorage.setItem(LOCK_KEY, value);
  } catch {
    /* storage unavailable: the default applies */
  }
  bump();
}

/**
 * Mount once for the signed-in app: loads where the account stands, locks
 * after the chosen idle time, locks on Ctrl/Cmd+Shift+L, and picks up shares
 * and key changes when the window comes back and on a slow timer.
 */
export function useVaultSession(authed: boolean) {
  useEffect(() => {
    if (!authed) return;
    const s = vaultStore();
    void s.load().catch(() => undefined);

    let lastActive = Date.now();
    const active = () => {
      lastActive = Date.now();
    };
    const idle = setInterval(() => {
      const minutes = Number(lockMinutes());
      if (minutes > 0 && s.state === "unlocked" && Date.now() - lastActive > minutes * 60_000) s.lock();
    }, 15_000);
    const refresh = () => {
      if (s.state === "unlocked") void s.refresh().catch(() => undefined);
      else if (s.state === "locked" || s.state === "loading") void s.load().catch(() => undefined);
    };
    const slow = setInterval(refresh, 60_000);
    const onKey = (e: KeyboardEvent) => {
      active();
      if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        !e.altKey &&
        e.code === "KeyL" &&
        s.state === "unlocked"
      ) {
        e.preventDefault();
        s.lock();
      }
    };
    window.addEventListener("pointerdown", active, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(idle);
      clearInterval(slow);
      window.removeEventListener("pointerdown", active, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [authed]);
}
