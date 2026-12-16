/**
 * Protótipo: importa opções visuais de um manifesto estilo Stremio Top Today.
 * As opções vivem no caminho da URL (key=value|…), não no JSON do manifesto.
 */

export type VisualSupport = "full" | "preview" | "none";

export type ExternalVisualValue = boolean | string | null;

export type ExternalVisualOption = {
  key: string;
  group: "backdrop" | "poster" | "other";
  label: string;
  value: ExternalVisualValue;
  support: VisualSupport;
  note: string;
};

export type ExternalVisualConfig = {
  sourceUrl: string;
  manifestName: string | null;
  manifestDescription: string | null;
  options: ExternalVisualOption[];
};

/** Estado aplicado só à prévia local (não altera cards do app). */
export type VisualPreviewSettings = {
  orientation: "vertical" | "horizontal";
  showLogos: boolean;
  showTags: boolean;
  showRank: boolean;
  posterLanguage: string | null;
  backdropLanguage: string | null;
  textlessArtwork: boolean;
  digitalOnly: boolean;
  listLang: string | null;
};

const OPTION_META: Record<
  string,
  {
    group: ExternalVisualOption["group"];
    label: string;
    support: VisualSupport;
    note: string;
  }
> = {
  backdropTags: {
    group: "backdrop",
    label: "Etiquetas no fundo",
    support: "preview",
    note: "Só na prévia: o Atomix ainda não desenha etiquetas gráficas em backdrops.",
  },
  backdropLogos: {
    group: "backdrop",
    label: "Logotipos no fundo",
    support: "preview",
    note: "Na prévia paisagem, o logo do título pode aparecer; não muda o catálogo.",
  },
  backdropRanked: {
    group: "backdrop",
    label: "Classificação no fundo",
    support: "preview",
    note: "Simula o ranking Top 10 na prévia horizontal.",
  },
  backdropLanguage: {
    group: "backdrop",
    label: "Idioma do fundo",
    support: "none",
    note: "O Atomix usa a arte da biblioteca local; não troca idioma TMDB aqui.",
  },
  backdropTextlessArtwork: {
    group: "backdrop",
    label: "Arte sem texto (fundo)",
    support: "none",
    note: "Sem busca automática de artes textless no protótipo.",
  },
  posterTags: {
    group: "poster",
    label: "Etiquetas no pôster",
    support: "preview",
    note: "Badge simulado só na prévia dos cards.",
  },
  posterLogos: {
    group: "poster",
    label: "Logotipos no pôster",
    support: "full",
    note: "Combina com o card Atomix que já pode sobrepor o logo.",
  },
  posterRanked: {
    group: "poster",
    label: "Classificação no pôster",
    support: "full",
    note: "Equivalente ao layout Top 10 vertical/horizontal.",
  },
  posterLanguage: {
    group: "poster",
    label: "Idioma do pôster",
    support: "none",
    note: "Sem troca de idioma de arte neste protótipo.",
  },
  textlessArtwork: {
    group: "poster",
    label: "Arte sem texto (pôster)",
    support: "none",
    note: "Não há pipeline de artes textless ligado à prévia.",
  },
  posterShape: {
    group: "poster",
    label: "Formato do pôster",
    support: "full",
    note: "landscape → horizontal; poster/portrait → vertical.",
  },
  digitalOnly: {
    group: "other",
    label: "Somente digitais",
    support: "none",
    note: "Filtro de catálogo externo; não altera a biblioteca Atomix.",
  },
  listLang: {
    group: "other",
    label: "Idioma da lista",
    support: "none",
    note: "Afeta o catálogo externo, não os cards locais.",
  },
};

const MAX_URL_LENGTH = 2048;
const MAX_RESPONSE_BYTES = 256_000;
const FETCH_TIMEOUT_MS = 10_000;

export function defaultVisualPreview(): VisualPreviewSettings {
  return {
    orientation: "vertical",
    showLogos: true,
    showTags: false,
    showRank: false,
    posterLanguage: null,
    backdropLanguage: null,
    textlessArtwork: false,
    digitalOnly: false,
    listLang: null,
  };
}

export function configToPreview(config: ExternalVisualConfig): VisualPreviewSettings {
  const get = (key: string) => config.options.find((item) => item.key === key)?.value;
  const shape = String(get("posterShape") ?? "poster").toLowerCase();
  const landscape = shape === "landscape" || shape === "horizontal";
  const ranked = Boolean(landscape ? get("backdropRanked") : get("posterRanked"));
  const logos = Boolean(landscape ? get("backdropLogos") : get("posterLogos"));
  const tags = Boolean(landscape ? get("backdropTags") : get("posterTags"));
  return {
    orientation: landscape ? "horizontal" : "vertical",
    showLogos: logos,
    showTags: tags,
    showRank: ranked,
    posterLanguage: asNullableString(get("posterLanguage")),
    backdropLanguage: asNullableString(get("backdropLanguage")),
    textlessArtwork: Boolean(get("textlessArtwork") ?? get("backdropTextlessArtwork")),
    digitalOnly: Boolean(get("digitalOnly")),
    listLang: asNullableString(get("listLang")),
  };
}

export function updateOption(
  config: ExternalVisualConfig,
  key: string,
  value: ExternalVisualValue,
): ExternalVisualConfig {
  return {
    ...config,
    options: config.options.map((option) =>
      option.key === key ? { ...option, value } : option,
    ),
  };
}

/** Bloqueia URLs claramente inseguras antes do fetch (proteção SSRF básica no cliente). */
export function assertSafeExternalManifestUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Informe o endereço do manifesto.");
  }
  if (trimmed.length > MAX_URL_LENGTH) {
    throw new Error("O endereço é longo demais.");
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("Endereço inválido.");
  }
  if (url.protocol !== "https:") {
    throw new Error("Use apenas endereços HTTPS.");
  }
  if (url.username || url.password) {
    throw new Error("O endereço não pode conter usuário ou senha.");
  }
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    throw new Error("Domínio interno não permitido.");
  }
  if (isPrivateOrReservedHost(host)) {
    throw new Error("Endereços de rede privada não são permitidos.");
  }
  return url;
}

export async function importExternalVisualConfig(
  rawUrl: string,
): Promise<ExternalVisualConfig> {
  const url = assertSafeExternalManifestUrl(rawUrl);
  const pathOptions = parseOptionsFromPath(url.pathname);
  if (pathOptions.length === 0) {
    throw new Error(
      "Não encontramos parâmetros visuais no endereço. Eles costumam vir no caminho, separados por |.",
    );
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: "GET",
      signal: controller.signal,
      redirect: "follow",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("A leitura demorou demais e foi cancelada.");
    }
    throw new Error("Não foi possível obter o manifesto. Verifique o endereço.");
  } finally {
    window.clearTimeout(timer);
  }

  if (!response.ok) {
    throw new Error(`O manifesto respondeu com erro HTTP ${response.status}.`);
  }

  const finalUrl = new URL(response.url);
  if (finalUrl.protocol !== "https:") {
    throw new Error("O redirecionamento saiu de HTTPS.");
  }
  if (isPrivateOrReservedHost(finalUrl.hostname.toLowerCase())) {
    throw new Error("O redirecionamento apontou para um endereço interno.");
  }

  const lengthHeader = response.headers.get("content-length");
  if (lengthHeader && Number(lengthHeader) > MAX_RESPONSE_BYTES) {
    throw new Error("A resposta do manifesto é grande demais.");
  }

  const text = await response.text();
  if (text.length > MAX_RESPONSE_BYTES) {
    throw new Error("A resposta do manifesto é grande demais.");
  }

  let manifestName: string | null = null;
  let manifestDescription: string | null = null;
  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    if (typeof json.name === "string") {
      manifestName = json.name;
    }
    if (typeof json.description === "string") {
      manifestDescription = json.description;
    }
  } catch {
    throw new Error("A resposta não é um JSON válido de manifesto.");
  }

  // Preferir parâmetros do caminho final (após redirects).
  const finalOptions = parseOptionsFromPath(finalUrl.pathname);
  const options = (finalOptions.length > 0 ? finalOptions : pathOptions).map(toOption);

  return {
    sourceUrl: finalUrl.toString(),
    manifestName,
    manifestDescription,
    options,
  };
}

export function parseOptionsFromPath(pathname: string): Array<{ key: string; value: ExternalVisualValue }> {
  const parts = pathname.split("/").filter(Boolean);
  const configPart =
    parts.find((part) => part.includes("=") && part.includes("|")) ??
    parts.find((part) => part.includes("=") && !part.endsWith(".json"));
  if (!configPart) {
    return [];
  }
  return configPart.split("|").flatMap((chunk) => {
    const eq = chunk.indexOf("=");
    if (eq <= 0) {
      return [];
    }
    const key = chunk.slice(0, eq).trim();
    const raw = chunk.slice(eq + 1).trim();
    if (!key || !(key in OPTION_META)) {
      return [];
    }
    return [{ key, value: parseValue(raw) }];
  });
}

function toOption(entry: { key: string; value: ExternalVisualValue }): ExternalVisualOption {
  const meta = OPTION_META[entry.key];
  return {
    key: entry.key,
    group: meta?.group ?? "other",
    label: meta?.label ?? entry.key,
    value: entry.value,
    support: meta?.support ?? "none",
    note: meta?.note ?? "Parâmetro desconhecido neste protótipo.",
  };
}

function parseValue(raw: string): ExternalVisualValue {
  if (raw === "true") {
    return true;
  }
  if (raw === "false") {
    return false;
  }
  if (raw === "null" || raw === "") {
    return null;
  }
  return raw;
}

function asNullableString(value: ExternalVisualValue | undefined): string | null {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  return null;
}

function isPrivateOrReservedHost(host: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const parts = host.split(".").map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) {
      return true;
    }
    if (a === 192 && b === 168) {
      return true;
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return true;
    }
    if (a === 169 && b === 254) {
      return true;
    }
    if (a === 100 && b >= 64 && b <= 127) {
      return true;
    }
  }
  // IPv6 literal simplificado
  if (host.includes(":")) {
    return true;
  }
  return false;
}
