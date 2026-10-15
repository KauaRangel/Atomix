import type { ReactNode } from "react";

type CatalogStateProps = {
  status: "loading" | "ok" | "error";
  message?: string | null;
  empty?: boolean;
  emptyMessage?: string;
  children: ReactNode;
};

export function CatalogState({
  status,
  message,
  empty = false,
  emptyMessage = "Nenhum resultado encontrado.",
  children,
}: CatalogStateProps) {
  if (status === "loading") {
    return (
      <div className="placeholder-panel" role="status">
        <h2>Carregando catálogo</h2>
        <p className="empty-note">Buscando títulos no servidor do Atomix.</p>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="placeholder-panel" role="alert">
        <h2>Catálogo indisponível</h2>
        <p className="empty-note">
          {message ?? "Não foi possível carregar os títulos agora."}
        </p>
      </div>
    );
  }

  if (empty) {
    return (
      <div className="placeholder-panel">
        <h2>Nada por aqui</h2>
        <p className="empty-note">{emptyMessage}</p>
      </div>
    );
  }

  return <>{children}</>;
}
