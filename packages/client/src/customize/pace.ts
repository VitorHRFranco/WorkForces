/** Um valor que chega muitas vezes seguidas (arrastar a "Outra cor") e sai num ritmo que a tela aguenta. */
export interface Paced<T> {
  push(value: T): void;
  /** Manda já o pendente, se houver. */
  flush(): void;
  /** Descarta o pendente. */
  cancel(): void;
}

/** No máximo uma chamada a cada `ms`: a primeira sai na hora e a última da rajada nunca se perde. */
export function throttle<T>(fn: (value: T) => void, ms: number): Paced<T> {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { value: T } | undefined;
  const fire = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!pending) return;
    const { value } = pending;
    pending = undefined;
    last = Date.now();
    fn(value);
  };
  return {
    push(value) {
      pending = { value };
      if (timer !== undefined) return;
      const wait = last + ms - Date.now();
      if (wait <= 0) fire();
      else timer = setTimeout(fire, wait);
    },
    flush: fire,
    cancel() {
      clearTimeout(timer);
      timer = undefined;
      pending = undefined;
    },
  };
}

/** Depois de `ms` sem chamada, a próxima sai na hora; numa rajada, só a última, quando passam `ms` sem chamada nova. */
export function settle<T>(fn: (value: T) => void, ms: number): Paced<T> {
  let quietAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { value: T } | undefined;
  const fire = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!pending) return;
    const { value } = pending;
    pending = undefined;
    fn(value);
  };
  return {
    push(value) {
      const now = Date.now();
      const idle = timer === undefined && now >= quietAt;
      quietAt = now + ms;
      if (idle) {
        fn(value);
        return;
      }
      pending = { value };
      clearTimeout(timer);
      timer = setTimeout(fire, ms);
    },
    flush: fire,
    cancel() {
      clearTimeout(timer);
      timer = undefined;
      pending = undefined;
    },
  };
}
