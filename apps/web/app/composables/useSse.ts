import { onScopeDispose, ref, watch, type Ref } from 'vue';
import { getAccessToken } from '~/utils/auth-token';

export interface SseEnvelope {
  eventId: string;
  eventType: string;
  version?: number;
  orderVersion?: number;
  occurredAt?: string;
  payload?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface UseSseOptions {
  /** Вызывается на каждое новое событие (после дедупликации). */
  onEvent: (event: SseEnvelope) => void;
  /** Ресинхронизация при переподключении после разрыва. */
  onResync?: () => void | Promise<void>;
  /** Базовая задержка реконнекта, мс. */
  retryBaseMs?: number;
}

export interface UseSseResult {
  connected: Ref<boolean>;
  lastEventId: Ref<string | null>;
  lastVersion: Ref<number>;
  stop: () => void;
}

/**
 * Fetch-based SSE-клиент (EventSource не подходит: нужен Authorization).
 * - reconnect с экспоненциальной задержкой (до 30 c);
 * - дедупликация по eventId;
 * - отслеживание version и вызов onResync при разрыве;
 * - AbortController cleanup при unmount/перезапуске.
 */
export function useSse(path: string | Ref<string | null>, options: UseSseOptions): UseSseResult {
  const config = useRuntimeConfig();
  const connected = ref(false);
  const lastEventId = ref<string | null>(null);
  const lastVersion = ref(0);
  const seenIds = new Set<string>();

  let controller: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempts = 0;
  let stopped = false;

  const retryBase = options.retryBaseMs ?? 1_000;

  function cleanup(): void {
    controller?.abort();
    controller = null;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function resolvePath(): string | null {
    return typeof path === 'string' ? path : path.value;
  }

  async function connect(): Promise<void> {
    const current = resolvePath();
    if (stopped || !current) return;
    cleanup();
    controller = new AbortController();

    const headers: Record<string, string> = { Accept: 'text/event-stream' };
    const token = getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (lastEventId.value) headers['Last-Event-ID'] = lastEventId.value;

    let hadError = false;
    try {
      const response = await fetch(`${config.public.apiBase}${current}`, {
        headers,
        credentials: 'include',
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        hadError = true;
        if (response.status === 401 || response.status === 403) stopped = true;
      } else {
        connected.value = true;
        attempts = 0;
        await readStream(response.body, controller.signal);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      hadError = true;
    }
    connected.value = false;

    if (stopped || controller.signal.aborted) return;
    if (hadError) {
      attempts += 1;
      const delay = Math.min(retryBase * 2 ** (attempts - 1), 30_000);
      retryTimer = setTimeout(() => {
        // Ресинхронизация состояния после разрыва, затем новое подключение.
        void Promise.resolve(options.onResync?.()).finally(() => void connect());
      }, delay);
    }
  }

  async function readStream(body: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done || signal.aborted) break;
        buffer += decoder.decode(value, { stream: true });
        let sepIndex: number;
        while ((sepIndex = buffer.indexOf('\n\n')) !== -1) {
          const rawEvent = buffer.slice(0, sepIndex);
          buffer = buffer.slice(sepIndex + 2);
          handleRawEvent(rawEvent);
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  function handleRawEvent(raw: string): void {
    let id: string | null = null;
    let data = '';
    for (const line of raw.split('\n')) {
      if (line.startsWith('id:')) id = line.slice(3).trim();
      else if (line.startsWith('data:')) data += (data ? '\n' : '') + line.slice(5).trim();
    }
    if (!data) return;
    let parsed: SseEnvelope;
    try {
      parsed = JSON.parse(data) as SseEnvelope;
    } catch {
      return;
    }
    const eventId = id ?? parsed.eventId ?? null;
    if (eventId) {
      if (seenIds.has(eventId)) return; // дедупликация
      seenIds.add(eventId);
      if (seenIds.size > 500) {
        const first = seenIds.values().next().value;
        if (first !== undefined) seenIds.delete(first);
      }
      lastEventId.value = eventId;
    }
    const version = parsed.orderVersion ?? parsed.version;
    if (typeof version === 'number') lastVersion.value = Math.max(lastVersion.value, version);
    options.onEvent(parsed);
  }

  function stop(): void {
    stopped = true;
    cleanup();
    connected.value = false;
  }

  if (import.meta.client) {
    void connect();
    if (typeof path !== 'string') {
      const stopWatch = watch(path, () => {
        if (!stopped) void connect();
      });
      onScopeDispose(stopWatch);
    }
  }
  onScopeDispose(stop);

  return { connected, lastEventId, lastVersion, stop };
}
