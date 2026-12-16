const seen = new Set<string>();
const waiting: string[] = [];
let inflight = 0;

export function rememberImage(src: string) {
  seen.add(src);
}

export function imageAlreadyLoaded(src: string) {
  return seen.has(src);
}

export function preloadImage(src: string | null | undefined) {
  if (!src || seen.has(src) || waiting.includes(src)) {
    return;
  }
  waiting.push(src);
  drainImages();
}

function drainImages() {
  while (inflight < 6 && waiting.length > 0) {
    const src = waiting.shift();
    if (!src || seen.has(src)) {
      continue;
    }
    inflight += 1;
    const image = new Image();
    let settled = false;
    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      if (image.naturalWidth > 0) {
        rememberImage(src);
      }
      inflight -= 1;
      drainImages();
    };
    image.onload = finish;
    image.onerror = finish;
    image.src = src;
    if (image.complete) {
      finish();
    }
  }
}
