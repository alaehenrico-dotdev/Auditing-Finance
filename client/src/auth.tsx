import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ApiError, api, getToken, setToken } from "./api";
import { forgetCopies } from "./lib/draftStore";
import type { User } from "./types";

interface AuthState {
  user: User | null;
  /** True until we know whether a stored session is still valid. */
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  /** Replaces the password; clears the first-login requirement when it succeeds. */
  changePassword: (current: string, next: string) => Promise<void>;
  logout: () => void;
}

const Ctx = createContext<AuthState | null>(null);

// The signed-in person is remembered on this device so the app opens with no connection.
const USER_KEY = "finance.user";
const cachedUser = (): User | null => {
  try {
    return getToken() ? (JSON.parse(localStorage.getItem(USER_KEY) ?? "null") as User | null) : null;
  } catch {
    return null;
  }
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(cachedUser);
  // Only wait for the server when there is no remembered user to show meanwhile.
  const [loading, setLoading] = useState(() => getToken() !== null && cachedUser() === null);

  const logout = useCallback(() => {
    // End the sign-in on the server too (best effort: offline or already expired is fine).
    if (getToken()) void api.serverLogout().catch(() => {});
    setToken(null);
    localStorage.removeItem(USER_KEY);
    forgetCopies();
    setUser(null);
  }, []);

  useEffect(() => {
    if (getToken() === null) return;
    api
      .me()
      .then((r) => {
        setUser(r.user);
        localStorage.setItem(USER_KEY, JSON.stringify(r.user));
      })
      // Signed out only when the server says the session is over. No connection keeps you in.
      .catch((e) => {
        if (e instanceof ApiError && e.status === 0) return;
        if (e instanceof ApiError && e.status !== 401) return;
        logout();
      })
      .finally(() => setLoading(false));
  }, [logout]);

  useEffect(() => {
    window.addEventListener("auth:expired", logout);
    return () => window.removeEventListener("auth:expired", logout);
  }, [logout]);

  const login = useCallback(async (username: string, password: string) => {
    const r = await api.login(username, password);
    setToken(r.token);
    localStorage.setItem(USER_KEY, JSON.stringify(r.user));
    setUser(r.user);
  }, []);

  const changePassword = useCallback(async (current: string, next: string) => {
    const r = await api.changePassword(current, next);
    setToken(r.token);
    localStorage.setItem(USER_KEY, JSON.stringify(r.user));
    setUser(r.user);
  }, []);

  return <Ctx.Provider value={{ user, loading, login, logout, changePassword }}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
