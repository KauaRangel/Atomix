export function mediaContentTypeLabel(fileName: string) {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "mkv") {
    return "mkv";
  }
  if (ext === "mp4" || ext === "m4v" || ext === "webm" || ext === "ogg" || ext === "ogv") {
    return "browser";
  }
  return "other";
}
