import type { Metadata } from "next";
import { ApiStatus } from "@/components/api-status";
import { PageIntro } from "@/components/page-intro";

export const metadata: Metadata = {
  title: "Configurações",
};

export default function ConfiguracoesPage() {
  return (
    <div className="page">
      <PageIntro
        title="Configurações"
        description="Preferências de conta, tema e biblioteca virão depois. Por enquanto, só o estado da API aparece aqui."
      />
      <ul className="settings-list">
        <li>
          <h2>Aparência</h2>
          <p className="empty-note">
            O tema escuro é o padrão inicial. A troca de tema ainda não está
            disponível.
          </p>
        </li>
        <li>
          <h2>Servidor</h2>
          <p className="empty-note">
            A interface consulta a API apenas para informar se o serviço está
            no ar.
          </p>
          <ApiStatus />
        </li>
      </ul>
    </div>
  );
}
