import { downloadUrl } from "@/lib/catalog";
import { sessionToken } from "@/lib/auth-session";

export type DownloadProgress = {
  receivedBytes: number;
  totalBytes: number | null;
  percent: number | null;
};

type SaveOptions = {
  itemId: string;
  episodeTitle?: string;
  suggestedName?: string;
  signal?: AbortSignal;
  onProgress?: (progress: DownloadProgress) => void;
};

export type SaveResult =
  | { mode: "file-picker"; ok: true; message?: undefined }
  | { mode: "anchor"; ok: true; message?: undefined }
  | { mode: "file-picker" | "anchor"; ok: false; message: string };

type SaveFilePickerWindow = Window & {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle>;
};

function supportsSavePicker() {
  const win = typeof window !== "undefined" ? (window as SaveFilePickerWindow) : null;
  return Boolean(win && typeof win.showSaveFilePicker === "function");
}

function fileNameFromDisposition(header: string | null, fallback: string) {
  if (!header) {
    return fallback;
  }
  const utf = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf?.[1]) {
    try {
      return decodeURIComponent(utf[1].trim());
    } catch {
      /* ignore */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() || fallback;
}

/**
 * Preferência: File System Access com pipeTo (rápido + progresso + cancelar).
 * Fallback: <a download> do navegador (gerenciador nativo, sem barra no Atomix).
 */
export async function saveDownload(options: SaveOptions): Promise<SaveResult> {
  const url = downloadUrl(options.itemId, options.episodeTitle);
  if (!supportsSavePicker()) {
    triggerAnchorDownload(url);
    return { mode: "anchor", ok: true };
  }

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        ...(sessionToken() ? { Authorization: `Bearer ${sessionToken()}` } : {}),
      },
      signal: options.signal,
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      return {
        mode: "file-picker",
        ok: false,
        message:
          body?.message ||
          (response.status === 400
            ? "Esta fonte só permite streaming e não pode ser baixada."
            : "Não foi possível baixar esta fonte."),
      };
    }
    if (!response.body) {
      return {
        mode: "file-picker",
        ok: false,
        message: "O servidor não enviou o arquivo.",
      };
    }

    const totalHeader = response.headers.get("content-length");
    const totalBytes = totalHeader ? Number(totalHeader) : null;
    const suggested =
      fileNameFromDisposition(
        response.headers.get("content-disposition"),
        options.suggestedName || "video.mp4",
      ) || "video.mp4";
    const contentType = response.headers.get("content-type") || "application/octet-stream";

    const picker = (window as SaveFilePickerWindow).showSaveFilePicker;
    if (!picker) {
      triggerAnchorDownload(url);
      return { mode: "anchor", ok: true };
    }
    const handle = await picker({
      suggestedName: suggested,
      types: [
        {
          description: "Vídeo",
          accept: { [contentType]: [`.${suggested.split(".").pop() || "mp4"}`] },
        },
      ],
    });
    const writable = await handle.createWritable();

    let receivedBytes = 0;
    let lastReport = 0;
    const report = (force = false) => {
      const now = performance.now();
      if (!force && now - lastReport < 200) {
        return;
      }
      lastReport = now;
      const percent =
        totalBytes != null && totalBytes > 0
          ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100))
          : null;
      options.onProgress?.({ receivedBytes, totalBytes, percent });
    };

    const meter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        receivedBytes += chunk.byteLength;
        report();
        controller.enqueue(chunk);
      },
    });

    try {
      await response.body.pipeThrough(meter).pipeTo(writable, {
        signal: options.signal,
      });
      report(true);
      return { mode: "file-picker", ok: true };
    } catch (error) {
      await writable.abort().catch(() => undefined);
      if (options.signal?.aborted) {
        return { mode: "file-picker", ok: false, message: "Download cancelado." };
      }
      throw error;
    }
  } catch (error) {
    if (
      options.signal?.aborted ||
      (error instanceof DOMException && error.name === "AbortError")
    ) {
      return { mode: "file-picker", ok: false, message: "Download cancelado." };
    }
    if (error instanceof DOMException && /NotAllowed|Security/i.test(error.name)) {
      triggerAnchorDownload(url);
      return { mode: "anchor", ok: true };
    }
    const message =
      error instanceof Error && /abort|cancel/i.test(error.message)
        ? "Download cancelado."
        : "Não foi possível salvar o arquivo neste navegador.";
    return { mode: "file-picker", ok: false, message };
  }
}

function triggerAnchorDownload(url: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return null;
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

export function languageLabel(hint: string | null | undefined) {
  if (!hint) {
    return null;
  }
  const key = hint.toLowerCase();
  if (key === "pt") {
    return "Português";
  }
  if (key === "en") {
    return "Inglês";
  }
  if (key === "es") {
    return "Espanhol";
  }
  return hint.toUpperCase();
}
