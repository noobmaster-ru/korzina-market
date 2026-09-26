export class TimeoutError extends Error {
  override readonly name = 'TimeoutError';
}

/** Промис с верхней границей времени. Сама операция не отменяется — только ожидание. */
export async function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(`${what}: нет ответа за ${ms} мс`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
