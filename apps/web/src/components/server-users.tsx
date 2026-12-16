"use client";

import { FormEvent, ReactNode, useEffect, useId, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { accountById } from "@/lib/account-selection";
import { apiFetch, mediaSrc } from "@/lib/http";
import "./server-users.css";

type ServerRole = "admin" | "user";
type AccountStatus = "active" | "pending" | "rejected" | "expired";

type ServerProfile = {
  id: string;
  name: string;
  avatarUrl: string | null;
  isPrimary: boolean;
  pinEnabled: boolean;
};

type ServerUser = {
  id: string;
  name: string;
  email: string;
  role: ServerRole;
  status: AccountStatus;
  avatarUrl: string | null;
  profileCount: number;
  maxProfiles: number;
  profiles: ServerProfile[];
  createdAt: string;
};

const ROLE_ACCESS: Record<ServerRole, string[]> = {
  admin: [
    "Configurações do servidor, biblioteca, prateleiras e navegação.",
    "Gerenciar contas, cargos e solicitações de acesso.",
    "Assistir e usar os perfis desta conta.",
  ],
  user: [
    "Assistir, continuar de onde parou e marcar favoritos.",
    "Gerenciar os perfis da própria conta.",
    "Sem acesso às configurações administrativas do servidor.",
  ],
};

export function ServerUsers() {
  const searchId = useId();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const listScroll = useRef(0);
  const [items, setItems] = useState<ServerUser[] | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [tone, setTone] = useState<"saved" | "error">("saved");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<
    | { kind: "account"; user: ServerUser }
    | { kind: "profile"; user: ServerUser; profile: ServerProfile }
    | null
  >(null);
  const accountId = searchParams.get("conta");

  function load() {
    void Promise.all([
      apiFetch("/auth/users").then(async (response) => ({
        ok: response.ok,
        body: (await response.json().catch(() => null)) as { items?: ServerUser[]; message?: string } | null,
      })),
      apiFetch("/auth/me").then(async (response) => ({
        ok: response.ok,
        body: (await response.json().catch(() => null)) as { account?: { id?: string } } | null,
      })),
    ])
      .then(([users, me]) => {
        if (!users.ok || !Array.isArray(users.body?.items)) {
          setLoadError(users.body?.message ?? "Não foi possível carregar os usuários.");
          setItems([]);
          return;
        }
        setItems(users.body.items);
        setSelfId(me.ok ? me.body?.account?.id ?? null : null);
      })
      .catch(() => {
        setLoadError("Não foi possível carregar os usuários.");
        setItems([]);
      });
  }

  useEffect(() => {
    load();
  }, []);

  const visible = (items ?? []).filter((user) => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return true;
    }
    return user.name.toLowerCase().includes(needle) || user.email.toLowerCase().includes(needle);
  });
  const selected = accountById(items ?? [], accountId);

  function replaceUser(next: ServerUser) {
    setItems((current) => current?.map((item) => (item.id === next.id ? next : item)) ?? []);
  }

  function openAccount(id: string) {
    listScroll.current = window.scrollY;
    const params = new URLSearchParams(searchParams.toString());
    params.set("secao", "usuarios");
    params.set("conta", id);
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function closeAccount() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("conta");
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
    window.requestAnimationFrame(() => window.scrollTo(0, listScroll.current));
  }

  async function readUser(response: Response, fallback: string) {
    const body = (await response.json().catch(() => null)) as (ServerUser & { message?: string }) | null;
    if (!response.ok || !body?.id) {
      throw new Error(body?.message ?? fallback);
    }
    return body;
  }

  async function changeRole(user: ServerUser, role: ServerRole) {
    if (role === user.role || busyId) {
      return;
    }
    setBusyId(user.id);
    setMessage(null);
    try {
      const response = await apiFetch(`/auth/users/${user.id}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      });
      const body = await readUser(response, "Não foi possível alterar o cargo.");
      replaceUser(body);
      setTone("saved");
      setMessage(role === "admin" ? "Cargo de administrador salvo." : "Cargo de usuário salvo.");
    } catch (error) {
      setTone("error");
      setMessage(error instanceof Error ? error.message : "Não foi possível alterar o cargo.");
    } finally {
      setBusyId(null);
    }
  }

  async function saveName(user: ServerUser, name: string) {
    if (!name || busyId) {
      return;
    }
    setBusyId(user.id);
    setMessage(null);
    try {
      const response = await apiFetch(`/auth/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name }),
      });
      const body = await readUser(response, "Não foi possível salvar o nome.");
      replaceUser(body);
      setTone("saved");
      setMessage("Nome da conta salvo.");
    } catch (error) {
      setTone("error");
      setMessage(error instanceof Error ? error.message : "Não foi possível salvar o nome.");
    } finally {
      setBusyId(null);
    }
  }

  async function addProfile(user: ServerUser, name: string) {
    if (!name || busyId) {
      return;
    }
    setBusyId(user.id);
    setMessage(null);
    try {
      const response = await apiFetch(`/auth/users/${user.id}/profiles`, {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        throw new Error(body?.message ?? "Não foi possível adicionar o perfil.");
      }
      setTone("saved");
      setMessage("Perfil adicionado.");
      load();
    } catch (error) {
      setTone("error");
      setMessage(error instanceof Error ? error.message : "Não foi possível adicionar o perfil.");
      throw error;
    } finally {
      setBusyId(null);
    }
  }

  async function saveProfile(user: ServerUser, profile: ServerProfile, name: string) {
    if (!name || busyId) {
      return;
    }
    setBusyId(profile.id);
    setMessage(null);
    try {
      const response = await apiFetch(`/auth/users/${user.id}/profiles/${profile.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name }),
      });
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        throw new Error(body?.message ?? "Não foi possível salvar o perfil.");
      }
      setTone("saved");
      setMessage("Nome do perfil salvo.");
      load();
    } catch (error) {
      setTone("error");
      setMessage(error instanceof Error ? error.message : "Não foi possível salvar o perfil.");
      throw error;
    } finally {
      setBusyId(null);
    }
  }

  async function confirmAction() {
    if (!confirm || busyId) {
      return;
    }
    const current = confirm;
    setBusyId(current.kind === "account" ? current.user.id : current.profile.id);
    setMessage(null);
    try {
      const response =
        current.kind === "account"
          ? await apiFetch(`/auth/users/${current.user.id}`, { method: "DELETE" })
          : await apiFetch(`/auth/users/${current.user.id}/profiles/${current.profile.id}`, {
              method: "DELETE",
            });
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        throw new Error(body?.message ?? "Não foi possível concluir a exclusão.");
      }
      setConfirm(null);
      setTone("saved");
      if (current.kind === "account") {
        setItems((list) => list?.filter((item) => item.id !== current.user.id) ?? []);
        setMessage("Conta excluída.");
        closeAccount();
      } else {
        setMessage("Perfil removido.");
        load();
      }
    } catch (error) {
      setTone("error");
      setMessage(error instanceof Error ? error.message : "Não foi possível concluir a exclusão.");
      setConfirm(null);
    } finally {
      setBusyId(null);
    }
  }

  async function decide(user: ServerUser, decision: "approve" | "reject") {
    setBusyId(user.id);
    setMessage(null);
    try {
      const response = await apiFetch(`/auth/requests/${user.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        throw new Error(body?.message ?? "Não foi possível atualizar o status.");
      }
      setTone("saved");
      setMessage(decision === "approve" ? "Conta aprovada." : "Solicitação recusada.");
      load();
    } catch (error) {
      setTone("error");
      setMessage(error instanceof Error ? error.message : "Não foi possível atualizar o status.");
    } finally {
      setBusyId(null);
    }
  }

  const notice = message ? (
    <p className="settings-status" data-state={tone} role="status">
      {message}
    </p>
  ) : null;

  return (
    <div className="account-board">
      {accountId ? (
        <AccountConfig
          user={selected}
          loading={items === null && !loadError}
          missing={items !== null && !selected}
          loadError={loadError}
          mine={selected?.id === selfId}
          busy={busyId !== null}
          notice={notice}
          onBack={closeAccount}
          onRetry={() => {
            setLoadError(null);
            setItems(null);
            load();
          }}
          onSaveName={(name) => (selected ? saveName(selected, name) : Promise.resolve())}
          onRole={(role) => (selected ? changeRole(selected, role) : undefined)}
          onAddProfile={(name) => (selected ? addProfile(selected, name) : Promise.resolve())}
          onSaveProfile={(profile, name) =>
            selected ? saveProfile(selected, profile, name) : Promise.resolve()
          }
          onRemoveProfile={(profile) => (selected ? setConfirm({ kind: "profile", user: selected, profile }) : undefined)}
          onDecide={(decision) => (selected ? decide(selected, decision) : undefined)}
          onDelete={() => (selected ? setConfirm({ kind: "account", user: selected }) : undefined)}
        />
      ) : (
        <AccountList
          searchId={searchId}
          query={query}
          onQuery={setQuery}
          notice={notice}
          loadError={loadError}
          items={items}
          visible={visible}
          selfId={selfId}
          onRetry={() => {
            setLoadError(null);
            setItems(null);
            load();
          }}
          onOpen={openAccount}
        />
      )}
      <ConfirmDialog
        confirm={confirm}
        busy={busyId !== null}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void confirmAction()}
      />
    </div>
  );
}

function AccountList({
  searchId,
  query,
  onQuery,
  notice,
  loadError,
  items,
  visible,
  selfId,
  onRetry,
  onOpen,
}: {
  searchId: string;
  query: string;
  onQuery: (value: string) => void;
  notice: ReactNode;
  loadError: string | null;
  items: ServerUser[] | null;
  visible: ServerUser[];
  selfId: string | null;
  onRetry: () => void;
  onOpen: (id: string) => void;
}) {
  return (
    <>
      <p className="settings-status">
        Cada cartão é uma conta de acesso do servidor. Os perfis dentro dela compartilham esse acesso e não são contas separadas.
      </p>
      <label className="form-field account-search" htmlFor={searchId}>
        Pesquisar
        <input
          id={searchId}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Nome ou e-mail"
        />
      </label>
      {notice}
      {loadError ? (
        <p className="settings-status" data-state="error" role="alert">
          {loadError}{" "}
          <button type="button" className="button button-secondary" onClick={onRetry}>
            Tentar novamente
          </button>
        </p>
      ) : null}
      {items === null ? <p className="requests-empty">Carregando usuários…</p> : null}
      {items && items.length === 0 && !loadError ? (
        <p className="requests-empty">Nenhuma conta encontrada.</p>
      ) : null}
      {items && items.length > 0 && visible.length === 0 ? (
        <p className="requests-empty">Nenhuma conta corresponde à pesquisa.</p>
      ) : null}
      <ul className="account-grid">
        {visible.map((user) => (
          <AccountCard key={user.id} user={user} mine={user.id === selfId} onOpen={() => onOpen(user.id)} />
        ))}
      </ul>
    </>
  );
}

function AccountCard({ user, mine, onOpen }: { user: ServerUser; mine: boolean; onOpen: () => void }) {
  const primary = user.profiles.find((profile) => profile.isPrimary) ?? user.profiles[0] ?? null;
  const others = user.profiles.filter((profile) => profile.id !== primary?.id);
  const label = user.name || "Sem nome";

  return (
    <li className="account-card">
      <button type="button" className="account-summary" onClick={onOpen}>
        <AccountAvatar name={primary?.name || label} url={primary?.avatarUrl ?? user.avatarUrl} />
        <span className="account-copy">
          <strong>
            {label}
            {mine ? " · você" : ""}
          </strong>
          <p>{user.email}</p>
          <span className="account-meta">
            <span className={`account-pill${user.role === "admin" ? " is-admin" : ""}`}>
              {user.role === "admin" ? "Admin" : "Usuário"}
            </span>
            <span className={`account-pill requests-state is-${user.status}`}>{statusLabel(user.status)}</span>
            <span className="account-pill">
              {others.length === 1 ? "1 perfil" : `${others.length} perfis`}
            </span>
          </span>
          {others.length > 0 ? (
            <span className="account-faces">
              <span className="account-stack" aria-hidden="true">
                {others.slice(0, 4).map((profile) => (
                  <AccountAvatar key={profile.id} name={profile.name} url={profile.avatarUrl} mini />
                ))}
              </span>
              Perfis vinculados a esta conta
            </span>
          ) : (
            <span className="account-faces">Nenhum perfil vinculado</span>
          )}
        </span>
      </button>
    </li>
  );
}

function AccountConfig({
  user,
  loading,
  missing,
  loadError,
  mine,
  busy,
  notice,
  onBack,
  onRetry,
  onSaveName,
  onRole,
  onAddProfile,
  onSaveProfile,
  onRemoveProfile,
  onDecide,
  onDelete,
}: {
  user: ServerUser | null;
  loading: boolean;
  missing: boolean;
  loadError: string | null;
  mine: boolean;
  busy: boolean;
  notice: ReactNode;
  onBack: () => void;
  onRetry: () => void;
  onSaveName: (name: string) => Promise<void>;
  onRole: (role: ServerRole) => void;
  onAddProfile: (name: string) => Promise<void>;
  onSaveProfile: (profile: ServerProfile, name: string) => Promise<void>;
  onRemoveProfile: (profile: ServerProfile) => void;
  onDecide: (decision: "approve" | "reject") => void;
  onDelete: () => void;
}) {
  const nameId = useId();
  const roleId = useId();
  const [draftName, setDraftName] = useState(user?.name ?? "");
  const [adding, setAdding] = useState(false);
  const [newProfileName, setNewProfileName] = useState("");
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [profileName, setProfileName] = useState("");

  useEffect(() => {
    setDraftName(user?.name ?? "");
    setAdding(false);
    setNewProfileName("");
    setEditingProfileId(null);
    setProfileName("");
  }, [user?.id]);

  useEffect(() => {
    setDraftName(user?.name ?? "");
  }, [user?.name]);

  const primary = user?.profiles.find((profile) => profile.isPrimary) ?? user?.profiles[0] ?? null;
  const profiles = user
    ? [...user.profiles].sort((left, right) => Number(right.isPrimary) - Number(left.isPrimary))
    : [];
  const limit = user?.maxProfiles || 5;
  const full = (user?.profileCount ?? 0) >= limit;
  const label = user?.name || "Sem nome";

  function submitName(event: FormEvent) {
    event.preventDefault();
    void onSaveName(draftName.trim());
  }

  function submitNewProfile(event: FormEvent) {
    event.preventDefault();
    void onAddProfile(newProfileName.trim()).then(() => {
      setNewProfileName("");
      setAdding(false);
    }).catch(() => undefined);
  }

  return (
    <div className="user-config">
      <button type="button" className="button button-secondary user-config-back" onClick={onBack}>
        Voltar para usuários
      </button>
      {loadError ? (
        <p className="settings-status" data-state="error" role="alert">
          {loadError}{" "}
          <button type="button" className="button button-secondary" onClick={onRetry}>
            Tentar novamente
          </button>
        </p>
      ) : null}
      {loading ? <p className="requests-empty">Carregando a conta…</p> : null}
      {missing ? (
        <p className="requests-empty" role="alert">
          Esta conta não está na lista do servidor.
        </p>
      ) : null}
      {user ? (
        <>
          <header className="user-config-head">
            <AccountAvatar name={primary?.name || label} url={primary?.avatarUrl ?? user.avatarUrl} />
            <div className="account-copy">
              <h2>{label}</h2>
              <p>{user.email}</p>
              <span className="account-meta">
                <span className={`account-pill${user.role === "admin" ? " is-admin" : ""}`}>
                  {user.role === "admin" ? "Admin" : "Usuário"}
                </span>
                <span className={`account-pill requests-state is-${user.status}`}>{statusLabel(user.status)}</span>
                {mine ? <span className="account-pill">Sua conta</span> : null}
              </span>
            </div>
          </header>
          {notice}

          <section className="user-config-section" aria-labelledby="user-account-title">
            <h3 id="user-account-title">Conta principal</h3>
            <form className="user-config-field" onSubmit={submitName}>
              <label className="form-field" htmlFor={nameId}>
                Nome de exibição
                <input
                  id={nameId}
                  value={draftName}
                  onChange={(event) => setDraftName(event.target.value)}
                  maxLength={80}
                />
              </label>
              <button type="submit" className="button button-secondary" disabled={busy || !draftName.trim()}>
                Salvar nome
              </button>
            </form>
            <p className="user-config-readonly">
              <span>E-mail da conta</span>
              <strong>{user.email}</strong>
            </p>
            {primary?.pinEnabled ? <p className="account-note">O perfil principal usa PIN.</p> : null}
          </section>

          <section className="user-config-section" aria-labelledby="user-role-title">
            <h3 id="user-role-title">Cargo e permissões</h3>
            <div className="user-config-field">
              <label className="form-field" htmlFor={roleId}>
                Cargo atual
                <select
                  id={roleId}
                  value={user.role}
                  disabled={busy || mine || user.status !== "active"}
                  onChange={(event) => onRole(event.target.value as ServerRole)}
                >
                  <option value="admin">Administrador</option>
                  <option value="user">Usuário</option>
                </select>
              </label>
            </div>
            {mine ? <p className="account-note">Você não pode alterar o próprio cargo.</p> : null}
            {user.status !== "active" ? (
              <p className="account-note">Só uma conta ativa pode receber o cargo de administrador.</p>
            ) : null}
            <details className="user-config-note">
              <summary>O que este cargo permite</summary>
              <ul className="account-permissions">
                {ROLE_ACCESS[user.role].map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p className="account-note">
                O cargo define as permissões. O servidor ainda não guarda exceções individuais por conta.
              </p>
            </details>
          </section>

          {user.status === "pending" ? (
            <section className="user-config-section" aria-labelledby="user-status-title">
              <h3 id="user-status-title">Solicitação</h3>
              <div className="user-config-actions">
                <button type="button" className="button button-secondary" disabled={busy} onClick={() => onDecide("approve")}>
                  Aprovar conta
                </button>
                <button type="button" className="button button-secondary" disabled={busy} onClick={() => onDecide("reject")}>
                  Recusar solicitação
                </button>
              </div>
            </section>
          ) : null}

          <section className="user-config-section" aria-labelledby="user-profiles-title">
            <div className="user-config-section-head">
              <div>
                <h3 id="user-profiles-title">Perfis da conta</h3>
                <p className="account-note">
                  {user.profileCount} de {limit}. O limite inclui o perfil principal. Os demais perfis usam o acesso desta conta e não têm e-mail próprio.
                </p>
              </div>
              {full ? (
                <p className="account-note">Esta conta já possui o número máximo de perfis permitido.</p>
              ) : (
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={busy || adding}
                  onClick={() => {
                    setAdding(true);
                    setEditingProfileId(null);
                    setProfileName("");
                  }}
                >
                  Adicionar perfil
                </button>
              )}
            </div>
            {adding && !full ? (
              <form className="user-config-field" onSubmit={submitNewProfile}>
                <label className="form-field">
                  Nome do perfil
                  <input
                    value={newProfileName}
                    onChange={(event) => setNewProfileName(event.target.value)}
                    maxLength={40}
                    autoFocus
                  />
                </label>
                <div className="user-config-actions">
                  <button type="submit" className="button button-secondary" disabled={busy || !newProfileName.trim()}>
                    Criar perfil
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => {
                      setAdding(false);
                      setNewProfileName("");
                    }}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            ) : null}
            {profiles.length === 0 ? <p className="account-note">Esta conta ainda não tem perfis.</p> : null}
            <ul className="user-config-profiles">
              {profiles.map((profile) => (
                <ProfileCard
                  key={profile.id}
                  profile={profile}
                  editing={editingProfileId === profile.id}
                  profileName={profileName}
                  busy={busy}
                  onProfileName={setProfileName}
                  onEdit={() => {
                    setAdding(false);
                    setNewProfileName("");
                    setEditingProfileId(profile.id);
                    setProfileName(profile.name);
                  }}
                  onCancel={() => {
                    setEditingProfileId(null);
                    setProfileName("");
                  }}
                  onSave={(event) => {
                    event.preventDefault();
                    void onSaveProfile(profile, profileName.trim()).then(() => {
                      setEditingProfileId(null);
                      setProfileName("");
                    }).catch(() => undefined);
                  }}
                  onRemove={() => onRemoveProfile(profile)}
                />
              ))}
            </ul>
          </section>

          <section className="user-config-section account-danger" aria-labelledby="user-delete-title">
            <h3 id="user-delete-title">Excluir usuário</h3>
            <p className="account-note">
              A exclusão remove esta conta e os perfis vinculados a ela.
            </p>
            <button type="button" className="button button-secondary" onClick={onDelete}>
              Excluir usuário
            </button>
          </section>
        </>
      ) : null}
    </div>
  );
}

function ProfileCard({
  profile,
  editing,
  profileName,
  busy,
  onProfileName,
  onEdit,
  onCancel,
  onSave,
  onRemove,
}: {
  profile: ServerProfile;
  editing: boolean;
  profileName: string;
  busy: boolean;
  onProfileName: (value: string) => void;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (event: FormEvent) => void;
  onRemove: () => void;
}) {
  const titleId = useId();
  return (
    <li className={editing ? "user-config-profile is-editing" : "user-config-profile"}>
      <AccountAvatar name={profile.name} url={profile.avatarUrl} />
      <div className="user-config-profile-body">
        {editing ? (
          <form onSubmit={onSave}>
            <label className="form-field" htmlFor={titleId}>
              Nome de {profile.name}
              <input
                id={titleId}
                value={profileName}
                onChange={(event) => onProfileName(event.target.value)}
                maxLength={40}
                autoFocus
              />
            </label>
            <div className="user-config-actions">
              <button type="submit" className="button button-secondary" disabled={busy || !profileName.trim()}>
                Salvar
              </button>
              <button type="button" className="button button-secondary" onClick={onCancel}>
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <>
            <strong id={titleId}>{profile.name}</strong>
            {profile.isPrimary ? <span className="account-pill">Principal</span> : null}
            <div className="user-config-actions">
              <button type="button" className="button button-secondary" onClick={onEdit}>
                Editar
              </button>
              {profile.isPrimary ? null : (
                <button type="button" className="button button-secondary" onClick={onRemove} aria-label={`Remover perfil ${profile.name}`}>
                  Remover
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </li>
  );
}

function AccountAvatar({ name, url, mini = false }: { name: string; url: string | null; mini?: boolean }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : mediaSrc(url);
  const letter = (name || "?").slice(0, 1).toUpperCase();
  return (
    <span className={mini ? "account-mini" : "account-avatar"} aria-hidden={mini ? true : undefined}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={mini ? "" : `Avatar de ${name}`} onError={() => setFailed(true)} />
      ) : (
        letter
      )}
    </span>
  );
}

function ConfirmDialog({
  confirm,
  busy,
  onCancel,
  onConfirm,
}: {
  confirm: { kind: "account"; user: ServerUser } | { kind: "profile"; user: ServerUser; profile: ServerProfile } | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (confirm && !dialog.open) {
      dialog.showModal();
    }
    if (!confirm && dialog.open) {
      dialog.close();
    }
  }, [confirm]);

  const title = confirm?.kind === "profile" ? "Remover perfil" : "Excluir usuário";
  return (
    <dialog
      ref={dialogRef}
      className="account-dialog"
      aria-labelledby="account-confirm-title"
      onClose={onCancel}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <h2 id="account-confirm-title">{title}</h2>
      {confirm?.kind === "account" ? (
        <p>
          A conta {confirm.user.name || "sem nome"} ({confirm.user.email}) será excluída, junto com os{" "}
          {confirm.user.profileCount} perfis vinculados. Progresso e favoritos desses perfis deixam de ser usados.
          A biblioteca e as outras contas permanecem. Esta ação não pode ser desfeita por aqui.
        </p>
      ) : confirm?.kind === "profile" ? (
        <p>
          O perfil {confirm.profile.name} será removido da conta {confirm.user.name || confirm.user.email}. A conta
          principal continua existindo.
        </p>
      ) : (
        <p>Confirme a exclusão.</p>
      )}
      <form method="dialog" className="account-form-row">
        <button type="button" className="button button-secondary" onClick={onCancel}>
          Cancelar
        </button>
        <button type="button" className="button button-primary" disabled={busy} onClick={onConfirm}>
          {confirm?.kind === "profile" ? "Remover perfil" : "Excluir usuário"}
        </button>
      </form>
    </dialog>
  );
}

function statusLabel(status: AccountStatus) {
  if (status === "active") return "Ativa";
  if (status === "pending") return "Aguardando";
  if (status === "rejected") return "Recusada";
  return "Expirada";
}
