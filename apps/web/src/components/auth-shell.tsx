import Image from "next/image";
import type { ReactNode } from "react";

export function AuthShell({
  kicker,
  children,
  footer,
}: {
  kicker: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section className="auth-page">
      <div className="auth-card">
        <header className="auth-brand">
          <Image
            className="auth-mark"
            src="/brand/atomix-mark.png"
            alt="Atomix"
            width={48}
            height={48}
            priority
            unoptimized
          />
          <p className="auth-kicker">{kicker}</p>
        </header>
        {children}
        {footer}
        <p className="auth-version">Atomix · conta e perfis</p>
      </div>
    </section>
  );
}
