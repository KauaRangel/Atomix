import Image from "next/image";
import Link from "next/link";

export function SiteLogo() {
  return (
    <Link href="/" className="logo" aria-label="Atomix, ir para o início">
      <Image
        className="logo-mark"
        src="/brand/atomix-mark.png"
        alt=""
        width={32}
        height={32}
        priority
        unoptimized
        aria-hidden="true"
      />
    </Link>
  );
}
