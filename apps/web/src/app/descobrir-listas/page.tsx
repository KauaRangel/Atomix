import { redirect } from "next/navigation";

/** Mantém o menu lateral de configurações ao descobrir listas. */
export default function DescobrirListasPage() {
  redirect("/configuracoes?secao=descobrir-listas");
}
