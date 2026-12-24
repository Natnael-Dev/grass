import type { StickView } from '../player/input';

export const byId = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

const KNOB_TRAVEL = 44;

/** The few things on top of the picture: FPS pill, sound button, one hint, a touch stick. */
export class Hud implements StickView {
  private readonly fps = byId('fps');
  private readonly sound = byId<HTMLButtonElement>('sound');
  private readonly hint = byId('hint');
  private readonly stick = byId('stick');
  private readonly knob = byId('knob');
  private readonly cover = byId('cover');
  private frames = 0;
  private since = 0;

  constructor(onSound: () => void) {
    this.sound.onclick = () => {
      onSound();
      this.sound.blur(); // keep later key presses for walking
    };
  }

  ready(touch: boolean): void {
    this.cover.classList.add('gone');
    this.fps.hidden = false;
    this.sound.hidden = false;
    this.hint.textContent = touch
      ? 'Left thumb walks, right thumb looks. Double-tap to crouch. More in the menu.'
      : 'Click to look around. WASD to walk, Shift to run, C to crouch. More in the menu, top right.';
    this.hint.classList.add('shown');
  }

  hideHint(): void {
    this.hint.classList.remove('shown');
  }

  fail(message: string, canReload: boolean): void {
    this.cover.classList.remove('gone');
    this.cover.classList.add('failed');
    byId('cover-text').textContent = message;
    const reload = byId<HTMLButtonElement>('reload');
    reload.hidden = !canReload;
    reload.onclick = () => location.reload();
  }

  recovered(): void {
    this.cover.classList.add('gone');
    this.cover.classList.remove('failed');
  }

  setMuted(muted: boolean): void {
    this.sound.setAttribute('aria-pressed', String(!muted));
    this.sound.classList.toggle('muted', muted);
  }

  toggleFps(): void {
    this.fps.classList.toggle('off');
  }

  countFrame(dt: number): void {
    this.frames++;
    this.since += dt;
    if (this.since < 0.5) return;
    this.fps.textContent = `${Math.round(this.frames / this.since)} FPS`;
    this.frames = 0;
    this.since = 0;
  }

  show(x: number, y: number): void {
    this.stick.style.translate = `${x}px ${y}px`;
    this.knob.style.translate = '0 0';
    this.stick.classList.add('shown');
  }

  move(dx: number, dy: number): void {
    const k = Math.min(1, KNOB_TRAVEL / (Math.hypot(dx, dy) || 1));
    this.knob.style.translate = `${dx * k}px ${dy * k}px`;
  }

  hide(): void {
    this.stick.classList.remove('shown');
  }
}
