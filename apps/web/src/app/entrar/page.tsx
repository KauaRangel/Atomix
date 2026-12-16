"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { AuthShell } from "@/components/auth-shell";
import { LoginWall } from "@/components/login-wall";
import { EyeIcon, EyeOffIcon, LockIcon, MailIcon } from "@/components/icons";
import { loginAccount } from "@/lib/auth-api";
import { saveSession } from "@/lib/auth-session";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session = await loginAccount(email, password);
      saveSession(session);
      router.replace("/perfis");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível entrar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-stage">
      <LoginWall />
      <AuthShell
      kicker="Entrar na conta"
      footer={
        <p className="auth-switch">
          Não tem conta? <Link href="/criar-conta">Criar uma conta</Link>
        </p>
      }
    >
      <form className="auth-form" onSubmit={onSubmit}>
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
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Sua senha"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <button
              type="button"
              className="auth-reveal"
              aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </span>
        </label>
        {error ? (
          <p className="settings-status" data-state="error">
            {error}
          </p>
        ) : null}
        <button type="submit" className="auth-submit" disabled={busy}>
          {busy ? "Entrando…" : "Entrar"}
          <span aria-hidden="true">→</span>
        </button>
        <button
          type="button"
          className="auth-google"
          disabled
          title="O login com Google fica disponível quando o OAuth estiver configurado."
        >
          Entrar com Google
        </button>
      </form>
      </AuthShell>
    </div>
  );
}
