"use client";

/** Exibe o arquivo original (incluindo GIFs animados), sem freeze por hover. */
export function AvatarPicture({
  src,
}: {
  src: string;
  mime?: string;
  active?: boolean;
}) {
  if (!src) {
    return <span className="avatar-tile-pending" />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" />
  );
}
