import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { readdirSync } from "node:fs";
import net from "node:net";

import { encodeFrame, FrameDecoder, Opcode } from "./rpcFraming";

export class RpcError extends Error {
  constructor(
    public readonly code: number | null,
    message: string
  ) {
    super(message);
  }
}

export interface ReadyInfo {
  rpcVersion: number | null;
  environment: string | null;
  /** global_name, falling back to username. Nothing else from the user object is kept. */
  displayName: string | null;
}

export interface CloseInfo {
  code: number | null;
  message: string;
  /** true when Discord sent a CLOSE frame, false when the pipe just ended */
  fromDiscord: boolean;
}

const PIPE_NAME = /^discord-ipc-\d$/;

/** Lists Discord IPC pipes currently present on this machine (Windows). */
export function listDiscordPipes(): string[] {
  if (process.platform !== "win32") return [];
  try {
    return readdirSync("\\\\.\\pipe\\")
      .filter(n => PIPE_NAME.test(n))
      .sort();
  } catch {
    return [];
  }
}

export const pipePath = (name: string) => `\\\\?\\pipe\\${name}`;

interface Pending {
  resolve(data: unknown): void;
  reject(err: Error): void;
  timer: NodeJS.Timeout;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null;

/**
 * Minimal client for Discord's documented local IPC transport.
 * Emits "close" (CloseInfo) when the connection ends after READY.
 */
export class DiscordIpcClient extends EventEmitter<{ close: [CloseInfo] }> {
  private socket: net.Socket | null = null;
  private decoder = new FrameDecoder();
  private pending = new Map<string, Pending>();
  private ready = false;

  get connected() {
    return this.ready && !!this.socket && !this.socket.destroyed;
  }

  /**
   * Opens the pipe, performs the handshake and resolves only when Discord sends READY.
   * Rejects with RpcError carrying Discord's own close code when Discord refuses the handshake.
   */
  connect(path: string, clientId: string, timeoutMs = 8000): Promise<ReadyInfo> {
    this.destroy();
    this.decoder = new FrameDecoder();

    return new Promise<ReadyInfo>((resolve, reject) => {
      let settled = false;
      const settle = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn();
      };
      const timer = setTimeout(() => {
        settle(() => reject(new RpcError(null, "Discord did not answer the handshake in time")));
        // A newer connect() may own the client by now: only tear down our own socket.
        if (this.socket === socket) this.destroy();
      }, timeoutMs);

      const socket = net.connect(path);
      this.socket = socket;

      socket.on("connect", () => socket.write(encodeFrame(Opcode.Handshake, { v: 1, client_id: clientId })));

      socket.on("data", chunk => {
        let frames;
        try {
          frames = this.decoder.push(chunk);
        } catch (e) {
          settle(() => reject(new RpcError(null, `Malformed data from Discord: ${(e as Error).message}`)));
          this.destroy();
          return;
        }
        for (const frame of frames) {
          if (frame.op === Opcode.Ping) {
            socket.write(encodeFrame(Opcode.Pong, frame.data));
          } else if (frame.op === Opcode.Close) {
            const d = isObj(frame.data) ? frame.data : {};
            const info: CloseInfo = {
              code: typeof d.code === "number" ? d.code : null,
              message: typeof d.message === "string" ? d.message : "Connection closed by Discord",
              fromDiscord: true
            };
            if (!this.ready) settle(() => reject(new RpcError(info.code, info.message)));
            this.finish(info);
          } else if (frame.op === Opcode.Frame && isObj(frame.data)) {
            const d = frame.data;
            if (!this.ready && d.evt === "READY" && d.cmd === "DISPATCH") {
              this.ready = true;
              settle(() => resolve(parseReady(d.data)));
            } else {
              this.handleResponse(d);
            }
          }
        }
      });

      socket.on("error", err => {
        settle(() => reject(new RpcError(null, err.message)));
      });

      socket.on("close", () => {
        settle(() => reject(new RpcError(null, "The pipe closed before Discord sent READY")));
        this.finish({ code: null, message: "Connection to Discord ended", fromDiscord: false });
      });
    });
  }

  /** Sends a command and resolves with Discord's `data`, or rejects with Discord's ERROR code/message. */
  request(cmd: string, args: Obj, timeoutMs = 10000): Promise<unknown> {
    if (!this.connected || !this.socket) return Promise.reject(new RpcError(null, "Not connected to Discord"));
    const nonce = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(nonce);
        reject(new RpcError(null, `Discord did not respond to ${cmd} in time`));
      }, timeoutMs);
      this.pending.set(nonce, { resolve, reject, timer });
      this.socket!.write(encodeFrame(Opcode.Frame, { cmd, args, nonce }));
    });
  }

  private handleResponse(d: Obj) {
    if (typeof d.nonce !== "string") return;
    const p = this.pending.get(d.nonce);
    if (!p) return;
    this.pending.delete(d.nonce);
    clearTimeout(p.timer);
    if (d.evt === "ERROR") {
      const e = isObj(d.data) ? d.data : {};
      p.reject(
        new RpcError(
          typeof e.code === "number" ? e.code : null,
          typeof e.message === "string" ? e.message : "Discord returned an error"
        )
      );
    } else {
      p.resolve(d.data);
    }
  }

  private finish(info: CloseInfo) {
    const wasReady = this.ready;
    this.ready = false;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new RpcError(info.code, info.message));
    }
    this.pending.clear();
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.on("error", () => {});
      this.socket.destroy();
      this.socket = null;
    }
    if (wasReady) this.emit("close", info);
  }

  /** Closes without emitting "close". */
  destroy() {
    this.ready = false;
    this.finish({ code: null, message: "Disconnected", fromDiscord: false });
  }
}

function parseReady(data: unknown): ReadyInfo {
  const d = isObj(data) ? data : {};
  const user = isObj(d.user) ? d.user : {};
  const config = isObj(d.config) ? d.config : {};
  const name =
    typeof user.global_name === "string" && user.global_name
      ? user.global_name
      : typeof user.username === "string"
        ? user.username
        : null;
  return {
    rpcVersion: typeof d.v === "number" ? d.v : null,
    environment: typeof config.environment === "string" ? config.environment : null,
    displayName: name
  };
}

/**
 * Handshake with a deliberately invalid client ID. A genuine Discord RPC server answers with a CLOSE frame
 * (observed: 4000 "Invalid Client ID"), which proves the server parses the protocol, not only that a pipe exists.
 */
export async function probeRpcServer(
  path: string,
  timeoutMs = 4000
): Promise<{ responded: boolean; code: number | null; message: string; ready: boolean }> {
  const client = new DiscordIpcClient();
  try {
    await client.connect(path, "0", timeoutMs);
    client.destroy();
    return { responded: true, code: null, message: "Unexpected READY for an invalid client ID", ready: true };
  } catch (e) {
    const err = e as RpcError;
    return { responded: err.code !== null, code: err.code, message: err.message, ready: false };
  }
}
