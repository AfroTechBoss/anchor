import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, tokenStore } from "./api";
import type { Role, User } from "./types";

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hasRole: (...roles: Role[]) => boolean;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const loadMe = useCallback(async () => {
    if (!tokenStore.get()) { setUser(null); setLoading(false); return; }
    try { setUser((await api.get<User>("/auth/me")).data); }
    catch { setUser(null); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    loadMe();
    const out = () => setUser(null);
    window.addEventListener("anchor:logged-out", out);
    return () => window.removeEventListener("anchor:logged-out", out);
  }, [loadMe]);

  const login = async (email: string, password: string) => {
    const r = await api.post<{ access_token: string }>("/auth/login", { email, password });
    tokenStore.set(r.data.access_token);
    await loadMe();
  };
  const logout = async () => {
    try { await api.post("/auth/logout"); } catch { /* token may already be invalid */ }
    tokenStore.clear();
    setUser(null);
  };
  const hasRole = (...roles: Role[]) => !!user && user.roles.some((r) => roles.includes(r));

  return <Ctx.Provider value={{ user, loading, login, logout, hasRole }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}

export const WRITE_ROLES: Role[] = ["super_admin", "investigator"];
export const CONSOLE_ROLES: Role[] = ["super_admin", "investigator", "analyst"];
