import { languageFlagSrc } from "@/lib/language-flags";

export function LanguageFlag({ languageId }: { languageId: string }) {
  return (
    <img
      className="language-flag"
      src={languageFlagSrc(languageId)}
      alt=""
      width={32}
      height={24}
      draggable={false}
    />
  );
}
