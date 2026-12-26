import { clamp } from '../core/math';
import type { Action } from '../player/input';
import { ENTRIES, ENTRY_COUNT } from '../play/journal';
import { byId } from './hud';
import { Toast } from './toast';

export interface PanelHandlers {
  act(action: Action): void;
  lens(zoom: number, blur: boolean): void;
  shutter(): void;
}

/** Everything that opens on request: the menu, the journal, the camera and small messages. */
export class Panels {
  private readonly menu = byId('menu');
  private readonly more = byId<HTMLButtonElement>('more');
  private readonly prompt = byId<HTMLButtonElement>('prompt');
  private readonly toast = new Toast(byId('toast'));
  private readonly journal = byId('journal');
  private readonly camera = byId('camera');
  private readonly zoom = byId<HTMLInputElement>('zoom');
  private readonly blur = byId<HTMLInputElement>('blur');
  private readonly abort = new AbortController();
  private asked = '';
  /** Finer than the slider's steps, so that a trackpad's small moves add up. */
  private level = 0;
  private readonly lens: () => void;

  constructor(on: PanelHandlers) {
    const { signal } = this.abort;
    const listen = (el: HTMLElement, type: string, run: () => void): void =>
      el.addEventListener(type, run, { signal });
    this.more.hidden = false;
    listen(this.more, 'click', () => this.openMenu(this.menu.hidden));
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-act]')) {
      listen(button, 'click', () => {
        on.act(button.dataset.act as Action);
        if (button.closest('#menu')) this.openMenu(false);
        button.blur(); // keep later key presses for walking
      });
    }
    this.lens = () => on.lens(this.level, this.blur.checked);
    listen(this.zoom, 'input', () => {
      this.level = Number(this.zoom.value);
      this.lens();
    });
    listen(this.blur, 'change', this.lens);
    listen(byId('shutter'), 'click', () => on.shutter());
  }

  openMenu(open: boolean): void {
    this.menu.hidden = !open;
    this.more.setAttribute('aria-expanded', String(open));
    if (!open) this.more.blur();
  }

  /** Offers what the E key would do right here, or nothing. */
  offer(text: string): void {
    if (text === this.asked) return;
    this.asked = text;
    this.prompt.hidden = !text;
    const key = document.createElement('kbd');
    key.textContent = 'E';
    this.prompt.replaceChildren(key, text);
  }

  say(text: string): void {
    this.toast.say(text);
  }

  /** A message that can wait: it never cuts another one short. */
  note(text: string): void {
    this.toast.note(text);
  }

  holding(flowers: number): void {
    byId('drop').hidden = flowers === 0;
  }

  get reading(): boolean {
    return !this.journal.hidden;
  }

  read(found: ReadonlySet<string> | null): void {
    this.journal.hidden = !found;
    if (!found) return;
    byId('tally').textContent = `${found.size} of ${ENTRY_COUNT}`;
    byId('pages').replaceChildren(
      ...ENTRIES.map(({ title, entries }) => {
        const part = document.createElement('div');
        const h = document.createElement('h3');
        h.textContent = title;
        const list = document.createElement('ul');
        for (const e of entries) {
          const item = document.createElement('li');
          const known = found.has(e.id);
          item.className = known ? 'found' : '';
          const name = document.createElement('b');
          name.textContent = known ? e.name : 'Not found yet';
          const text = document.createElement('span');
          text.textContent = known ? e.note : e.hint;
          item.append(name, text);
          list.append(item);
        }
        part.append(h, list);
        return part;
      }),
    );
    byId('pages').focus({ preventScroll: true });
  }

  /** Clears the screen for a photo and brings up the camera controls. */
  shoot(on: boolean): void {
    this.camera.hidden = !on;
    document.body.classList.toggle('shooting', on);
    this.level = 0;
    this.zoom.value = '0';
  }

  zoomBy(by: number): void {
    this.level = clamp(this.level + by, 0, 1);
    this.zoom.value = String(this.level);
    this.lens();
  }

  dispose(): void {
    this.toast.dispose();
    this.abort.abort();
  }
}
