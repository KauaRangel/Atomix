"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { AuthShell } from "@/components/auth-shell";
import { LockIcon, MailIcon, UserIcon } from "@/components/icons";
import { registerAccount } from "@/lib/auth-api";
import { saveSession } from "@/lib/auth-session";

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirmPassword) {
      setError("A confirmação da senha não confere.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = await registerAccount({
        name,
        email,
        password,
        confirmPassword,
      });
      if (!("token" in session) || !session.token) {
        setPending(
          "message" in session && typeof session.message === "string"
            ? session.message
            : "Solicitação enviada. Aguarde a aprovação de um administrador.",
        );
        return;
      }
      saveSession(session);
      router.replace("/perfis");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Não foi possível criar a conta.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      kicker="Criar nova conta"
      footer={
        <p className="auth-switch">
          Já tem conta? <Link href="/entrar">Entrar</Link>
        </p>
      }
    >
      {pending ? <p className="auth-note">{pending}</p> : null}
      <form className="auth-form" onSubmit={onSubmit}>
        <label className="auth-field">
          Nome
          <span className="auth-input">
            <UserIcon />
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Seu nome"
              required
            />
          </span>
        </label>
        <label className="auth-field">
          E-mail
          <span className="auth-input">
            <MailIcon />
            <input
              type="email"
              autoComplete="email"
              placeholder="seu@email.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </span>
        </label>
        <label className="auth-field">
          Senha
          <span className="auth-input">
            <LockIcon />
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              placeholder="Mínimo de 8 caracteres"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </span>
        </label>
        <label className="auth-field">
          Confirmar senha
          <span className="auth-input">
            <LockIcon />
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              placeholder="Repita a senha"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />
          </span>
        </label>
        {error ? (
          <p className="settings-status" data-state="error">
            {error}
          </p>
        ) : null}
        <button type="submit" className="auth-submit" disabled={busy}>
          {busy ? "Criando…" : "Criar conta"}
          <span aria-hidden="true">→</span>
        </button>
      </form>
    </AuthShell>
  );
}
