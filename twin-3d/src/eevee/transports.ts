import { EEVEE_PROTOCOL_VERSION, type EeveeOutboundMessage } from './protocol';
import type { EeveeTransportAdapter } from '../sdk/FloorPlanStudioEngine';

export interface MockLocalTransportOptions {
  onOutbound?: (msg: EeveeOutboundMessage) => void;
  maxHistory?: number;
  /** 本地演示模式下可配置自动回执延迟（ms），模拟 Eevee -> HA 执行确认；不传则不自动回执 */
  autoAckDelayMs?: number;
}

const DEFAULT_MOCK_MAX_HISTORY = 200;

/**
 * 本地内存调试/测试传输适配器：记录出站消息并支持主动注入模拟入站消息。
 */
export class MockLocalTransport implements EeveeTransportAdapter {
  readonly name = 'mock-local';
  readonly sentMessages: EeveeOutboundMessage[] = [];

  private readonly onOutbound?: (msg: EeveeOutboundMessage) => void;
  private readonly maxHistory: number;
  private readonly autoAckDelayMs?: number;
  private onInbound: ((rawMessage: unknown) => void) | null = null;
  private pendingAckTimers = new Set<ReturnType<typeof setTimeout>>();

  constructor(options: MockLocalTransportOptions = {}) {
    this.onOutbound = options.onOutbound;
    this.maxHistory = Math.max(0, options.maxHistory ?? DEFAULT_MOCK_MAX_HISTORY);
    this.autoAckDelayMs = options.autoAckDelayMs;
  }

  connect(onInbound: (rawMessage: unknown) => void): void {
    this.onInbound = onInbound;
  }

  send(message: EeveeOutboundMessage): void {
    if (this.maxHistory > 0) {
      if (this.sentMessages.length >= this.maxHistory) {
        this.sentMessages.splice(0, this.sentMessages.length - this.maxHistory + 1);
      }
      this.sentMessages.push(message);
    }
    this.onOutbound?.(message);

    if (
      this.autoAckDelayMs !== undefined &&
      this.autoAckDelayMs >= 0 &&
      message.kind === 'twin:device_intent' &&
      this.onInbound
    ) {
      const requestId = message.requestId;
      const timer = setTimeout(() => {
        this.pendingAckTimers.delete(timer);
        this.onInbound?.({
          protocol: EEVEE_PROTOCOL_VERSION,
          kind: 'eevee:command_ack',
          requestId,
          ok: true,
        });
      }, this.autoAckDelayMs);
      this.pendingAckTimers.add(timer);
    }
  }

  disconnect(): void {
    for (const timer of this.pendingAckTimers) {
      clearTimeout(timer);
    }
    this.pendingAckTimers.clear();
    this.onInbound = null;
  }

  /** 向已连接的引擎注入一条模拟 Eevee 入站消息 */
  injectInbound(msg: unknown): void {
    this.onInbound?.(msg);
  }

  clearSentMessages(): void {
    this.sentMessages.length = 0;
  }
}

export interface PostMessageTransportOptions {
  targetOrigin?: string;
  allowedOrigins?: string[];
  targetWindow?: Pick<Window, 'postMessage'>;
  listenWindow?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
}

function hasEeveeMessageKind(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    'kind' in data &&
    typeof (data as { kind?: unknown }).kind === 'string' &&
    (data as { kind: string }).kind.startsWith('eevee:')
  );
}

/**
 * 浏览器 iframe postMessage 传输适配器；在 Node / SSR 无 window 环境下自动安全降级为空操作。
 */
export class PostMessageTransport implements EeveeTransportAdapter {
  readonly name = 'iframe-postmessage';

  private readonly targetOrigin: string;
  private readonly allowedOrigins: ReadonlySet<string> | null;
  private readonly customTargetWindow?: Pick<Window, 'postMessage'>;
  private readonly customListenWindow?: Pick<Window, 'addEventListener' | 'removeEventListener'>;

  private attachedListenWindow: Pick<Window, 'addEventListener' | 'removeEventListener'> | null = null;
  private messageHandler: ((event: MessageEvent) => void) | null = null;

  constructor(options: PostMessageTransportOptions = {}) {
    this.targetOrigin = options.targetOrigin ?? '*';
    this.allowedOrigins =
      options.allowedOrigins && options.allowedOrigins.length > 0
        ? new Set(options.allowedOrigins)
        : null;
    this.customTargetWindow = options.targetWindow;
    this.customListenWindow = options.listenWindow;
  }

  private resolveTargetWindow(): Pick<Window, 'postMessage'> | undefined {
    if (this.customTargetWindow) return this.customTargetWindow;
    return typeof window !== 'undefined' ? window.parent : undefined;
  }

  private resolveListenWindow(): Pick<Window, 'addEventListener' | 'removeEventListener'> | undefined {
    if (this.customListenWindow) return this.customListenWindow;
    return typeof window !== 'undefined' ? window : undefined;
  }

  connect(onInbound: (rawMessage: unknown) => void): void {
    this.disconnect();

    const listenWin = this.resolveListenWindow();
    if (!listenWin) return;

    const handler = (event: MessageEvent) => {
      if (this.allowedOrigins && !this.allowedOrigins.has(event.origin)) {
        return;
      }
      if (!hasEeveeMessageKind(event.data)) {
        return;
      }
      onInbound(event.data);
    };

    this.attachedListenWindow = listenWin;
    this.messageHandler = handler;
    listenWin.addEventListener('message', handler);
  }

  send(message: EeveeOutboundMessage): void {
    const targetWin = this.resolveTargetWindow();
    if (!targetWin) return;
    targetWin.postMessage(message, this.targetOrigin);
  }

  disconnect(): void {
    if (this.attachedListenWindow && this.messageHandler) {
      this.attachedListenWindow.removeEventListener('message', this.messageHandler);
    }
    this.attachedListenWindow = null;
    this.messageHandler = null;
  }
}

export type WebSocketTransportStatus = 'connecting' | 'open' | 'closed' | 'reconnecting';

/**
 * 与浏览器原生 WebSocket 及测试 Mock 均兼容的最小 WebSocket 抽象接口。
 */
export interface MinimalWebSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onopen: ((ev: any) => any) | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onmessage: ((ev: any) => any) | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onclose: ((ev: any) => any) | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onerror: ((ev: any) => any) | null;
}

export interface WebSocketTransportOptions {
  url: string;
  reconnect?: boolean;
  initialRetryMs?: number;
  maxRetryMs?: number;
  maxQueueSize?: number;
  onStatusChange?: (status: WebSocketTransportStatus) => void;
  WebSocketCtor?: new (url: string) => MinimalWebSocket;
}

const WS_READY_STATE_OPEN = 1;
const DEFAULT_WS_INITIAL_RETRY_MS = 1000;
const DEFAULT_WS_MAX_RETRY_MS = 30_000;
const DEFAULT_WS_MAX_QUEUE_SIZE = 50;

/**
 * WebSocket 实时双向传输适配器：支持连接前出站缓存队列、安全 JSON 解析与指数退避重连。
 */
export class WebSocketTransport implements EeveeTransportAdapter {
  readonly name: string;

  private readonly url: string;
  private readonly shouldReconnect: boolean;
  private readonly initialRetryMs: number;
  private readonly maxRetryMs: number;
  private readonly maxQueueSize: number;
  private readonly onStatusChange?: (status: WebSocketTransportStatus) => void;
  private readonly webSocketCtor?: new (url: string) => MinimalWebSocket;

  private socket: MinimalWebSocket | null = null;
  private onInbound: ((rawMessage: unknown) => void) | null = null;
  private status: WebSocketTransportStatus = 'closed';
  private manuallyDisconnected = false;
  private retryAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pendingQueue: EeveeOutboundMessage[] = [];

  constructor(options: WebSocketTransportOptions) {
    this.url = options.url;
    this.name = `ws:${options.url}`;
    this.shouldReconnect = options.reconnect !== false;
    this.initialRetryMs = Math.max(0, options.initialRetryMs ?? DEFAULT_WS_INITIAL_RETRY_MS);
    this.maxRetryMs = Math.max(this.initialRetryMs, options.maxRetryMs ?? DEFAULT_WS_MAX_RETRY_MS);
    this.maxQueueSize = Math.max(0, options.maxQueueSize ?? DEFAULT_WS_MAX_QUEUE_SIZE);
    this.onStatusChange = options.onStatusChange;
    this.webSocketCtor = options.WebSocketCtor;
  }

  getStatus(): WebSocketTransportStatus {
    return this.status;
  }

  private setStatus(next: WebSocketTransportStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.onStatusChange?.(next);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private teardownSocket(): void {
    if (!this.socket) return;
    const prev = this.socket;
    this.socket = null;
    prev.onopen = null;
    prev.onmessage = null;
    prev.onclose = null;
    prev.onerror = null;
    try {
      prev.close();
    } catch {
      // 忽略已关闭 socket 抛出的异常
    }
  }

  private resolveWebSocketCtor(): (new (url: string) => MinimalWebSocket) | undefined {
    if (this.webSocketCtor) return this.webSocketCtor;
    return typeof WebSocket !== 'undefined' ? WebSocket : undefined;
  }

  private enqueue(message: EeveeOutboundMessage): void {
    if (this.maxQueueSize <= 0) return;
    while (this.pendingQueue.length >= this.maxQueueSize) {
      this.pendingQueue.shift();
    }
    this.pendingQueue.push(message);
  }

  private flushQueue(): void {
    while (
      this.pendingQueue.length > 0 &&
      this.socket &&
      this.socket.readyState === WS_READY_STATE_OPEN
    ) {
      const next = this.pendingQueue.shift();
      if (next === undefined) continue;
      try {
        this.socket.send(JSON.stringify(next));
      } catch {
        this.pendingQueue.unshift(next);
        break;
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.manuallyDisconnected || !this.shouldReconnect) {
      this.setStatus('closed');
      return;
    }

    this.clearReconnectTimer();
    const delayMs = Math.min(this.maxRetryMs, this.initialRetryMs * 2 ** this.retryAttempt);
    this.retryAttempt += 1;
    this.setStatus('reconnecting');

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manuallyDisconnected) {
        this.openSocket(true);
      }
    }, delayMs);
  }

  private openSocket(isReconnect: boolean): void {
    if (this.manuallyDisconnected) return;

    this.clearReconnectTimer();
    this.teardownSocket();

    const Ctor = this.resolveWebSocketCtor();
    if (!Ctor) {
      this.setStatus('closed');
      return;
    }

    if (!isReconnect) {
      this.setStatus('connecting');
    }

    let ws: MinimalWebSocket;
    try {
      ws = new Ctor(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.socket = ws;

    ws.onopen = () => {
      if (this.socket !== ws || this.manuallyDisconnected) return;
      this.retryAttempt = 0;
      this.setStatus('open');
      this.flushQueue();
    };

    ws.onmessage = (event: { data?: unknown }) => {
      if (this.socket !== ws || this.manuallyDisconnected) return;
      if (!event || typeof event.data !== 'string') return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return;
      }
      this.onInbound?.(parsed);
    };

    ws.onerror = () => {
      // 断线与退避重连统一在 onclose 中处理
    };

    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.socket = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;

      if (this.manuallyDisconnected) {
        this.setStatus('closed');
        return;
      }
      this.scheduleReconnect();
    };

    if (ws.readyState === WS_READY_STATE_OPEN && this.status !== 'open') {
      this.retryAttempt = 0;
      this.setStatus('open');
      this.flushQueue();
    }
  }

  connect(onInbound: (rawMessage: unknown) => void): void {
    this.clearReconnectTimer();
    this.teardownSocket();
    this.onInbound = onInbound;
    this.manuallyDisconnected = false;
    this.retryAttempt = 0;
    this.openSocket(false);
  }

  send(message: EeveeOutboundMessage): void {
    if (this.manuallyDisconnected) {
      return;
    }
    if (this.socket && this.socket.readyState === WS_READY_STATE_OPEN) {
      this.flushQueue();
      if (this.socket && this.socket.readyState === WS_READY_STATE_OPEN && this.pendingQueue.length === 0) {
        try {
          this.socket.send(JSON.stringify(message));
          return;
        } catch {
          this.enqueue(message);
          return;
        }
      }
    }
    this.enqueue(message);
  }

  disconnect(): void {
    this.manuallyDisconnected = true;
    this.clearReconnectTimer();
    this.teardownSocket();
    this.onInbound = null;
    this.pendingQueue.length = 0;
    this.setStatus('closed');
  }
}
