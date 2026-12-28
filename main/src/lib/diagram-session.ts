// Per-editor save queue: keep the opened record and its revision independent
// of filtering, selection, or a later editor session.
export type DiagramWrite = (id: string, data: { xml: string; updatedAt?: string }) => Promise<{ updatedAt?: string }>;
export class DiagramSaveSession {
  readonly id: string;
  revision: string | undefined;
  latestXml: string;
  savedXml: string;
  private queuedXml: string;
  private tail: Promise<void> = Promise.resolve();
  pending = 0;
  error: string | null = null;

  constructor(id: string, xml: string, revision?: string) {
    this.id = id;
    this.latestXml = this.savedXml = this.queuedXml = xml;
    this.revision = revision;
  }

  enqueue(xml: string, write: DiagramWrite, notify: () => void) {
    this.latestXml = xml;
    if (this.error || xml === this.queuedXml) return;
    this.queuedXml = xml;
    this.pending++;
    this.tail = this.tail.then(async () => {
      try {
        if (this.error) return;
        if (!this.revision) throw new Error("Diagram revision is missing; reopen before editing.");
        const result = await write(this.id, { xml, updatedAt: this.revision });
        if (!result.updatedAt) throw new Error("Save response has no diagram revision; reopen before editing.");
        this.revision = result.updatedAt;
        this.savedXml = xml;
      } catch (error) {
        this.error = error instanceof Error ? error.message : "Diagram save failed";
      } finally {
        this.pending--;
        notify();
      }
    });
    notify();
  }

  async drain() {
    // New messages can enqueue while a request is in flight.
    let current: Promise<void>;
    do { current = this.tail; await current; } while (current !== this.tail);
    if (this.error) throw new Error(this.error);
  }
}

export function isSnapshotResponse(msg: { event?: string; format?: string; xml?: unknown; message?: { requestId?: string } }, requestId: string): msg is typeof msg & { xml: string } {
  return msg.event === "export" && msg.format === "xml" && msg.message?.requestId === requestId && typeof msg.xml === "string" && /<(?:mxfile|mxGraphModel)[\s>]/.test(msg.xml);
}
