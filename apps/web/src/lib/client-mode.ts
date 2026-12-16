/** Cliente Atomix — web, desktop ou TV. Na TV, ninguém é admin. */

export type AtomixClientMode = "web" | "desktop" | "tv";

export const CLIENT_MODE_STORAGE_KEY = "atomix.client";
export const CLIENT_MODE_QUERY = "client";

export function parseClientMode(value: string | null | undefined): AtomixClientMode | null {
  if (value === "tv" || value === "desktop" || value === "web") {
    return value;
  }
  return null;
}

export function detectClientModeFromUserAgent(userAgent: string): AtomixClientMode | null {
  if (/AtomixTV/i.test(userAgent)) {
    return "tv";
  }
  if (/AtomixDesktop/i.test(userAgent)) {
    return "desktop";
  }
  return null;
}

/** Só no browser. Prioridade: query → storage → user-agent. */
export function readClientMode(): AtomixClientMode {
  if (typeof window === "undefined") {
    return "web";
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = parseClientMode(params.get(CLIENT_MODE_QUERY));
    if (fromQuery) {
      window.localStorage.setItem(CLIENT_MODE_STORAGE_KEY, fromQuery);
      return fromQuery;
    }
    const fromStorage = parseClientMode(window.localStorage.getItem(CLIENT_MODE_STORAGE_KEY));
    if (fromStorage) {
      return fromStorage;
    }
  } catch {
    /* storage bloqueado */
  }
  return detectClientModeFromUserAgent(window.navigator.userAgent) ?? "web";
}

export function isTvClient(): boolean {
  return readClientMode() === "tv";
}

/** Boot script: aplica data-client cedo (antes do React). */
export const CLIENT_MODE_BOOT_SCRIPT = `(function(){try{var q=new URLSearchParams(location.search).get(${JSON.stringify(CLIENT_MODE_QUERY)});var s=null;try{s=localStorage.getItem(${JSON.stringify(CLIENT_MODE_STORAGE_KEY)});}catch(e){}var ua=/AtomixTV/i.test(navigator.userAgent)?"tv":/AtomixDesktop/i.test(navigator.userAgent)?"desktop":null;var m=(q==="tv"||q==="desktop"||q==="web")?q:(s==="tv"||s==="desktop"||s==="web")?s:ua||"web";if(q==="tv"||q==="desktop"||q==="web"){try{localStorage.setItem(${JSON.stringify(CLIENT_MODE_STORAGE_KEY)},q);}catch(e){}}document.documentElement.setAttribute("data-client",m);}catch(e){}})();`;
