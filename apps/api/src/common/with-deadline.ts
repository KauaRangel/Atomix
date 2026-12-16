type Boxed<T> = { value: T };

export function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<Boxed<T>>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      reject(new Error('database_timeout'));
    }, ms);

    promise.then(
      (value) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve({ value });
      },
      (error: unknown) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  }).then((boxed) => boxed.value);
}
