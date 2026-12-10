/** The last few errors of this visit, for problem reports (message only, newest last). */
export class RecentErrors {
  private list: string[] = [];
  constructor(private readonly keep = 5) {}

  add(e: unknown): void {
    const text = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    this.list = [...this.list, text.slice(0, 200)].slice(-this.keep);
  }

  get all(): readonly string[] {
    return this.list;
  }

  /** Records uncaught errors and rejected promises of the page. */
  listen(target: Pick<Window, 'addEventListener'>): void {
    target.addEventListener('error', (e) => this.add((e as ErrorEvent).error ?? (e as ErrorEvent).message));
    target.addEventListener('unhandledrejection', (e) => this.add((e as PromiseRejectionEvent).reason));
  }
}
