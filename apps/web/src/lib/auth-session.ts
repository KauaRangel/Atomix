export type AuthProfile = {
  id: string;
  name: string;
  avatarUrl: string | null;
  isPrimary: boolean;
  pinEnabled?: boolean;
};

export type AuthSession = {
  token: string;
  account: { id: string; name: string; email: string; role?: "admin" | "user" };
  profiles: AuthProfile[];
  activeProfileId: string | null;
  maxProfiles: number;
};

const TOKEN_KEY = "atomix.token";
const SESSION_KEY = "atomix.session";

export function sessionToken() {
  if (typeof window === "undefined") {
    return "";
  }
  return window.localStorage.getItem(TOKEN_KEY) ?? "";
}

export function readSession(): AuthSession | null {
  if (typeof window === "undefined") {
    return null;
  }
  const raw = window.localStorage.getItem(SESSION_KEY);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as AuthSession;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession) {
  window.localStorage.setItem(TOKEN_KEY, session.token);
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession() {
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(SESSION_KEY);
}

export function authHeaders(): Record<string, string> {
  const token = sessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}
