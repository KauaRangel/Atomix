"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import {
  clearAvatar,
  fetchProfile,
  saveAvatarFromUrl,
  uploadAvatar,
} from "@/lib/profile";
import { mediaSrc } from "@/lib/http";

const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const FRAME = 220;
const OUTPUT = 384;

export function AvatarSettings({
  onSaved,
}: {
  onSaved?: (avatarUrl: string | null) => void;
}) {
  const [currentUrl, setCurrentUrl] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [urlValue, setUrlValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hasLocalFile, setHasLocalFile] = useState(false);
  const [imageEpoch, setImageEpoch] = useState(0);
  const localFile = useRef<File | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const imageEpochRef = useRef(0);
  const previewEpochRef = useRef(0);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(
    null,
  );

  useEffect(() => {
    void fetchProfile().then((profile) =>
      setCurrentUrl(mediaSrc(profile.avatarUrl)),
    );
  }, []);

  useEffect(() => {
    return () => {
      if (preview?.startsWith("blob:")) {
        URL.revokeObjectURL(preview);
      }
    };
  }, [preview]);

  function setSource(src: string, file: File | null) {
    if (preview?.startsWith("blob:")) {
      URL.revokeObjectURL(preview);
    }
    imageEpochRef.current += 1;
    setImageEpoch(imageEpochRef.current);
    localFile.current = file;
    setHasLocalFile(Boolean(file));
    setPreview(src);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError(null);
    setMessage(null);
  }

  function onFile(file: File | undefined) {
    if (!file) {
      return;
    }
    if (file.type && !ALLOWED.includes(file.type) && !file.type.startsWith("image/")) {
      setError("Use JPEG, PNG, WebP ou GIF.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("A imagem deve ter no máximo 2 MB.");
      return;
    }
    setSource(URL.createObjectURL(file), file);
  }

  function parsedImageUrl(value: string) {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("protocol");
    }
    return parsed.toString();
  }

  function onPreviewUrl(event: FormEvent) {
    event.preventDefault();
    const value = urlValue.trim();
    if (!value) {
      setError("Informe o endereço da imagem.");
      return;
    }
    try {
      const href = parsedImageUrl(value);
      const request = previewEpochRef.current + 1;
      previewEpochRef.current = request;
      setError(null);
      const probe = new Image();
      let settled = false;
      const show = () => {
        if (settled || previewEpochRef.current !== request) {
          return;
        }
        settled = true;
        setSource(href, null);
      };
      const fail = () => {
        if (settled || previewEpochRef.current !== request) {
          return;
        }
        settled = true;
        setError("Não foi possível carregar a imagem deste endereço.");
      };
      probe.onload = show;
      probe.onerror = fail;
      probe.src = href;
      if (probe.complete) {
        if (probe.naturalWidth > 0) {
          show();
        } else {
          fail();
        }
      }
    } catch {
      setError("Informe um endereço http ou https válido.");
    }
  }

  async function onSaveUrl(event: FormEvent) {
    event.preventDefault();
    const value = urlValue.trim();
    if (!value) {
      setError("Informe o endereço da imagem.");
      return;
    }
    try {
      parsedImageUrl(value);
    } catch {
      setError("Informe um endereço http ou https válido.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const saved = await saveAvatarFromUrl(value);
      const url = await confirmSavedAvatar(saved.avatarUrl);
      localFile.current = null;
      setHasLocalFile(false);
      setCurrentUrl(url);
      setPreview(url);
      setMessage("Avatar atualizado a partir da URL.");
      onSaved?.(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha ao salvar a URL.");
    } finally {
      setBusy(false);
    }
  }

  async function onSaveCrop() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const blob = await cropCurrent();
      const saved = await uploadAvatar(blob);
      const url = await confirmSavedAvatar(saved.avatarUrl);
      localFile.current = null;
      setHasLocalFile(false);
      setCurrentUrl(url);
      setPreview(url);
      setMessage("Avatar recortado e salvo.");
      onSaved?.(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha ao salvar.");
    } finally {
      setBusy(false);
    }
  }

  async function cropCurrent() {
    const file = localFile.current;
    if (file) {
      try {
        return await cropFile(file, zoom, offset);
      } catch (reason) {
        throw new Error(
          reason instanceof Error
            ? reason.message
            : "Não foi possível recortar este arquivo local.",
        );
      }
    }

    const image = imageRef.current;
    if (!image || !preview) {
      throw new Error("Escolha um arquivo local ou informe uma URL.");
    }
    if (/^https?:/i.test(preview)) {
      throw new Error(
        "Imagens remotas não podem ser recortadas neste navegador. Use “Salvar URL” ou envie um arquivo do computador.",
      );
    }
    return cropImageElement(image, zoom, offset);
  }

  async function onReset() {
    setBusy(true);
    setError(null);
    try {
      const saved = await clearAvatar();
      localFile.current = null;
      setHasLocalFile(false);
      setCurrentUrl(null);
      setPreview(null);
      setMessage("Avatar padrão restaurado.");
      onSaved?.(saved.avatarUrl);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha ao restaurar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-card">
      <h2>Avatar</h2>
      <p>
        Este avatar fica salvo no perfil ativo e aparece no menu, em um recorte
        circular.
      </p>
      {message ? (
        <p className="settings-status" data-state="saved">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="settings-status" data-state="error">
          {error}
        </p>
      ) : null}
      <div className="avatar-editor">
        <div
          className="avatar-crop"
          onPointerDown={(event) => {
            drag.current = {
              x: event.clientX,
              y: event.clientY,
              ox: offset.x,
              oy: offset.y,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!drag.current) {
              return;
            }
            setOffset({
              x: drag.current.ox + (event.clientX - drag.current.x),
              y: drag.current.oy + (event.clientY - drag.current.y),
            });
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
        >
          {preview || currentUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={imageEpoch}
              ref={imageRef}
              data-epoch={imageEpoch}
              src={
                preview?.startsWith("blob:")
                  ? preview
                  : (mediaSrc(preview ?? currentUrl) ?? "")
              }
              alt="Prévia do avatar"
              style={{
                transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
              }}
              onError={(event) => {
                if (Number(event.currentTarget.dataset.epoch) !== imageEpochRef.current) {
                  return;
                }
                if (!preview?.startsWith("blob:")) {
                  setError(
                    "Não foi possível carregar o avatar salvo. O arquivo pode estar inacessível no servidor.",
                  );
                  setMessage(null);
                }
              }}
            />
          ) : (
            <span>Sem imagem</span>
          )}
        </div>
        <div className="avatar-controls">
          <label>
            Enviar do computador
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(event) => onFile(event.target.files?.[0])}
            />
          </label>
          <form onSubmit={onPreviewUrl}>
            <label>
              Endereço da imagem
              <input
                value={urlValue}
                onChange={(event) => {
                  setUrlValue(event.target.value);
                  setError(null);
                }}
                placeholder="https://…"
              />
            </label>
            <div className="settings-library-actions">
              <button type="submit" className="button button-secondary">
                Pré-visualizar URL
              </button>
              <button
                type="button"
                className="button button-primary"
                disabled={busy || !urlValue.trim()}
                onClick={(event) => void onSaveUrl(event)}
              >
                Salvar URL
              </button>
            </div>
          </form>
          <label>
            Zoom
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
            />
          </label>
          <div className="settings-library-actions">
            <button
              type="button"
              className="button button-primary"
              disabled={busy || !hasLocalFile}
              onClick={() => void onSaveCrop()}
            >
              Recortar e salvar arquivo
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={busy}
              onClick={() => void onReset()}
            >
              Usar avatar padrão
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

async function cropFile(file: File, zoom: number, offset: { x: number; y: number }) {
  const bitmap = await decodeBitmap(file);
  try {
    return drawCrop(bitmap.width, bitmap.height, zoom, offset, (context, dx, dy, width, height) => {
      context.drawImage(bitmap, dx, dy, width, height);
    });
  } finally {
    bitmap.close();
  }
}

async function decodeBitmap(file: File) {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      /* alguns tipos caem no decode via elemento de imagem */
    }
  }
  const href = URL.createObjectURL(file);
  try {
    const image = await loadHtmlImage(href);
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context || image.naturalWidth < 2 || image.naturalHeight < 2) {
      throw new Error("A imagem local não pôde ser lida.");
    }
    context.drawImage(image, 0, 0);
    return await createImageBitmap(canvas);
  } finally {
    URL.revokeObjectURL(href);
  }
}

function loadHtmlImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("A imagem local não pôde ser lida."));
    image.src = src;
  });
}

async function cropImageElement(
  image: HTMLImageElement,
  zoom: number,
  offset: { x: number; y: number },
) {
  if (image.naturalWidth < 2 || image.naturalHeight < 2) {
    throw new Error("A prévia ainda não carregou. Aguarde a imagem aparecer e tente de novo.");
  }
  return drawCrop(
    image.naturalWidth,
    image.naturalHeight,
    zoom,
    offset,
    (context, dx, dy, width, height) => {
      context.drawImage(image, dx, dy, width, height);
    },
  );
}

function drawCrop(
  sourceWidth: number,
  sourceHeight: number,
  zoom: number,
  offset: { x: number; y: number },
  paint: (context: CanvasRenderingContext2D, dx: number, dy: number, width: number, height: number) => void,
) {
  if (sourceWidth < 2 || sourceHeight < 2) {
    return Promise.reject(new Error("A imagem não tem dimensões válidas para recorte."));
  }
  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT;
  canvas.height = OUTPUT;
  const context = canvas.getContext("2d");
  if (!context) {
    return Promise.reject(new Error("Não foi possível recortar a imagem neste navegador."));
  }
  const scale = Math.max(FRAME / sourceWidth, FRAME / sourceHeight) * zoom;
  const drawWidth = sourceWidth * scale * (OUTPUT / FRAME);
  const drawHeight = sourceHeight * scale * (OUTPUT / FRAME);
  const dx = (OUTPUT - drawWidth) / 2 + offset.x * (OUTPUT / FRAME);
  const dy = (OUTPUT - drawHeight) / 2 + offset.y * (OUTPUT / FRAME);
  context.fillStyle = "#111827";
  context.fillRect(0, 0, OUTPUT, OUTPUT);
  paint(context, dx, dy, drawWidth, drawHeight);
  return canvasToJpeg(canvas);
}

function canvasToJpeg(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Não foi possível gerar o JPEG do avatar."));
        }
      },
      "image/jpeg",
      0.92,
    );
  });
}

function confirmSavedAvatar(url: string | null) {
  const src = mediaSrc(url);
  if (!src) {
    return Promise.reject(
      new Error("O servidor não devolveu o endereço do avatar salvo."),
    );
  }
  return new Promise<string>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(src);
    image.onerror = () =>
      reject(
        new Error(
          "O arquivo foi gravado, mas o navegador não conseguiu lê-lo. Confira se a API está servindo /media/profile/avatar.",
        ),
      );
    image.src = src;
  });
}
