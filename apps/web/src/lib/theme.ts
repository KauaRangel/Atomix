export const THEME_STORAGE_KEY = "atomix.theme";

export const THEMES = [
  {
    id: "atomix",
    label: "Padrão Atomix",
    description: "O visual atual do aplicativo, com a identidade escura e o azul de sempre.",
  },
  {
    id: "crimson",
    label: "Vermelho",
    description: "Mantém o Atomix escuro, com vermelho no lugar do azul de destaque.",
  },
  {
    id: "glass",
    label: "Glassmorphism / Liquid Glass",
    description: "Painéis de vidro fosco sobre um fundo quente, sem trocar a cor de destaque do Atomix.",
  },
  {
    id: "orbit",
    label: "Órbita",
    description:
      "Tema opcional premium: azul profundo, tipografia Plus Jakarta Sans e marca orbital refinada.",
  },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export function isThemeId(value: unknown): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

export function themeOwnerId(activeProfileId: string | null | undefined) {
  return activeProfileId || "device";
}

export function readThemeMap(raw: string | null): Partial<Record<string, ThemeId>> {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const map: Partial<Record<string, ThemeId>> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (isThemeId(value)) {
        map[key] = value;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export function themeFor(map: Partial<Record<string, ThemeId>>, owner: string): ThemeId {
  const value = map[owner];
  return isThemeId(value) ? value : "atomix";
}

export const THEME_BOOT_SCRIPT = `(function(){try{var map=JSON.parse(localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})||"{}");var session=JSON.parse(localStorage.getItem("atomix.session")||"null");var owner=session&&session.activeProfileId?session.activeProfileId:"device";var theme=map&&typeof map==="object"?map[owner]:"";var known=["glass","crimson","orbit"];if(known.indexOf(theme)>=0){document.documentElement.setAttribute("data-theme",theme);}else{document.documentElement.removeAttribute("data-theme");}if(/\\bEdg\\//.test(navigator.userAgent)){document.documentElement.setAttribute("data-engine","edge");}else{document.documentElement.removeAttribute("data-engine");}}catch(e){}})();`;
