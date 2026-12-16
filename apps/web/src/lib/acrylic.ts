import { themeOwnerId } from "@/lib/theme";

export const ACRYLIC_STORAGE_KEY = "atomix.acrylicBackground";

export function readAcrylicMap(raw: string | null): Partial<Record<string, boolean>> {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const map: Partial<Record<string, boolean>> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "boolean") {
        map[key] = value;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export function acrylicFor(map: Partial<Record<string, boolean>>, owner: string): boolean {
  return map[owner] === true;
}

export { themeOwnerId };

/** Aplica data-acrylic-bg no boot para evitar flash do fundo sólido. */
export const ACRYLIC_BOOT_SCRIPT = `(function(){try{var map=JSON.parse(localStorage.getItem(${JSON.stringify(ACRYLIC_STORAGE_KEY)})||"{}");var session=JSON.parse(localStorage.getItem("atomix.session")||"null");var owner=session&&session.activeProfileId?session.activeProfileId:"device";if(map&&typeof map==="object"&&map[owner]===true){document.documentElement.setAttribute("data-acrylic-bg","on");}else{document.documentElement.removeAttribute("data-acrylic-bg");}}catch(e){}})();`;
