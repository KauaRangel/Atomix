export const YOUTUBE_QUALITY_ORDER = [
  "highres",
  "hd2160",
  "hd1440",
  "hd1080",
  "hd720",
  "large",
  "medium",
  "small",
];

export function bestYouTubeQuality(levels: string[]) {
  const available = levels.filter((level) => level && level !== "auto");
  return (
    YOUTUBE_QUALITY_ORDER.find((level) => available.includes(level)) ??
    available[0] ??
    null
  );
}

export function placeYouTubeFrame(iframe: HTMLIFrameElement, frame: HTMLElement) {
  const apply = () => {
    const { width, height } = frame.getBoundingClientRect();
    if (width < 2 || height < 2) {
      return;
    }
    const size = youtubeFrameBox(
      width,
      height,
      window.screen.width || width,
      window.devicePixelRatio || 1,
    );
    iframe.removeAttribute("width");
    iframe.removeAttribute("height");
    iframe.style.position = "absolute";
    iframe.style.top = "50%";
    iframe.style.left = "50%";
    iframe.style.right = "auto";
    iframe.style.bottom = "auto";
    iframe.style.width = `${size.width}px`;
    iframe.style.height = `${size.height}px`;
    iframe.style.margin = "0";
    iframe.style.transform = `translate(-50%, -50%) scale(${size.scale})`;
    iframe.style.border = "0";
    iframe.style.pointerEvents = "none";
  };
  apply();
  const observer = new ResizeObserver(apply);
  observer.observe(frame);
  return () => observer.disconnect();
}

export function youtubeFrameBox(
  frameWidth: number,
  frameHeight: number,
  screenWidth: number,
  pixelRatio: number,
) {
  const safeWidth = Math.max(frameWidth, 2);
  const safeHeight = Math.max(frameHeight, 2);
  const cover = 1.42;
  const desired = Math.min(
    Math.max(screenWidth * Math.max(pixelRatio, 1), safeWidth),
    3840,
  );
  const width = Math.ceil(Math.max(safeWidth * cover, desired));
  const height = Math.ceil(width / (16 / 9));
  const scale = Math.max((safeWidth * cover) / width, (safeHeight * cover) / height);
  return { width, height, scale };
}
