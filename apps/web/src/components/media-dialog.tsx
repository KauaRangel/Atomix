"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { apiFetch, mediaSrc } from "@/lib/http";
import type { MediaPatch } from "@/lib/media-patch";

export type MediaAction = "identify" | "images" | "metadata" | "tags";

export type MediaTarget = {
  itemId: string;
  scope: "movie" | "series" | "episode" | "season";
  title: string;
  /** Quando true, só identificação manual (streams IPTV sem arquivo local). */
  iptvOnly?: boolean;
  /** Título só de catálogo/add-on (sem arquivo na biblioteca). */
  catalogOnly?: boolean;
};

type Editor = {
  title: string;
  overview: string;
  year: number | null;
  releaseDate: string | null;
  rating: number | null;
  certification: string | null;
  originalLanguage: string | null;
  genreIds: number[];
  tmdbId: number | null;
  fileName: string;
  tagIds: string[];
  tags: Array<{ id: string; name: string }>;
  imageKinds: string[];
  season: number | null;
  episode: number | null;
};

export function MediaDialog({
  target,
  action,
  onClose,
}: {
  target: MediaTarget;
  action: MediaAction;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const picker = action === "identify" || action === "images";
  const title = action === "metadata" ? "Editar metadados" : "Gerenciar tags";

  return (
    <div className="technical-modal media-dialog">
      <button type="button" className="technical-modal-backdrop" aria-label="Fechar" onClick={onClose} />
      <section
        className={`technical-modal-card${picker ? " is-picker" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="media-dialog-title"
      >
        {picker ? null : (
          <header className="media-dialog-head">
            <div>
              <h2 id="media-dialog-title">{title}</h2>
              <p>{target.title}</p>
            </div>
            <button type="button" className="button button-secondary" onClick={onClose}>
              Fechar
            </button>
          </header>
        )}
        {action === "identify" ? <IdentifyPanel target={target} onClose={onClose} /> : null}
        {action === "images" ? <ImagesPanel target={target} onClose={onClose} /> : null}
        {action === "metadata" ? <MetadataPanel target={target} /> : null}
        {action === "tags" ? <TagsPanel target={target} /> : null}
      </section>
    </div>
  );
}

function publishMediaUpdate(detail: MediaPatch) {
  window.dispatchEvent(new CustomEvent("atomix-media-updated", { detail }));
  window.dispatchEvent(new Event("atomix-catalog-changed"));
}

function imagePatch(itemId: string, kind: string, url: string): MediaPatch {
  const patch: MediaPatch = { itemId };
  if (kind === "poster") {
    patch.posterUrl = url;
  } else if (kind === "backdrop") {
    patch.backdropUrl = url;
    patch.landscapeUrl = url;
  } else if (kind === "landscape" || kind === "banner") {
    patch.landscapeUrl = url;
  } else if (kind === "logo") {
    patch.logoUrl = url;
  } else if (kind === "still") {
    patch.stillUrl = url;
    patch.landscapeUrl = url;
  }
  return patch;
}

const CARD_LABEL: Record<string, string> = {
  poster: "Principal",
  logo: "Logo",
  landscape: "Miniatura",
  banner: "Banner",
  still: "Miniatura",
  seasonPoster: "Principal",
  backdrop: "Imagem de fundo",
};

type SearchHit = {
  tmdbId: number;
  title: string;
  originalTitle?: string | null;
  year: string | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  type?: string;
};

type RemoteImage = {
  filePath: string;
  width?: number | null;
  height?: number | null;
  language?: string | null;
  voteAverage?: number | null;
  voteCount?: number | null;
  thumbUrl: string | null;
  previewUrl: string | null;
};

function imageGroups(scope: MediaTarget["scope"]) {
  if (scope === "episode") {
    return { primary: ["still"], backdrops: [] as string[] };
  }
  if (scope === "season") {
    return { primary: ["seasonPoster"], backdrops: [] as string[] };
  }
  return { primary: ["poster", "logo", "landscape", "banner"], backdrops: ["backdrop"] };
}

function IdentifyPanel({ target, onClose }: { target: MediaTarget; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [year, setYear] = useState("");
  const [tmdbId, setTmdbId] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [chosen, setChosen] = useState<SearchHit | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"form" | "results">("form");
  const type = target.scope === "movie" ? "movie" : "series";

  useEffect(() => {
    if (view !== "results") {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setView("form");
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [view]);

  async function search(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setStatus(null);
    setChosen(null);
    try {
      const id = Number(tmdbId);
      if (Number.isInteger(id) && id > 0) {
        const response = await apiFetch(`/catalog/${type === "movie" ? "movies" : "series"}/${id}`);
        const payload = (await response.json()) as SearchHit & { message?: string };
        if (!response.ok) {
          setHits([]);
          setStatus(payload.message ?? "Não foi possível consultar esse id. Os dados atuais foram preservados.");
          return;
        }
        setHits([{ ...payload, type }]);
        setView("results");
        return;
      }
      if (!title.trim()) {
        setStatus("Informe o nome ou o id do TMDB.");
        return;
      }
      const response = await apiFetch(
        `/catalog/${type === "movie" ? "movies" : "series"}/search?q=${encodeURIComponent(title.trim())}`,
      );
      const payload = (await response.json()) as { items?: SearchHit[]; message?: string };
      if (!response.ok) {
        setStatus(payload.message ?? "A consulta falhou. Os dados atuais foram preservados.");
        return;
      }
      const found = (payload.items ?? []).filter((item) => !year.trim() || item.year === year.trim());
      setHits(found.map((item) => ({ ...item, type })));
      setView("results");
      setStatus(found.length === 0 ? "Nenhum resultado para essa busca." : null);
    } catch {
      setHits([]);
      setStatus("A consulta falhou. Os dados atuais foram preservados.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!chosen || busy) {
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const response = await apiFetch(`/libraries/items/${encodeURIComponent(target.itemId)}/metadata`, {
        method: "POST",
        body: JSON.stringify({ tmdbId: chosen.tmdbId, scope: target.scope }),
      });
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        setStatus(payload?.message ?? "Não foi possível identificar. Os dados atuais foram preservados.");
        return;
      }
      const image = chosen.posterUrl ?? chosen.backdropUrl ?? null;
      publishMediaUpdate({
        itemId: target.itemId,
        ...(target.scope === "episode" ? {} : { title: chosen.title }),
        ...(chosen.year ? { year: chosen.year } : {}),
        ...(chosen.posterUrl ? { posterUrl: chosen.posterUrl } : {}),
        ...(chosen.backdropUrl ? { backdropUrl: chosen.backdropUrl } : {}),
        ...(image ? { landscapeUrl: chosen.backdropUrl ?? chosen.posterUrl ?? image } : {}),
      });
      onClose();
    } catch {
      setStatus("Não foi possível identificar. Os dados atuais foram preservados.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="media-picker">
      <PickerHead title="Identificar" onBack={() => (view === "results" ? setView("form") : onClose())} />
      {view === "form" ? (
        <form className="media-picker-form" onSubmit={(event) => void search(event)}>
          <p>Digite um ou mais critérios de busca. Exclua o critério para aumentar os resultados da busca.</p>
          <label>
            Nome
            <input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            Ano
            <input value={year} inputMode="numeric" onChange={(event) => setYear(event.target.value)} />
          </label>
          <label>
            Id do TMDB
            <input value={tmdbId} inputMode="numeric" onChange={(event) => setTmdbId(event.target.value)} />
          </label>
          <button type="submit" className="button button-primary" disabled={busy}>
            {busy ? "Buscando…" : "Busca"}
          </button>
          {status ? <p className="empty-note">{status}</p> : null}
        </form>
      ) : (
        <div className="media-picker-results">
          <h3>Resultados da busca</h3>
          {hits.length === 0 ? <p className="empty-note">{status ?? "Nenhum resultado para essa busca."}</p> : null}
          <ul className="media-poster-grid">
            {hits.map((hit) => (
              <li key={hit.tmdbId}>
                <button
                  type="button"
                  className={chosen?.tmdbId === hit.tmdbId ? "is-selected" : ""}
                  onClick={() => setChosen(hit)}
                >
                  {hit.posterUrl ? (
                    <img src={mediaSrc(hit.posterUrl) ?? hit.posterUrl} alt="" />
                  ) : (
                    <span className="media-poster-empty" />
                  )}
                </button>
                <strong>{hit.title}</strong>
                <small>{hit.year ?? "sem ano"}</small>
                <small>TheMovieDb</small>
              </li>
            ))}
          </ul>
          <button type="button" className="button button-primary" disabled={!chosen || busy} onClick={() => void confirm()}>
            {busy ? "Salvando…" : "Identificar"}
          </button>
          {status && hits.length > 0 ? <p className="empty-note">{status}</p> : null}
        </div>
      )}
    </div>
  );
}

function ImagesPanel({ target, onClose }: { target: MediaTarget; onClose: () => void }) {
  const groups = imageGroups(target.scope);
  const kinds = [...groups.primary, ...groups.backdrops];
  const [picking, setPicking] = useState<string | null>(null);
  const [images, setImages] = useState<RemoteImage[]>([]);
  const [allLanguages, setAllLanguages] = useState(true);
  const [source, setSource] = useState("all");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [sizes, setSizes] = useState<Record<string, string>>({});
  const uploadKind = useRef(kinds[0] ?? "poster");
  const fileRef = useRef<HTMLInputElement>(null);
  const visible = images.filter(
    (image) => allLanguages || !image.language || image.language === "pt" || image.language === "pt-BR",
  );

  useEffect(() => {
    if (!picking) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setPicking(null);
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [picking]);

  useEffect(() => {
    if (!picking) {
      return;
    }
    setBusy(true);
    setStatus(null);
    setImages([]);
    void apiFetch(
      `/libraries/items/${encodeURIComponent(target.itemId)}/images?kind=${picking}&scope=${target.scope}`,
    )
      .then((response) => response.json())
      .then((payload: { images?: RemoteImage[]; notice?: string | null }) => {
        setImages(payload.images ?? []);
        setStatus(payload.notice ?? null);
      })
      .catch(() => {
        setImages([]);
        setStatus("Não foi possível consultar as imagens. A imagem atual foi preservada.");
      })
      .finally(() => setBusy(false));
  }, [picking, target.itemId, target.scope]);

  function artworkSrc(kind: string) {
    return overrides[kind] ?? mediaSrc(`/media/artwork?item=${encodeURIComponent(target.itemId)}&kind=${kind}`);
  }

  function chooseFile(kind: string) {
    uploadKind.current = kind;
    fileRef.current?.click();
  }

  function openSearch(kind: string) {
    setStatus(null);
    setImages([]);
    setBusy(true);
    setPicking(kind);
  }

  async function saveRemote(image: RemoteImage, imageKind: string) {
    if (busy) {
      return;
    }
    setBusy(true);
    setStatus(null);
    const response = await apiFetch(`/libraries/items/${encodeURIComponent(target.itemId)}/images`, {
      method: "POST",
      body: JSON.stringify({ kind: imageKind, filePath: image.filePath, scope: target.scope }),
    });
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    if (!response.ok) {
      setStatus(payload?.message ?? "A imagem atual foi preservada.");
      setBusy(false);
      return;
    }
    const preview = image.previewUrl ?? image.thumbUrl;
    if (preview) {
      setOverrides((current) => ({ ...current, [imageKind]: preview }));
      publishMediaUpdate(imagePatch(target.itemId, imageKind, preview));
    } else {
      window.dispatchEvent(new Event("atomix-catalog-changed"));
    }
    setPicking(null);
    setBusy(false);
  }

  async function upload(file: File | undefined) {
    const imageKind = uploadKind.current;
    if (!file || busy || !imageKind) {
      return;
    }
    setBusy(true);
    setStatus(null);
    const preview = URL.createObjectURL(file);
    const body = new FormData();
    body.set("file", file);
    const response = await apiFetch(
      `/libraries/items/${encodeURIComponent(target.itemId)}/images/upload?kind=${imageKind}&scope=${target.scope}`,
      { method: "POST", body },
    );
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    if (!response.ok) {
      URL.revokeObjectURL(preview);
      setStatus(payload?.message ?? "A imagem atual foi preservada.");
      setBusy(false);
      return;
    }
    setOverrides((current) => ({ ...current, [imageKind]: preview }));
    publishMediaUpdate(imagePatch(target.itemId, imageKind, preview));
    setPicking(null);
    setBusy(false);
  }

  return (
    <div className="media-picker">
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void upload(file);
        }}
      />
      {picking ? (
        <>
          <PickerHead title="Busca" onBack={() => setPicking(null)} />
          <div className="media-search-tools">
            <label>
              Fonte
              <select value={source} onChange={(event) => setSource(event.target.value)}>
                <option value="all">Todos</option>
                <option value="tmdb">TheMovieDb</option>
              </select>
            </label>
            <label>
              Tipo
              <select value={picking} onChange={(event) => openSearch(event.target.value)}>
                {kinds.map((item) => (
                  <option key={item} value={item}>
                    {CARD_LABEL[item] ?? item}
                  </option>
                ))}
              </select>
            </label>
            <span>{visible.length === 0 ? "0 de 0" : `1-${visible.length} de ${visible.length}`}</span>
            <label className="media-check">
              <input
                type="checkbox"
                checked={allLanguages}
                onChange={(event) => setAllLanguages(event.target.checked)}
              />
              Todos os idiomas
            </label>
          </div>
          {visible.length === 0 && !busy ? (
            <p className="empty-note">{status ?? "Nenhuma imagem disponível para este tipo."}</p>
          ) : null}
          <ul className={`media-remote-grid${picking === "backdrop" || picking === "landscape" || picking === "banner" ? " is-wide" : ""}`}>
            {visible.map((image) => (
              <li key={image.filePath}>
                {image.thumbUrl ? <img src={image.thumbUrl} alt="" /> : <span className="media-poster-empty" />}
                <strong>TheMovieDb</strong>
                <small>
                  {image.voteAverage != null
                    ? `${image.voteAverage} · ${image.voteCount ?? 0} ${image.voteCount === 1 ? "voto" : "votos"}`
                    : image.width && image.height
                      ? `${image.width} x ${image.height}`
                      : "Imagem"}
                </small>
                <button
                  type="button"
                  aria-label={`Usar imagem ${CARD_LABEL[picking] ?? picking}`}
                  disabled={busy}
                  onClick={() => void saveRemote(image, picking)}
                >
                  <DownloadIcon />
                </button>
              </li>
            ))}
          </ul>
          {status && visible.length > 0 ? <p className="empty-note">{status}</p> : null}
        </>
      ) : (
        <>
          <PickerHead title="Editar imagens" onBack={onClose} />
          <ImageSection
            title="Imagens"
            kinds={groups.primary}
            artworkSrc={artworkSrc}
            sizes={sizes}
            onSize={(kind, size) => setSizes((current) => ({ ...current, [kind]: size }))}
            onSearch={openSearch}
            onUpload={chooseFile}
          />
          {groups.backdrops.length > 0 ? (
            <ImageSection
              title="Imagens de fundo"
              kinds={groups.backdrops}
              artworkSrc={artworkSrc}
              sizes={sizes}
              onSize={(kind, size) => setSizes((current) => ({ ...current, [kind]: size }))}
              onSearch={openSearch}
              onUpload={chooseFile}
            />
          ) : null}
          {status ? <p className="empty-note">{status}</p> : null}
        </>
      )}
    </div>
  );
}

function ImageSection({
  title,
  kinds,
  artworkSrc,
  sizes,
  onSize,
  onSearch,
  onUpload,
}: {
  title: string;
  kinds: string[];
  artworkSrc: (kind: string) => string | null;
  sizes: Record<string, string>;
  onSize: (kind: string, size: string) => void;
  onSearch: (kind: string) => void;
  onUpload: (kind: string) => void;
}) {
  if (kinds.length === 0) {
    return null;
  }
  return (
    <section className="media-image-section">
      <header>
        <h3>{title}</h3>
        <button type="button" aria-label={`Buscar ${title.toLowerCase()}`} onClick={() => onSearch(kinds[0] ?? "")}>
          <SearchIcon />
        </button>
        <button type="button" aria-label={`Enviar ${title.toLowerCase()}`} onClick={() => onUpload(kinds[0] ?? "")}>
          <PlusIcon />
        </button>
      </header>
      <div className="media-image-cards">
        {kinds.map((kind) => {
          const src = artworkSrc(kind);
          return (
            <article key={kind} className={`media-image-card is-${kind}`}>
              {src ? (
                <img
                  src={src}
                  alt=""
                  onLoad={(event) =>
                    onSize(kind, `${event.currentTarget.naturalWidth} x ${event.currentTarget.naturalHeight}`)
                  }
                  onError={(event) => event.currentTarget.remove()}
                />
              ) : (
                <span className="media-poster-empty" />
              )}
              <strong>{CARD_LABEL[kind] ?? kind}</strong>
              {sizes[kind] ? <small>{sizes[kind]}</small> : null}
              <div>
                <button type="button" aria-label={`Buscar ${CARD_LABEL[kind] ?? kind}`} onClick={() => onSearch(kind)}>
                  <SearchIcon />
                </button>
                <button type="button" aria-label={`Enviar ${CARD_LABEL[kind] ?? kind}`} onClick={() => onUpload(kind)}>
                  <PlusIcon />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function PickerHead({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <header className="media-picker-head">
      <button type="button" className="media-back" onClick={onBack} aria-label="Voltar">
        <BackIcon />
      </button>
      <h2 id="media-dialog-title">{title}</h2>
    </header>
  );
}

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M15.5 5.5 9 12l6.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="m16 16 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 6v12M6 12h12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5v10M8 11l4 4 4-4M6 19h12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MetadataPanel({ target }: { target: MediaTarget }) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [genres, setGenres] = useState<Array<{ id: number; name: string }>>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const episode = target.scope === "episode" || editor?.episode != null;

  useEffect(() => {
    void apiFetch(`/libraries/items/${encodeURIComponent(target.itemId)}`)
      .then((response) => response.json())
      .then((payload: Editor) => setEditor(payload))
      .catch(() => setStatus("Não foi possível carregar os metadados."));
    if (!episode) {
      void apiFetch(target.scope === "movie" ? "/catalog/genres/movies" : "/catalog/genres/series")
        .then((response) => response.json())
        .then((payload: Array<{ id: number; name: string }>) => setGenres(Array.isArray(payload) ? payload : []))
        .catch(() => undefined);
    }
  }, [episode, target.itemId, target.scope]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editor || busy) {
      return;
    }
    setBusy(true);
    setStatus(null);
    const body = episode
      ? {
          title: editor.title,
          overview: editor.overview,
          ...(editor.tmdbId ? { tmdbId: editor.tmdbId } : {}),
        }
      : {
          title: editor.title,
          overview: editor.overview,
          year: editor.year,
          releaseDate: editor.releaseDate || null,
          rating: editor.rating,
          certification: editor.certification,
          originalLanguage: editor.originalLanguage,
          genreIds: editor.genreIds,
          ...(editor.tmdbId ? { tmdbId: editor.tmdbId } : {}),
        };
    const response = await apiFetch(`/libraries/items/${encodeURIComponent(target.itemId)}/metadata`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    if (response.ok) {
      publishMediaUpdate({
        itemId: target.itemId,
        title: editor.title,
        ...(editor.year ? { year: String(editor.year) } : {}),
      });
    }
    setStatus(response.ok ? "Metadados salvos. Campos editados à mão não serão substituídos na próxima varredura." : payload?.message ?? "Não foi possível salvar. Os dados atuais foram preservados.");
    setBusy(false);
  }

  if (!editor) {
    return <p>{status ?? "Carregando metadados…"}</p>;
  }

  return (
    <form className="media-form" onSubmit={(event) => void save(event)}>
      <p className="empty-note">Arquivo: {editor.fileName}</p>
      <label>
        Título de exibição
        <input value={editor.title} onChange={(event) => setEditor({ ...editor, title: event.target.value })} required />
      </label>
      <label>
        Sinopse
        <textarea value={editor.overview} onChange={(event) => setEditor({ ...editor, overview: event.target.value })} />
      </label>
      {episode ? null : (
        <>
          <label>
            Ano
            <input
              value={editor.year ?? ""}
              inputMode="numeric"
              onChange={(event) =>
                setEditor({ ...editor, year: event.target.value ? Number(event.target.value) : null })
              }
            />
          </label>
          <label>
            Data de lançamento
            <input
              value={editor.releaseDate ?? ""}
              placeholder="AAAA-MM-DD"
              onChange={(event) => setEditor({ ...editor, releaseDate: event.target.value || null })}
            />
          </label>
          <label>
            Nota
            <input
              value={editor.rating ?? ""}
              inputMode="decimal"
              onChange={(event) =>
                setEditor({ ...editor, rating: event.target.value ? Number(event.target.value) : null })
              }
            />
          </label>
          <label>
            Classificação
            <input
              value={editor.certification ?? ""}
              onChange={(event) => setEditor({ ...editor, certification: event.target.value || null })}
            />
          </label>
          <label>
            Idioma original
            <input
              value={editor.originalLanguage ?? ""}
              maxLength={2}
              onChange={(event) => setEditor({ ...editor, originalLanguage: event.target.value || null })}
            />
          </label>
          <label>
            Gêneros
            <select
              multiple
              value={editor.genreIds.map(String)}
              onChange={(event) =>
                setEditor({
                  ...editor,
                  genreIds: [...event.target.selectedOptions].map((option) => Number(option.value)),
                })
              }
            >
              {genres.map((genre) => (
                <option key={genre.id} value={genre.id}>
                  {genre.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label>
        ID do TMDB
        <input
          value={editor.tmdbId ?? ""}
          inputMode="numeric"
          onChange={(event) =>
            setEditor({ ...editor, tmdbId: event.target.value ? Number(event.target.value) : null })
          }
        />
      </label>
      <button type="submit" className="button button-primary" disabled={busy}>
        {busy ? "Salvando…" : "Salvar metadados"}
      </button>
      {status ? <p className="empty-note">{status}</p> : null}
    </form>
  );
}

function TagsPanel({ target }: { target: MediaTarget }) {
  const [selected, setSelected] = useState<Array<{ id: string; name: string }>>([]);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Array<{ id: string; name: string }>>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void apiFetch(`/libraries/items/${encodeURIComponent(target.itemId)}`)
      .then((response) => response.json())
      .then((payload: Editor) => setSelected(payload.tags ?? []))
      .catch(() => setStatus("Não foi possível carregar as tags."));
  }, [target.itemId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void apiFetch(`/libraries/tags?q=${encodeURIComponent(query)}`)
        .then((response) => response.json())
        .then((payload: Array<{ id: string; name: string }>) => setFound(Array.isArray(payload) ? payload : []))
        .catch(() => setFound([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  async function createTag() {
    if (!query.trim() || busy) {
      return;
    }
    setBusy(true);
    const response = await apiFetch("/libraries/tags", {
      method: "POST",
      body: JSON.stringify({ name: query }),
    });
    const payload = (await response.json().catch(() => null)) as { id?: string; name?: string; message?: string } | null;
    if (response.ok && payload?.id && payload.name) {
      setSelected((current) =>
        current.some((item) => item.id === payload.id) ? current : [...current, { id: payload.id!, name: payload.name! }],
      );
      setQuery("");
    } else {
      setStatus(payload?.message ?? "Não foi possível criar a tag.");
    }
    setBusy(false);
  }

  async function save() {
    if (busy) {
      return;
    }
    setBusy(true);
    const response = await apiFetch(`/libraries/items/${encodeURIComponent(target.itemId)}/metadata`, {
      method: "POST",
      body: JSON.stringify({ tagIds: selected.map((item) => item.id) }),
    });
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    if (response.ok) {
      window.dispatchEvent(new Event("atomix-catalog-changed"));
    }
    setStatus(response.ok ? "Tags salvas. Elas continuam separadas dos gêneros." : payload?.message ?? "Não foi possível salvar as tags.");
    setBusy(false);
  }

  return (
    <div className="media-panel">
      <div className="media-tags">
        {selected.length === 0 ? <p>Nenhuma tag associada.</p> : null}
        {selected.map((tag) => (
          <button key={tag.id} type="button" onClick={() => setSelected((current) => current.filter((item) => item.id !== tag.id))}>
            {tag.name} · remover
          </button>
        ))}
      </div>
      <label>
        Pesquisar ou criar
        <input value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <ul className="media-results">
        {found.map((tag) => (
          <li key={tag.id}>
            <button
              type="button"
              onClick={() =>
                setSelected((current) => (current.some((item) => item.id === tag.id) ? current : [...current, tag]))
              }
            >
              {tag.name}
            </button>
          </li>
        ))}
      </ul>
      <div className="media-form-actions">
        <button type="button" className="button button-secondary" disabled={busy || !query.trim()} onClick={() => void createTag()}>
          Criar tag
        </button>
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void save()}>
          {busy ? "Salvando…" : "Salvar tags"}
        </button>
      </div>
      {status ? <p className="empty-note">{status}</p> : null}
    </div>
  );
}
