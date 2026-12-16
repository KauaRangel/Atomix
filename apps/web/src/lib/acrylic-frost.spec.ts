import assert from "node:assert/strict";
import test from "node:test";
import {
  _acrylicFrostTestUtils,
  createFrostedArtUrl,
  releaseFrostedUrl,
  retainFrostedUrl,
} from "./acrylic-frost.ts";

type FrostMockOptions = {
  usable: boolean;
  failLoad?: boolean;
};

function imageData(usable: boolean) {
  const width = 32;
  const height = 32;
  const data = new Uint8ClampedArray(width * height * 4);
  if (!usable) {
    return { data, width, height };
  }
  for (let i = 0; i < width * height; i += 1) {
    const v = (i % 5) * 40 + 50;
    const o = i * 4;
    data[o] = v;
    data[o + 1] = 255 - v;
    data[o + 2] = 90 + (i % 3) * 40;
    data[o + 3] = 255;
  }
  return { data, width, height };
}

function installFrostMocks(options: FrostMockOptions) {
  const loadCount = { value: 0 };
  const previousImage = globalThis.Image;
  const previousDocument = globalThis.document;

  class MockImage {
    decoding = "";
    crossOrigin = "";
    naturalWidth = 64;
    naturalHeight = 64;
    onload: ((ev?: Event) => void) | null = null;
    onerror: ((ev?: Event) => void) | null = null;
    #src = "";

    get src() {
      return this.#src;
    }

    set src(value: string) {
      this.#src = value;
      loadCount.value += 1;
      queueMicrotask(() => {
        if (options.failLoad) {
          this.onerror?.(new Event("error"));
          return;
        }
        this.onload?.(new Event("load"));
      });
    }
  }

  globalThis.Image = MockImage as unknown as typeof Image;
  globalThis.document = {
    createElement(tag: string) {
      if (tag !== "canvas") {
        throw new Error(`unexpected element: ${tag}`);
      }
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            filter: "",
            drawImage() {},
            getImageData() {
              return imageData(options.usable);
            },
          };
        },
        toBlob(cb: (blob: Blob | null) => void) {
          queueMicrotask(() => {
            cb(new Blob([Uint8Array.from([1, 2, 3, 4])], { type: "image/jpeg" }));
          });
        },
      };
    },
  } as unknown as Document;

  return {
    loadCount,
    restore() {
      globalThis.Image = previousImage;
      globalThis.document = previousDocument;
    },
  };
}

test("duas chamadas simultâneas para a mesma URL compartilham o processamento", async () => {
  const utils = _acrylicFrostTestUtils();
  utils.reset();
  const mocks = installFrostMocks({ usable: true });
  try {
    const first = createFrostedArtUrl("/media/art-a");
    const second = createFrostedArtUrl("/media/art-a");
    const [a, b] = await Promise.all([first, second]);
    assert.ok(a && a.startsWith("blob:"));
    assert.equal(a, b);
    assert.equal(mocks.loadCount.value, 1);
    assert.equal(utils.inflightCount(), 0);
  } finally {
    mocks.restore();
    utils.reset();
  }
});

test("resultados null não são armazenados no cache", async () => {
  const utils = _acrylicFrostTestUtils();
  utils.reset();
  const mocks = installFrostMocks({ usable: false });
  try {
    const result = await createFrostedArtUrl("/media/dark");
    assert.equal(result, null);
    assert.equal(utils.cacheHasSrc("/media/dark"), false);
  } finally {
    mocks.restore();
    utils.reset();
  }
});

test("nova tentativa é possível depois de um processamento malsucedido", async () => {
  const utils = _acrylicFrostTestUtils();
  utils.reset();
  const state: FrostMockOptions = { usable: false };
  const mocks = installFrostMocks(state);
  try {
    assert.equal(await createFrostedArtUrl("/media/retry"), null);
    assert.equal(utils.cacheHasSrc("/media/retry"), false);

    state.usable = true;
    const recovered = await createFrostedArtUrl("/media/retry");
    assert.ok(recovered && recovered.startsWith("blob:"));
    assert.equal(utils.cacheGetForSrc("/media/retry"), recovered);
  } finally {
    mocks.restore();
    utils.reset();
  }
});

test("URLs blob ainda utilizadas não são revogadas prematuramente", () => {
  const utils = _acrylicFrostTestUtils();
  utils.reset();
  const revoked: string[] = [];
  const originalRevoke = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = (url: string) => {
    revoked.push(url);
    originalRevoke(url);
  };

  try {
    const displayed = URL.createObjectURL(new Blob(["old"]));
    const replacement = URL.createObjectURL(new Blob(["new"]));
    utils.seedUrlCache("/media/pinned", displayed);
    retainFrostedUrl(displayed);

    utils.replaceUrlCache("/media/pinned", replacement);

    assert.equal(revoked.includes(displayed), false);
    assert.equal(utils.retainCount(displayed), 1);
    assert.equal(utils.cacheGetForSrc("/media/pinned"), replacement);
  } finally {
    URL.revokeObjectURL = originalRevoke;
    utils.reset();
  }
});

test("URLs antigas são liberadas corretamente quando deixam de ser utilizadas", async () => {
  const utils = _acrylicFrostTestUtils();
  utils.reset();
  const revoked: string[] = [];
  const originalRevoke = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = (url: string) => {
    revoked.push(url);
    originalRevoke(url);
  };

  try {
    const displayed = URL.createObjectURL(new Blob(["old"]));
    const replacement = URL.createObjectURL(new Blob(["new"]));
    utils.seedUrlCache("/media/free", displayed);
    retainFrostedUrl(displayed);

    utils.replaceUrlCache("/media/free", replacement);
    assert.equal(revoked.includes(displayed), false);

    releaseFrostedUrl(displayed);
    assert.equal(utils.retainCount(displayed), 0);
    assert.equal(revoked.includes(displayed), false);

    await new Promise((resolve) =>
      setTimeout(resolve, utils.revokeDelayMs + 50),
    );
    assert.equal(revoked.includes(displayed), true);
    assert.equal(utils.cacheGetForSrc("/media/free"), replacement);
  } finally {
    URL.revokeObjectURL = originalRevoke;
    utils.reset();
  }
});

test("URLs data: continuam sendo rejeitadas", async () => {
  const utils = _acrylicFrostTestUtils();
  utils.reset();
  const mocks = installFrostMocks({ usable: true });
  try {
    assert.equal(await createFrostedArtUrl("data:image/png;base64,aaa"), null);
    assert.equal(mocks.loadCount.value, 0);
  } finally {
    mocks.restore();
    utils.reset();
  }
});

test("cache quente continua retornando o resultado esperado", async () => {
  const utils = _acrylicFrostTestUtils();
  utils.reset();
  const mocks = installFrostMocks({ usable: true });
  try {
    const first = await createFrostedArtUrl("/media/hot");
    const loadsAfterFirst = mocks.loadCount.value;
    const second = await createFrostedArtUrl("/media/hot");
    assert.equal(first, second);
    assert.equal(mocks.loadCount.value, loadsAfterFirst);
    assert.equal(utils.cacheGetForSrc("/media/hot"), first);
  } finally {
    mocks.restore();
    utils.reset();
  }
});

test("a deduplicação não permite que resultados antigos contaminem novas operações", async () => {
  const utils = _acrylicFrostTestUtils();
  utils.reset();
  const state: FrostMockOptions = { usable: false };
  const mocks = installFrostMocks(state);
  try {
    const failed = await createFrostedArtUrl("/media/fresh");
    assert.equal(failed, null);

    state.usable = true;
    const nextA = createFrostedArtUrl("/media/fresh");
    const nextB = createFrostedArtUrl("/media/fresh");
    const [a, b] = await Promise.all([nextA, nextB]);
    assert.ok(a && a.startsWith("blob:"));
    assert.equal(a, b);
    assert.notEqual(a, failed);
    assert.equal(utils.cacheGetForSrc("/media/fresh"), a);
  } finally {
    mocks.restore();
    utils.reset();
  }
});
