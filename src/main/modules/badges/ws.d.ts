// Minimal ambient types for the `ws` client (the project doesn't pull in
// @types/ws). Only the surface the gateway uses is declared.
declare module 'ws' {
  import type { IncomingMessage } from 'node:http'

  type RawData = Buffer | ArrayBuffer | Buffer[]

  interface ClientOptions {
    headers?: Record<string, string>
  }

  class WebSocket {
    constructor(address: string, options?: ClientOptions)
    send(data: string | Buffer): void
    close(code?: number, reason?: string): void
    terminate(): void
    on(event: 'message', cb: (data: RawData, isBinary: boolean) => void): this
    on(event: 'open', cb: () => void): this
    on(event: 'close', cb: (code: number, reason: Buffer) => void): this
    on(event: 'error', cb: (err: Error) => void): this
    on(event: 'unexpected-response', cb: (req: unknown, res: IncomingMessage) => void): this
  }

  namespace WebSocket {
    type RawData = Buffer | ArrayBuffer | Buffer[]
  }

  export = WebSocket
}
