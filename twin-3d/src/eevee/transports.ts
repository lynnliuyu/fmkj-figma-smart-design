import { EEVEE_PROTOCOL_VERSION, type EeveeOutboundMessage } from './protocol';
import type { EeveeTransportAdapter } from '../sdk/FloorPlanStudioEngine';

export interface MockLocalTransportOptions {
  onOutbound?: (msg: EeveeOutboundMessage) => void;
  maxHistory?: number;
  autoAckDelayMs?: number;
}

const DEFAULT_MOCK_MAX_HISTORY = 200;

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

  connect(onInbound: (rawMessage: unknown) => void): void { this.onInbound = onInbound; }

  send(message: EeveeOutboundMessage): void {
    if (this.maxHistory > 0) {
      if (this.sentMessages.length >= this.maxHistory) this.sentMessages.splice(0, this.sentMessages.length - this.maxHistory + 1);
      this.sentMessages.push(message);
    }
    this.onOutbound?.(message);
    if (this.autoAckDelayMs !== undefined && this.autoAckDelayMs >= 0 && message.kind === 'twin:device_intent' && this.onInbound) {
      const requestId = message.requestId;
      const timer = setTimeout(() => {
        this.pendingAckTimers.delete(timer);
        this.onInbound?.({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'eevee:command_ack', requestId, ok: true });
      }, this.autoAckDelayMs);
      this.pendingAckTimers.add(timer);
    }
  }

  disconnect(): void {
    for (const timer of this.pendingAckTimers) clearTimeout(timer);
    this.pendingAckTimers.clear();
    this.onInbound = null;
  }

  injectInbound(msg: unknown): void { this.onInbound?.(msg); }
  clearSentMessages(): void { this.sentMessages.length = 0; }
}

export interface PostMessageTransportOptions {
  targetOrigin?: string; allowedOrigins?: string[];
  targetWindow?: Pick<Window, 'postMessage'>;
  listenWindow?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
}

const hasEeveeMessageKind = (data: unknown): boolean =>
  typeof data === 'object' && data !== null && 'kind' in data &&
  typeof (data as { kind?: unknown }).kind === 'string' && (data as { kind: string }).kind.startsWith('eevee:');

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
    this.allowedOrigins = options.allowedOrigins?.length ? new Set(options.allowedOrigins) : null;
    this.customTargetWindow = options.targetWindow;
    this.customListenWindow = options.listenWindow;
  }

  connect(onInbound: (rawMessage: unknown) => void): void {
    this.disconnect();
    const listenWin = this.customListenWindow ?? (typeof window !== 'undefined' ? window : undefined);
    if (!listenWin) return;
    const handler = (event: MessageEvent) => {
      if (this.allowedOrigins && !this.allowedOrigins.has(event.origin)) return;
      if (hasEeveeMessageKind(event.data)) onInbound(event.data);
    };
    this.attachedListenWindow = listenWin;
    this.messageHandler = handler;
    listenWin.addEventListener('message', handler);
  }

  send(message: EeveeOutboundMessage, transfer?: Transferable[]): void {
    const target = this.customTargetWindow ?? (typeof window !== 'undefined' ? window.parent : undefined);
    if (!target) return;
    if (transfer && transfer.length > 0) target.postMessage(message, this.targetOrigin, transfer);
    else target.postMessage(message, this.targetOrigin);
  }

  disconnect(): void {
    if (this.attachedListenWindow && this.messageHandler) this.attachedListenWindow.removeEventListener('message', this.messageHandler);
    this.attachedListenWindow = null; this.messageHandler = null;
  }
}

export type WebSocketTransportStatus = 'connecting' | 'open' | 'closed' | 'reconnecting';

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

export interface ReconnectingSocketConfig {
  url: string; reconnect?: boolean; initialRetryMs?: number; maxRetryMs?: number;
  WebSocketCtor?: new (url: string) => MinimalWebSocket;
}

export const WS_READY_STATE_OPEN = 1;
const DEFAULT_WS_INITIAL_RETRY_MS = 1000;
const DEFAULT_WS_MAX_RETRY_MS = 30_000;
export const DEFAULT_WS_MAX_QUEUE_SIZE = 50;

export class ReconnectingJsonSocket {
  private readonly url: string;
  private readonly shouldReconnect: boolean;
  private readonly initialRetryMs: number;
  private readonly maxRetryMs: number;
  private readonly webSocketCtor?: new (url: string) => MinimalWebSocket;
  private socket: MinimalWebSocket | null = null;
  private retryAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(
    config: ReconnectingSocketConfig,
    private readonly hooks: {
      canReconnect?: () => boolean;
      onConnecting: () => void; onOpen: () => void; onMessage: (parsed: unknown) => void;
      onReconnecting: () => void; onClosed: () => void;
      onBeforeOpen?: () => void; onSocketDropped?: () => void;
    }
  ) {
    this.url = config.url;
    this.shouldReconnect = config.reconnect !== false;
    this.initialRetryMs = Math.max(0, config.initialRetryMs ?? DEFAULT_WS_INITIAL_RETRY_MS);
    this.maxRetryMs = Math.max(this.initialRetryMs, config.maxRetryMs ?? DEFAULT_WS_MAX_RETRY_MS);
    this.webSocketCtor = config.WebSocketCtor;
  }

  get isOpen(): boolean { return this.socket !== null && this.socket.readyState === WS_READY_STATE_OPEN; }
  get isStopped(): boolean { return this.stopped; }
  resetBackoff(): void { this.retryAttempt = 0; }
  clearTimer(): void { if (this.reconnectTimer !== null) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; } }

  teardown(): void {
    if (!this.socket) return;
    const prev = this.socket;
    this.socket = null;
    prev.onopen = prev.onmessage = prev.onclose = prev.onerror = null;
    try { prev.close(); } catch { /* ignore */ }
  }

  sendJson(payload: unknown): boolean {
    if (!this.isOpen) return false;
    try { this.socket!.send(JSON.stringify(payload)); return true; } catch { return false; }
  }

  start(): void { this.clearTimer(); this.teardown(); this.stopped = false; this.retryAttempt = 0; this.openSocket(false); }
  stop(): void { this.stopped = true; this.clearTimer(); this.teardown(); this.hooks.onClosed(); }

  private scheduleReconnect(): void {
    if (this.stopped || !this.shouldReconnect || (this.hooks.canReconnect && !this.hooks.canReconnect())) {
      this.hooks.onClosed(); return;
    }
    this.clearTimer();
    const delayMs = Math.min(this.maxRetryMs, this.initialRetryMs * 2 ** this.retryAttempt++);
    this.hooks.onReconnecting();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.stopped && (!this.hooks.canReconnect || this.hooks.canReconnect())) this.openSocket(true);
    }, delayMs);
  }

  private openSocket(isReconnect: boolean): void {
    if (this.stopped || (this.hooks.canReconnect && !this.hooks.canReconnect())) return;
    this.clearTimer(); this.hooks.onBeforeOpen?.(); this.teardown();
    const Ctor = this.webSocketCtor ?? (typeof WebSocket !== 'undefined' ? WebSocket : undefined);
    if (!Ctor) { this.hooks.onClosed(); return; }
    if (!isReconnect) this.hooks.onConnecting();
    let ws: MinimalWebSocket;
    try { ws = new Ctor(this.url); } catch { this.scheduleReconnect(); return; }

    this.socket = ws;
    let opened = false;
    const handleOpen = () => { if (opened || this.socket !== ws || this.stopped) return; opened = true; this.hooks.onOpen(); };
    ws.onopen = handleOpen;
    ws.onmessage = (event: { data?: unknown }) => {
      if (this.socket !== ws || this.stopped || !event || typeof event.data !== 'string') return;
      try { this.hooks.onMessage(JSON.parse(event.data)); } catch { /* ignore invalid JSON */ }
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.socket = null;
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      this.hooks.onSocketDropped?.();
      this.scheduleReconnect();
    };
    if (ws.readyState === WS_READY_STATE_OPEN) handleOpen();
  }
}

export function enqueueBounded<T>(queue: T[], item: T, maxSize: number): void {
  if (maxSize <= 0) return;
  while (queue.length >= maxSize) queue.shift();
  queue.push(item);
}

export interface WebSocketTransportOptions extends ReconnectingSocketConfig {
  maxQueueSize?: number;
  onStatusChange?: (status: WebSocketTransportStatus) => void;
}

export class WebSocketTransport implements EeveeTransportAdapter {
  readonly name: string;
  private readonly maxQueueSize: number;
  private readonly onStatusChange?: (status: WebSocketTransportStatus) => void;
  private readonly conn: ReconnectingJsonSocket;
  private onInbound: ((rawMessage: unknown) => void) | null = null;
  private status: WebSocketTransportStatus = 'closed';
  private readonly pendingQueue: EeveeOutboundMessage[] = [];

  constructor(options: WebSocketTransportOptions) {
    this.name = `ws:${options.url}`;
    this.maxQueueSize = Math.max(0, options.maxQueueSize ?? DEFAULT_WS_MAX_QUEUE_SIZE);
    this.onStatusChange = options.onStatusChange;
    this.conn = new ReconnectingJsonSocket(options, {
      onConnecting: () => this.setStatus('connecting'),
      onOpen: () => { this.conn.resetBackoff(); this.setStatus('open'); this.flushQueue(); },
      onMessage: (parsed) => this.onInbound?.(parsed),
      onReconnecting: () => this.setStatus('reconnecting'),
      onClosed: () => this.setStatus('closed'),
    });
  }

  getStatus(): WebSocketTransportStatus { return this.status; }
  private setStatus(next: WebSocketTransportStatus): void { if (this.status !== next) { this.status = next; this.onStatusChange?.(next); } }

  private flushQueue(): void {
    while (this.pendingQueue.length > 0 && this.conn.isOpen) {
      const next = this.pendingQueue.shift()!;
      if (!this.conn.sendJson(next)) { this.pendingQueue.unshift(next); break; }
    }
  }

  connect(onInbound: (rawMessage: unknown) => void): void { this.onInbound = onInbound; this.conn.start(); }

  send(message: EeveeOutboundMessage): void {
    if (this.conn.isStopped) return;
    if (this.conn.isOpen) {
      this.flushQueue();
      if (this.pendingQueue.length === 0 && this.conn.sendJson(message)) return;
    }
    enqueueBounded(this.pendingQueue, message, this.maxQueueSize);
  }

  disconnect(): void { this.onInbound = null; this.pendingQueue.length = 0; this.conn.stop(); }
}
