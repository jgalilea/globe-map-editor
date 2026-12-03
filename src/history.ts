/** Snapshot-based undo/redo. Snapshots are opaque strings (serialised state). */
export class History {
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private current: string;

  constructor(initial: string, private limit = 200) {
    this.current = initial;
  }

  /** Records a new state. Returns false when it equals the current one. */
  push(state: string): boolean {
    if (state === this.current) return false;
    this.undoStack.push(this.current);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.current = state;
    this.redoStack = [];
    return true;
  }

  undo(): string | null {
    const prev = this.undoStack.pop();
    if (prev === undefined) return null;
    this.redoStack.push(this.current);
    this.current = prev;
    return prev;
  }

  redo(): string | null {
    const next = this.redoStack.pop();
    if (next === undefined) return null;
    this.undoStack.push(this.current);
    this.current = next;
    return next;
  }

  reset(state: string): void {
    this.undoStack = [];
    this.redoStack = [];
    this.current = state;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
}
