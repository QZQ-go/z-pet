// Keep cancellation separate from provider errors; never expose an arbitrary signal.reason.
export function createAiChatAbortError(): DOMException {
  return new DOMException('Chat request cancelled', 'AbortError')
}

export function isAiChatAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

export function throwIfAiChatAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAiChatAbortError()
}

// The signal also travels to the transport. Racing next() prevents an uncooperative
// adapter from keeping the product turn alive while its transport winds down.
export async function* withAiChatCancellation<T>(
  stream: AsyncIterable<T>, signal?: AbortSignal,
): AsyncGenerator<T> {
  throwIfAiChatAborted(signal)
  if (!signal) {
    yield* stream
    return
  }
  const iterator = stream[Symbol.asyncIterator]()
  let onAbort = () => {}
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(createAiChatAbortError())
    signal.addEventListener('abort', onAbort, { once: true })
  })
  // A consumer can pause at a yield when abort fires, before the next race exists.
  void aborted.catch(() => {})
  let exhausted = false
  try {
    while (true) {
      throwIfAiChatAborted(signal)
      const next = await Promise.race([iterator.next(), aborted])
      throwIfAiChatAborted(signal)
      if (next.done) {
        exhausted = true
        return
      }
      yield next.value
    }
  } finally {
    signal.removeEventListener('abort', onAbort)
    if (!exhausted && iterator.return) {
      const cleanup = iterator.return()
      if (signal.aborted) void cleanup.catch(() => {})
      else await cleanup
    }
  }
}
