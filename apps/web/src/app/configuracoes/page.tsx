import type { Metadata } from "next";
import { Suspense } from "react";
import { SettingsPanel } from "@/components/settings-panel";

export const metadata: Metadata = {
  title: "Configurações",
};

export default function ConfiguracoesPage() {
  return (
    <div className="page page-settings">
      <Suspense
        fallback={
          <p className="empty-note">Carregando configurações…</p>
        }
      >
        <SettingsPanel />
      </Suspense>
    </div>
  );
}
