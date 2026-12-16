"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { AvatarPickerModal } from "@/components/avatar-picker-modal";
import { PencilIcon } from "@/components/icons";
import { fetchMe, updateProfile } from "@/lib/auth-api";
import { readSession, saveSession } from "@/lib/auth-session";
import { apiFetch, mediaSrc } from "@/lib/http";
import { fetchProfile } from "@/lib/profile";

export default function ContaPage() {
  const [active, setActive] = useState<{ id: string; name: string } | null>(null);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const session = readSession();
    const profile = session?.profiles.find((item) => item.id === session.activeProfileId) ?? null;
    if (profile) {
      setActive({ id: profile.id, name: profile.name });
      setName(profile.name);
    }
    void fetchProfile().then((next) => setAvatar(mediaSrc(next.avatarUrl)));
  }, []);

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (!active) {
      return;
    }
    const next = name.trim();
    if (!next || next.length > 40) {
      setError("O nome precisa ter entre 1 e 40 caracteres.");
      return;
    }
    setError(null);
    try {
      await updateProfile(active.id, { name: next });
      const fresh = await fetchMe();
      const current = readSession();
      if (current) {
        saveSession({ ...current, ...fresh, token: current.token });
      }
      setEditingName(false);
      setMessage("Nome atualizado.");
      window.dispatchEvent(new Event("atomix-profile-changed"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar o nome.");
    }
  }

  return (
    <div className="page account-page">
      <header className="account-heading">
        <h1>Conta</h1>
        <p>Perfil, avatar e senha da sessão atual.</p>
      </header>
      {message ? <p className="settings-status" data-state="saved">{message}</p> : null}
      {error ? <p className="settings-status" data-state="error">{error}</p> : null}

      <section className="account-card account-profile">
        <button
          type="button"
          className="account-avatar"
          aria-label="Editar avatar"
          onClick={() => setAvatarOpen(true)}
        >
          {avatar ? <img key={avatar} src={avatar} alt="" /> : <span>{(active?.name ?? "A").slice(0, 1)}</span>}
          <span className="account-avatar-edit">
            <PencilIcon />
          </span>
        </button>
        <div>
          <p className="account-kicker">Perfil ativo</p>
          <h2>{active?.name ?? "Perfil"}</h2>
          {editingName ? (
            <form className="account-name-form" onSubmit={(event) => void saveName(event)}>
              <label>
                Nome de exibição
                <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
              </label>
              <button type="submit" className="button button-primary">Salvar nome</button>
              <button type="button" onClick={() => setEditingName(false)}>Cancelar</button>
            </form>
          ) : (
            <button type="button" className="button button-secondary" onClick={() => setEditingName(true)}>
              Editar nome
            </button>
          )}
        </div>
      </section>

      <section className="account-card">
        <button type="button" className="account-section-toggle" onClick={() => setPasswordOpen((value) => !value)}>
          <h2>Segurança da conta</h2>
        </button>
        {passwordOpen ? <PasswordForm onDone={(text) => { setMessage(text); setError(null); }} onError={setError} /> : null}
      </section>

      {avatarOpen ? (
        <AvatarPickerModal
          onClose={() => setAvatarOpen(false)}
          onSelected={(url) => {
            setAvatar(url);
            setMessage("Avatar atualizado.");
            window.dispatchEvent(new Event("atomix-profile-changed"));
          }}
        />
      ) : null}
    </div>
  );
}

function PasswordForm({
  onDone,
  onError,
}: {
  onDone: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) {
      onError("Preencha a senha atual, a nova senha e a confirmação.");
      return;
    }
    if (newPassword.length < 8) {
      onError("A nova senha precisa ter pelo menos 8 caracteres.");
      return;
    }
    if (newPassword !== confirmPassword) {
      onError("A confirmação não é igual à nova senha.");
      return;
    }
    setBusy(true);
    try {
      const response = await apiFetch("/auth/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        throw new Error(payload?.message ?? "Não foi possível alterar a senha.");
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onDone("Senha alterada. Esta sessão continua ativa.");
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "Não foi possível alterar a senha.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="account-form" onSubmit={(event) => void submit(event)}>
      <PasswordField label="Senha atual" value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" />
      <PasswordField label="Nova senha" value={newPassword} onChange={setNewPassword} autoComplete="new-password" />
      <PasswordField label="Confirmar nova senha" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" />
      <button type="submit" className="button button-primary" disabled={busy}>
        {busy ? "Salvando…" : "Alterar senha"}
      </button>
    </form>
  );
}

function PasswordField({
  label,
  value,
  autoComplete,
  onChange,
}: {
  label: string;
  value: string;
  autoComplete: string;
  onChange: (value: string) => void;
}) {
  const [show, setShow] = useState(false);
  const fieldId = useId();
  return (
    <div className="account-password-field">
      <span id={fieldId}>{label}</span>
      <span className="account-password">
        <input
          aria-labelledby={fieldId}
          type={show ? "text" : "password"}
          value={value}
          autoComplete={autoComplete}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          aria-label={show ? `Ocultar ${label}` : `Mostrar ${label}`}
          onClick={() => setShow((current) => !current)}
        >
          {show ? "Ocultar" : "Mostrar"}
        </button>
      </span>
    </div>
  );
}
