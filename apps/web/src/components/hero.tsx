import Image from "next/image";
import Link from "next/link";
import type { CatalogItem } from "@/lib/catalog";

export type HeroProps = {
  item?: CatalogItem | null;
  title?: string;
  overview?: string;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
};

export function Hero({
  item,
  title,
  overview,
  primaryHref = "/filmes",
  primaryLabel = "Explorar",
  secondaryHref = "/biblioteca",
  secondaryLabel = "Minha biblioteca",
}: HeroProps) {
  const heading = title ?? item?.title ?? "Sua coleção, organizada em um só lugar.";
  const description =
    overview ??
    item?.overview ??
    "O Atomix reúne filmes, séries e animes em uma interface simples.";
  const backdrop = item?.backdropUrl;

  return (
    <section className="hero-banner">
      {backdrop ? (
        <Image
          className="hero-image"
          src={backdrop}
          alt=""
          fill
          priority
          sizes="100vw"
        />
      ) : null}
      <div className="hero-content">
        <h1>{heading}</h1>
        <p>{description}</p>
        <div className="hero-actions">
          <Link className="button button-primary" href={primaryHref}>
            {primaryLabel}
          </Link>
          <Link className="button button-secondary" href={secondaryHref}>
            {secondaryLabel}
          </Link>
        </div>
      </div>
    </section>
  );
}
