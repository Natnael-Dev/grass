const SHOW_MS = 3600;

type ToastElement = {
  textContent: string | null;
  classList: { add(name: string): void; remove(name: string): void };
};

/**
 * One line of text at a time. Answers to something the visitor did show at once;
 * notes (journal finds) wait their turn, so neither wipes the other out.
 */
export class Toast {
  private readonly queue: string[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly el: ToastElement) {}

  say(text: string): void {
    this.show(text);
  }

  note(text: string): void {
    if (this.timer === undefined) this.show(text);
    else this.queue.push(text);
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.queue.length = 0;
  }

  private show(text: string): void {
    this.el.textContent = text;
    this.el.classList.add('shown');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const next = this.queue.shift();
      if (next === undefined) this.el.classList.remove('shown');
      else this.show(next);
    }, SHOW_MS);
  }
}
