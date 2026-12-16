export function avatarFileLabel(fileName: string) {
  const stem = fileName.replace(/\.[^.]+$/, "");
  const parts = stem.split("-").filter(Boolean);
  if (parts.length === 0) {
    return stem || "Avatar";
  }
  return parts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("-");
}

export function avatarFormat(mime: string, fileName: string) {
  const name = fileName.toLowerCase();
  if (mime === "image/gif" || name.endsWith(".gif")) {
    return "GIF";
  }
  if (mime === "image/png" || name.endsWith(".png")) {
    return "PNG";
  }
  if (mime === "image/webp" || name.endsWith(".webp")) {
    return "WEBP";
  }
  if (name.endsWith(".jpeg")) {
    return "JPEG";
  }
  if (mime === "image/jpeg" || mime === "image/jpg" || name.endsWith(".jpg")) {
    return "JPG";
  }
  return "IMG";
}
