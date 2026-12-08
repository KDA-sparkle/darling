/**
 * Discord local RPC framing, as documented at https://docs.discord.com/developers/topics/rpc :
 * each message is [opcode u32][length u32][JSON body]. Little-endian, as observed from the
 * documentation's example bytes and verified against a running Discord client.
 */

export const Opcode = {
  Handshake: 0,
  Frame: 1,
  Close: 2,
  Ping: 3,
  Pong: 4
} as const;
export type Opcode = (typeof Opcode)[keyof typeof Opcode];

export interface Frame {
  op: number;
  data: unknown;
}

/** Defensive upper bound for a single incoming frame. */
export const MAX_FRAME_BYTES = 1024 * 1024;

export function encodeFrame(op: Opcode, payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const header = Buffer.alloc(8);
  header.writeUInt32LE(op, 0);
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

export class FrameError extends Error {}

/** Accumulates socket chunks and yields complete frames. */
export class FrameDecoder {
  private buffer: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): Frame[] {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    const frames: Frame[] = [];

    while (this.buffer.length >= 8) {
      const op = this.buffer.readUInt32LE(0);
      const length = this.buffer.readUInt32LE(4);
      if (length > MAX_FRAME_BYTES) throw new FrameError(`Frame too large (${length} bytes)`);
      if (op > Opcode.Pong) throw new FrameError(`Unknown opcode ${op}`);
      if (this.buffer.length < 8 + length) break;

      const body = this.buffer.subarray(8, 8 + length).toString("utf8");
      this.buffer = this.buffer.subarray(8 + length);
      let data: unknown;
      try {
        data = JSON.parse(body);
      } catch {
        throw new FrameError("Frame body is not valid JSON");
      }
      frames.push({ op, data });
    }
    return frames;
  }
}
