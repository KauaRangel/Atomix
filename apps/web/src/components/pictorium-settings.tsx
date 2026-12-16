"use client";

import { useCallback, useEffect, useState } from "react";
import { HeadingWithTip } from "@/components/info-tip";
import { ToggleSwitch } from "@/components/toggle-switch";
import { apiFetch } from "@/lib/http";
import {
  DEFAULT_PICTORIUM_TEMPLATE,
  normalizePictoriumSettings,
  type PictoriumSettings,
} from "@/lib/pictorium";

type LoadState = "loading" | "ok" | "error";
type TestState = "idle" | "testing" | "ok" | "error";

async function readError(response: Response, fallback: string) {
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  return body?.message?.trim() || fallback;
}

export function PictoriumSettingsPanel() {
  const [status, setStatus] = useState<LoadState>("loading");
  const [draft, setDraft] = useState<PictoriumSettings>(normalizePictoriumSettings());
  const [baseline, setBaseline] = useState<PictoriumSettings>(normalizePictoriumSettings());
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testState, setTestState] = useState<TestState>("idle");
  const [testMessage, setTestMessage] = useState<string | null>(null);

  const dirty =
    draft.enabled !== baseline.enabled || draft.templateUrl !== baseline.templateUrl;

  const load = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      const response = await apiFetch("/settings");
      if (!response.ok) {
        throw new Error(await readError(response, "Não foi possível carregar as configurações."));
      }
      const payload = (await response.json()) as { pictorium?: PictoriumSettings };
      const next = normalizePictoriumSettings(payload.pictorium);
      setDraft(next);
      setBaseline(next);
      setStatus("ok");
    } catch (reason) {
      setStatus("error");
      setError(
        reason instanceof Error
          ? reason.message
          : "Não foi possível carregar as configurações.",
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiFetch("/settings", {
        method: "PATCH",
        body: JSON.stringify({ pictorium: draft }),
      });
      if (!response.ok) {
        throw new Error(await readError(response, "Não foi possível salvar o Pictorium."));
      }
      const payload = (await response.json()) as { pictorium?: PictoriumSettings };
      const next = normalizePictoriumSettings(payload.pictorium);
      setDraft(next);
      setBaseline(next);
      setMessage(
        next.enabled
          ? "Pictorium ativado. Os posters personalizados passam a valer em toda a biblioteca."
          : "Configuração salva.",
      );
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Não foi possível salvar o Pictorium.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function testConnection() {
    setTestState("testing");
    setTestMessage(null);
    try {
      const response = await apiFetch("/settings/pictorium/test", {
        method: "POST",
        body: JSON.stringify({ templateUrl: draft.templateUrl }),
      });
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        ok?: boolean;
      } | null;
      if (!response.ok) {
        throw new Error(payload?.message?.trim() || "Falha no teste de conexão.");
      }
      setTestState("ok");
      setTestMessage(payload?.message ?? "Conexão ok.");
    } catch (reason) {
      setTestState("error");
      setTestMessage(
        reason instanceof Error ? reason.message : "Falha no teste de conexão.",
      );
    }
  }

  async function removeIntegration() {
    const next = normalizePictoriumSettings({
      enabled: false,
      templateUrl: DEFAULT_PICTORIUM_TEMPLATE,
    });
    setDraft(next);
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiFetch("/settings", {
        method: "PATCH",
        body: JSON.stringify({ pictorium: next }),
      });
      if (!response.ok) {
        throw new Error(await readError(response, "Não foi possível remover a integração."));
      }
      setBaseline(next);
      setMessage("Integração removida. Os posters originais do Atomix voltam a ser usados.");
      setTestState("idle");
      setTestMessage(null);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Não foi possível remover a integração.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (status === "loading") {
    return <p className="settings-status">Carregando…</p>;
  }

  if (status === "error") {
    return (
      <div className="settings-card">
        <p className="settings-status" data-state="error">
          {error}
        </p>
        <button type="button" className="button button-info" onClick={() => void load()}>
          Tentar novamente
        </button>
      </div>
    );
  }

  return (
    <div className="pictorium-settings">
      <section className="settings-card">
        <HeadingWithTip
          as="h2"
          tip="Os posters personalizados vêm do Pictorium sob demanda. Os arquivos locais e metadados do Atomix permanecem intactos."
        >
          Posters personalizados
        </HeadingWithTip>
        <p className="settings-muted">
          Use a URL de integração com placeholders. O Atomix substitui{" "}
          <code>{"{type}"}</code>, <code>{"{tmdb_id|imdb_id|id}"}</code> e{" "}
          <code>{"{shape}"}</code> por título e formato (retrato ou paisagem).
        </p>

        <ToggleSwitch
          checked={draft.enabled}
          onChange={(enabled) => setDraft((prev) => ({ ...prev, enabled }))}
          label="Ativar Pictorium"
          description="Quando ativo, cards e páginas usam posters do Pictorium com fallback automático para a arte original."
        />

        <label className="field">
          <span>URL de integração</span>
          <textarea
            className="input pictorium-url"
            rows={3}
            value={draft.templateUrl}
            onChange={(event) =>
              setDraft((prev) => ({ ...prev, templateUrl: event.target.value }))
            }
            spellCheck={false}
            placeholder={DEFAULT_PICTORIUM_TEMPLATE}
          />
        </label>

        <div className="pictorium-actions">
          <button
            type="button"
            className="button button-ghost"
            disabled={saving || testState === "testing" || !draft.templateUrl.trim()}
            onClick={() => void testConnection()}
          >
            {testState === "testing" ? "Testando…" : "Testar conexão"}
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={saving || !dirty}
            onClick={() => void save()}
          >
            {saving ? "Salvando…" : "Salvar"}
          </button>
          <button
            type="button"
            className="button button-ghost"
            disabled={saving}
            onClick={() => void removeIntegration()}
          >
            Remover integração
          </button>
        </div>

        {testMessage ? (
          <p
            className="settings-status"
            data-state={testState === "ok" ? "saved" : testState === "error" ? "error" : undefined}
            role="status"
          >
            {testMessage}
          </p>
        ) : null}
        {message ? (
          <p className="settings-status" data-state="saved" role="status">
            {message}
          </p>
        ) : null}
        {error ? (
          <p className="settings-status" data-state="error" role="status">
            {error}
          </p>
        ) : null}

        <p className="pictorium-connection" data-active={draft.enabled ? "true" : "false"}>
          Estado: {draft.enabled ? "ativo" : "desativado"}
          {baseline.enabled && draft.enabled ? " · posters personalizados na biblioteca" : null}
        </p>
      </section>

      {draft.enabled || baseline.enabled ? (
        <p className="pictorium-attribution">
          Powered by{" "}
          <a
            href="https://github.com/Eful97/Pictorium"
            target="_blank"
            rel="noopener noreferrer"
          >
            Pictorium
          </a>{" "}
          (AGPL-3.0)
        </p>
      ) : null}
    </div>
  );
}
