"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AvatarPickerModal } from "@/components/avatar-picker-modal";
import { LockIcon, PencilIcon, PlusIcon, UserIcon } from "@/components/icons";
import { PinPad } from "@/components/pin-pad";
import { SiteLogo } from "@/components/site-logo";
import { WhoBackdrop } from "@/components/who-backdrop";
import {
  configureProfilePin,
  createProfile,
  deleteProfile,
  fetchMe,
  selectProfile,
  updateProfile,
} from "@/lib/auth-api";
import {
  clearSession,
  readSession,
  saveSession,
  type AuthProfile,
  type AuthSession,
} from "@/lib/auth-session";
import { profileAvatarSrc } from "@/lib/http";

type PinPurpose = "enter" | "avatar";

export default function ProfilesPage() {
  const router = useRouter();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pinProfile, setPinProfile] = useState<AuthProfile | null>(null);
  const [pinPurpose, setPinPurpose] = useState<PinPurpose>("enter");
  const [pinSetup, setPinSetup] = useState<"enable" | "change" | "disable" | null>(null);
  const [currentPin, setCurrentPin] = useState<string | null>(null);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [avatarStamp, setAvatarStamp] = useState(0);
  const [backdropReady, setBackdropReady] = useState(false);

  useEffect(() => {
    const current = readSession();
    if (!current?.token) {
      router.replace("/entrar");
      return;
    }
    void fetchMe()
      .then((next) => {
        saveSession({ ...next, token: current.token });
        setSession({ ...next, token: current.token });
      })
      .catch(() => {
        clearSession();
        router.replace("/entrar");
      });
  }, [router]);

  const editing = session?.profiles.find((item) => item.id === editingId) ?? null;

  function selectForManage(profile: AuthProfile) {
    setEditingId(profile.id);
    setEditName(profile.name);
    setAdding(false);
    setConfirmDelete(false);
    setPinSetup(null);
    setCurrentPin(null);
    setError(null);
    setMessage(null);
  }

  async function enter(profile: AuthProfile, pin?: string) {
    if (!session) {
      return;
    }
    if (profile.pinEnabled && !pin) {
      setPinPurpose("enter");
      setPinProfile(profile);
      setError(null);
      return;
    }
    setBusy(true);
    try {
      const next = await selectProfile(profile.id, pin);
      saveSession(next);
      setPinProfile(null);
      router.replace("/");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível selecionar o perfil.");
    } finally {
      setBusy(false);
    }
  }

  async function activateForAvatar(profile: AuthProfile, pin?: string) {
    if (!session) {
      return;
    }
    if (session.activeProfileId === profile.id) {
      setPinProfile(null);
      setAvatarOpen(true);
      return;
    }
    if (profile.pinEnabled && !pin) {
      setPinPurpose("avatar");
      setPinProfile(profile);
      setError(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await selectProfile(profile.id, pin);
      saveSession(next);
      setSession(next);
      setPinProfile(null);
      setAvatarOpen(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível liberar o perfil para editar o avatar.");
    } finally {
      setBusy(false);
    }
  }

  async function savePin(pin: string) {
    if (!session || !editingId || !pinSetup) {
      return;
    }
    const profile = session.profiles.find((item) => item.id === editingId);
    if (profile?.pinEnabled && pinSetup === "change" && !currentPin) {
      setCurrentPin(pin);
      setError(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await configureProfilePin(editingId, {
        enabled: pinSetup !== "disable",
        pin: pinSetup === "disable" ? undefined : pin,
        currentPin: pinSetup === "disable" ? pin : currentPin ?? undefined,
      });
      const next = {
        ...session,
        profiles: session.profiles.map((item) =>
          item.id === updated.id ? { ...item, ...updated } : item,
        ),
        activeProfileId:
          session.activeProfileId === editingId ? null : session.activeProfileId,
      };
      saveSession(next);
      setSession(next);
      setPinSetup(null);
      setCurrentPin(null);
      setMessage(
        pinSetup === "disable"
          ? "PIN desativado."
          : pinSetup === "change"
            ? "PIN alterado."
            : "PIN ativado.",
      );
    } catch (reason) {
      setCurrentPin(null);
      setError(reason instanceof Error ? reason.message : "Não foi possível atualizar o PIN.");
    } finally {
      setBusy(false);
    }
  }

  async function addProfile(event: FormEvent) {
    event.preventDefault();
    if (!session || !name.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await createProfile({ name: name.trim() });
      const next = { ...session, profiles: [...session.profiles, created] };
      saveSession(next);
      setSession(next);
      setName("");
      setAdding(false);
      selectForManage(created);
      setMessage("Perfil criado.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível adicionar o perfil.");
    } finally {
      setBusy(false);
    }
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (!session || !editingId || !editName.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await updateProfile(editingId, { name: editName.trim() });
      const next = {
        ...session,
        profiles: session.profiles.map((profile) =>
          profile.id === updated.id ? { ...profile, ...updated } : profile,
        ),
      };
      saveSession(next);
      setSession(next);
      setMessage("Nome atualizado.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível atualizar o perfil.");
    } finally {
      setBusy(false);
    }
  }

  async function removeEditingProfile() {
    if (!session || !editing || editing.isPrimary) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await deleteProfile(editing.id);
      const fresh = await fetchMe();
      const next = { ...fresh, token: session.token };
      saveSession(next);
      setSession(next);
      setEditingId(null);
      setConfirmDelete(false);
      setMessage(`Perfil “${editing.name}” excluído.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível excluir o perfil.");
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  }

  async function refreshAfterAvatar(url: string | null) {
    if (!session || !editingId) {
      return;
    }
    try {
      const fresh = await fetchMe();
      const next = {
        ...fresh,
        token: session.token,
        profiles: fresh.profiles.map((profile) =>
          profile.id === editingId
            ? {
                ...profile,
                avatarUrl: url ?? profile.avatarUrl,
              }
            : profile,
        ),
      };
      saveSession(next);
      setSession(next);
      setAvatarStamp(Date.now());
      setMessage("Avatar atualizado.");
      window.dispatchEvent(new Event("atomix-profile-changed"));
    } catch {
      setAvatarStamp(Date.now());
      setMessage("Avatar atualizado.");
    }
  }

  if (!session) {
    return <p className="auth-loading">Carregando perfis…</p>;
  }

  const canAdd = session.profiles.length < session.maxProfiles;

  if (pinProfile) {
    return (
      <PinPad
        mode="screen"
        profileName={pinProfile.name}
        lockStatus="O bloqueio de perfil está ativo."
        title={
          pinPurpose === "avatar"
            ? "Digite o PIN para editar este perfil."
            : "Digite o PIN para acessar este perfil."
        }
        hint="Use o teclado numérico. O acesso continua ao completar os 4 dígitos."
        avatar={
          <span className="who-avatar pin-unlock-face" aria-hidden="true">
            <WhoAvatar profile={pinProfile} stamp={avatarStamp} />
          </span>
        }
        error={error}
        busy={busy}
        onSubmit={(pin) =>
          void (pinPurpose === "avatar"
            ? activateForAvatar(pinProfile, pin)
            : enter(pinProfile, pin))
        }
        onCancel={() => {
          setPinProfile(null);
          setError(null);
        }}
      />
    );
  }

  return (
    <section
      className={
        [
          "who-page",
          backdropReady ? "is-backdrop-ready" : null,
          managing ? "is-managing" : null,
        ]
          .filter(Boolean)
          .join(" ")
      }
    >
      <WhoBackdrop ready={backdropReady} onReadyChange={setBackdropReady} />
      <div className="who-logo">
        <SiteLogo />
      </div>
      <div className="who-main">
        <header className="who-heading">
          <h1>{managing ? "Gerenciar perfis" : "Quem está assistindo?"}</h1>
          {managing ? (
            <p className="who-lead">
              Selecione um perfil para editar o nome, o avatar, o PIN ou excluí-lo. As alterações
              acontecem nesta tela.
            </p>
          ) : null}
        </header>

        <ul className="who-list">
          {session.profiles.map((profile) => {
            const selected = managing
              ? editingId === profile.id
              : session.activeProfileId === profile.id;
            return (
              <li key={profile.id}>
                <button
                  type="button"
                  className={selected ? "who-profile is-selected" : "who-profile"}
                  disabled={busy}
                  onClick={() => {
                    if (managing) {
                      selectForManage(profile);
                      return;
                    }
                    void enter(profile);
                  }}
                >
                  <span className="who-avatar">
                    <WhoAvatar profile={profile} stamp={avatarStamp} />
                    {managing ? (
                      <span className="who-edit-mark" aria-hidden="true">
                        <PencilIcon />
                      </span>
                    ) : null}
                  </span>
                  <span className="who-name">
                    {profile.name}
                    {profile.pinEnabled ? (
                      <span className="who-pin-lock" title="Protegido por PIN" aria-label="Protegido por PIN">
                        <LockIcon />
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
          {canAdd ? (
            <li>
              <button
                type="button"
                className="who-profile who-add"
                disabled={busy}
                onClick={() => {
                  setAdding(true);
                  setEditingId(null);
                  setConfirmDelete(false);
                  setError(null);
                  setMessage(null);
                }}
              >
                <span className="who-avatar who-avatar-add">
                  <PlusIcon className="who-plus" />
                </span>
                <span className="who-name">Adicionar perfil</span>
              </button>
            </li>
          ) : null}
        </ul>

        {adding ? (
          <form className="who-form" onSubmit={addProfile}>
            <label className="form-field">
              Nome do perfil
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={40}
                autoFocus
                placeholder="Nome"
              />
            </label>
            <div className="who-form-actions">
              <button type="submit" className="button button-primary" disabled={busy || !name.trim()}>
                Criar
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setAdding(false);
                  setName("");
                }}
              >
                Cancelar
              </button>
            </div>
          </form>
        ) : null}

        {pinSetup ? (
          <PinPad
            title={
              currentPin
                ? "Definir novo PIN"
                : pinSetup === "disable"
                  ? "Desativar PIN"
                  : pinSetup === "change"
                    ? "Alterar PIN"
                    : "Ativar PIN"
            }
            hint={
              currentPin
                ? "Escolha os 4 números do novo PIN."
                : pinSetup === "disable"
                  ? `Confirme o PIN atual de ${editing?.name ?? "perfil"} para desativar.`
                  : pinSetup === "change"
                    ? `Primeiro digite o PIN atual de ${editing?.name ?? "perfil"}.`
                    : `Crie um PIN de 4 números para ${editing?.name ?? "este perfil"}.`
            }
            submitLabel={
              currentPin
                ? "Salvar PIN"
                : pinSetup === "disable"
                  ? "Desativar"
                  : pinSetup === "change"
                    ? "Continuar"
                    : "Ativar"
            }
            error={error}
            busy={busy}
            onSubmit={(pin) => void savePin(pin)}
            onCancel={() => {
              setPinSetup(null);
              setCurrentPin(null);
              setError(null);
            }}
          />
        ) : null}

        {managing && editing && !pinSetup && !pinProfile ? (
          <section className="who-manage-panel" aria-labelledby="who-manage-title">
            <header className="who-manage-head">
              <span className="who-avatar who-manage-preview" aria-hidden="true">
                <WhoAvatar profile={editing} stamp={avatarStamp} />
              </span>
              <div>
                <p className="who-manage-kicker">Perfil selecionado</p>
                <h2 id="who-manage-title">{editing.name}</h2>
                {editing.isPrimary ? <small>Perfil principal</small> : null}
              </div>
            </header>

            <form className="who-manage-block" onSubmit={saveName}>
              <h3>Nome</h3>
              <label className="form-field">
                <span className="sr-only">Nome do perfil</span>
                <input
                  value={editName}
                  onChange={(event) => setEditName(event.target.value)}
                  maxLength={40}
                  disabled={busy}
                />
              </label>
              <div className="who-form-actions">
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={busy || !editName.trim() || editName.trim() === editing.name}
                >
                  Salvar nome
                </button>
              </div>
            </form>

            <div className="who-manage-block">
              <h3>Avatar</h3>
              <p>Abre o catálogo local de avatares sem sair desta tela.</p>
              <div className="who-form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => void activateForAvatar(editing)}
                >
                  Editar avatar
                </button>
              </div>
            </div>

            <div className="who-manage-block">
              <h3>PIN de acesso</h3>
              <p>
                {editing.pinEnabled
                  ? "Este perfil pede um PIN de 4 números ao entrar."
                  : "Sem PIN. Qualquer pessoa nesta conta pode entrar neste perfil."}
              </p>
              <div className="who-form-actions">
                <button
                  type="button"
                  className="button button-primary"
                  disabled={busy}
                  onClick={() => {
                    setPinSetup(editing.pinEnabled ? "change" : "enable");
                    setCurrentPin(null);
                    setError(null);
                    setMessage(null);
                  }}
                >
                  {editing.pinEnabled ? "Alterar PIN" : "Criar PIN"}
                </button>
                {editing.pinEnabled ? (
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={busy}
                    onClick={() => {
                      setPinSetup("disable");
                      setCurrentPin(null);
                      setError(null);
                      setMessage(null);
                    }}
                  >
                    Remover PIN
                  </button>
                ) : null}
              </div>
            </div>

            <div className="who-manage-block who-manage-danger">
              <h3>Excluir perfil</h3>
              {editing.isPrimary ? (
                <p>O perfil principal não pode ser removido.</p>
              ) : confirmDelete ? (
                <>
                  <p>
                    Excluir permanentemente o perfil <strong>{editing.name}</strong>? Essa ação não
                    pode ser desfeita.
                  </p>
                  <div className="who-form-actions">
                    <button
                      type="button"
                      className="button who-delete-confirm"
                      disabled={busy}
                      onClick={() => void removeEditingProfile()}
                    >
                      Confirmar exclusão
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={busy}
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancelar
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>Remove o perfil desta conta. Avatares do catálogo compartilhado permanecem.</p>
                  <div className="who-form-actions">
                    <button
                      type="button"
                      className="button who-delete"
                      disabled={busy}
                      onClick={() => {
                        setConfirmDelete(true);
                        setMessage(null);
                        setError(null);
                      }}
                    >
                      Excluir perfil
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="who-form-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setEditingId(null);
                  setConfirmDelete(false);
                  setError(null);
                }}
              >
                Fechar painel
              </button>
            </div>
          </section>
        ) : null}

        {message ? (
          <p className="settings-status" data-state="saved">
            {message}
          </p>
        ) : null}
        {error && !pinProfile && !pinSetup ? (
          <p className="settings-status" data-state="error">
            {error}
          </p>
        ) : null}

        <button
          type="button"
          className="who-manage"
          onClick={() => {
            setManaging((value) => !value);
            setAdding(false);
            setEditingId(null);
            setConfirmDelete(false);
            setPinSetup(null);
            setAvatarOpen(false);
            setMessage(null);
            setError(null);
          }}
        >
          {managing ? "Concluído" : "Gerenciar perfis"}
        </button>
      </div>

      {avatarOpen ? (
        <AvatarPickerModal
          onClose={() => setAvatarOpen(false)}
          onSelected={(url) => {
            void refreshAfterAvatar(url);
          }}
        />
      ) : null}
    </section>
  );
}

function WhoAvatar({ profile, stamp = 0 }: { profile: AuthProfile; stamp?: number }) {
  const [failed, setFailed] = useState(false);
  const base = failed ? null : profileAvatarSrc(profile.id, profile.avatarUrl);
  const src =
    base && stamp > 0
      ? `${base}${base.includes("?") ? "&" : "?"}v=${stamp}`
      : base;
  if (!src) {
    return <UserIcon className="who-avatar-fallback" />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img key={src} src={src} alt="" onError={() => setFailed(true)} />
  );
}
