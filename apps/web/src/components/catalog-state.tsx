import type { ReactNode } from "react";

type CatalogStateProps = {
  status: "loading" | "ok" | "error";
  message?: string | null;
  empty?: boolean;
  emptyMessage?: string;
  onRetry?: () => void;
  children?: ReactNode;
};

export function CatalogState({
  status,
  message,
  empty = false,
  emptyMessage = "Nenhum resultado encontrado.",
  onRetry,
  children,
}: CatalogStateProps) {
  if (status === "loading" && !children) {
    return (
      <div className="placeholder-panel" role="status">
        <h2>Carregando catálogo</h2>
        <p className="empty-note">Buscando títulos no servidor do Atomix.</p>
      </div>
    );
  }

  if (status === "error" && !children) {
    return (
      <div className="placeholder-panel" role="alert">
        <h2>Catálogo indisponível</h2>
        <p className="empty-note">
          {message ?? "Não foi possível carregar os títulos agora."}
        </p>
        {onRetry ? (
          <button type="button" className="button button-info" onClick={onRetry}>
            Tentar novamente
          </button>
        ) : null}
      </div>
    );
  }

  if (status === "loading" || status === "error") {
    return (
      <>
        <p className="empty-note" role={status === "error" ? "alert" : "status"}>
          {status === "error"
            ? (message ?? "Não foi possível atualizar o catálogo.")
            : "Atualizando catálogo…"}
        </p>
        {status === "error" && onRetry ? (
          <button type="button" className="button button-info" onClick={onRetry}>
            Tentar novamente
          </button>
        ) : null}
        {children}
      </>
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
