import type { Ball } from "../types.ts";

export interface PublishedBall {
  ball: Ball;
  publishedAt?: number;
}

export class DeliveryStream {
  private readonly pending = new Map<number, PublishedBall>();
  private replaying = true;

  constructor(
    private cursor: number,
    private readonly send: (entry: PublishedBall) => void,
    readonly closeForBacklog: () => void = () => {},
  ) {}

  get isLive() {
    return !this.replaying;
  }

  get lastSeq() {
    return this.cursor;
  }

  get bufferedCount() {
    return this.pending.size;
  }

  publish(entry: PublishedBall) {
    if (entry.ball.seq <= this.cursor) return;
    this.pending.set(entry.ball.seq, entry);
    if (!this.replaying) this.drain();
  }

  finishReplay(rows: readonly Ball[], ready: () => void) {
    for (const ball of rows) {
      if (ball.seq <= this.cursor) continue;
      this.pending.delete(ball.seq);
      this.emit({ ball });
    }
    this.drain();
    this.replaying = false;
    ready();
  }

  private drain() {
    // Concurrent COMMIT responses can reach JS out of order across pool connections.
    for (let entry = this.pending.get(this.cursor + 1); entry; entry = this.pending.get(this.cursor + 1)) {
      this.pending.delete(entry.ball.seq);
      this.emit(entry);
    }
  }

  private emit(entry: PublishedBall) {
    this.send(entry);
    this.cursor = entry.ball.seq;
  }
}
