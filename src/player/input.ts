import { clamp } from '../core/math';
import type { Intent } from './player';

const MOUSE_SPEED = 0.0021;
const TOUCH_SPEED = 0.0052;
const STICK_RADIUS = 56;
const DOUBLE_TAP_MS = 320;

export interface StickView {
  show(x: number, y: number): void;
  move(dx: number, dy: number): void;
  hide(): void;
}

export type Action =
  | 'use'
  | 'lie'
  | 'time'
  | 'rain'
  | 'kite'
  | 'photo'
  | 'journal'
  | 'drop'
  | 'close'
  | 'mute'
  | 'fps';

const ACTION_KEYS: Record<string, Action> = {
  KeyE: 'use',
  KeyX: 'lie',
  KeyT: 'time',
  KeyR: 'rain',
  KeyK: 'kite',
  KeyP: 'photo',
  KeyJ: 'journal',
  KeyQ: 'drop',
  KeyM: 'mute',
  KeyF: 'fps',
  Escape: 'close',
};

export interface InputHandlers {
  look(yaw: number, pitch: number): void;
  /** The visitor walked, looked or crouched on purpose. */
  engage(): void;
  act(action: Action): void;
  /** Mouse wheel, positive toward the visitor. */
  zoom(by: number): void;
  /** False while something on screen needs the cursor. */
  canLock(): boolean;
}

const MOVE_KEYS: Record<string, readonly [number, number]> = {
  KeyW: [1, 0],
  ArrowUp: [1, 0],
  KeyS: [-1, 0],
  ArrowDown: [-1, 0],
  KeyA: [0, -1],
  ArrowLeft: [0, -1],
  KeyD: [0, 1],
  ArrowRight: [0, 1],
};

/** Mouse, keyboard and touch, turned into one Intent. */
export class Input {
  readonly intent: Intent = { forward: 0, strafe: 0, run: false, crouch: false };
  private readonly held = new Set<string>();
  private readonly abort = new AbortController();
  private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  private gaze: { id: number; x: number; y: number; travel: number } | null = null;
  private lastTap = -Infinity;

  constructor(
    private readonly surface: HTMLElement,
    private readonly stickView: StickView,
    private readonly on: InputHandlers,
  ) {
    const { signal } = this.abort;
    window.addEventListener('keydown', this.keyDown, { signal });
    window.addEventListener('keyup', this.keyUp, { signal });
    window.addEventListener('blur', this.release, { signal });
    surface.addEventListener('pointerdown', this.pointerDown, { signal });
    surface.addEventListener('pointermove', this.pointerMove, { signal });
    surface.addEventListener('pointerup', this.pointerUp, { signal });
    surface.addEventListener('pointercancel', this.pointerUp, { signal });
    surface.addEventListener('wheel', (e) => this.on.zoom(e.deltaY), { signal, passive: true });
    surface.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
  }

  dispose(): void {
    this.abort.abort();
    this.release();
    if (document.pointerLockElement === this.surface) document.exitPointerLock();
  }

  private refresh(): void {
    let forward = 0;
    let strafe = 0;
    for (const code of this.held) {
      const move = MOVE_KEYS[code];
      if (move) {
        forward += move[0];
        strafe += move[1];
      }
    }
    if (this.stick) {
      forward -= this.stick.dy / STICK_RADIUS;
      strafe += this.stick.dx / STICK_RADIUS;
    }
    this.intent.forward = clamp(forward, -1, 1);
    this.intent.strafe = clamp(strafe, -1, 1);
    // Pushing the stick past its rim breaks into a run.
    const push = this.stick ? Math.hypot(this.stick.dx, this.stick.dy) : 0;
    this.intent.run =
      this.held.has('ShiftLeft') || this.held.has('ShiftRight') || push > STICK_RADIUS * 1.5;
  }

  private readonly release = (): void => {
    this.held.clear();
    this.stick = null;
    this.gaze = null;
    this.stickView.hide();
    this.refresh();
  };

  private readonly keyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; // leave browser shortcuts alone
    if (e.code in MOVE_KEYS || e.code.startsWith('Shift')) {
      // A focused slider needs its own arrow keys.
      if ((e.target as Element | null)?.tagName === 'INPUT') return;
      // So does the open journal, to scroll.
      if (e.code.startsWith('Arrow') && (e.target as Element | null)?.id === 'pages') return;
      if (e.code.startsWith('Arrow')) e.preventDefault();
      this.held.add(e.code);
      this.refresh();
      if (e.code in MOVE_KEYS) this.on.engage();
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyC') this.toggleCrouch();
    const action = ACTION_KEYS[e.code];
    if (action) this.on.act(action);
  };

  private readonly keyUp = (e: KeyboardEvent): void => {
    // While Command is down, macOS never reports other keys being let go.
    if (e.code.startsWith('Meta')) this.held.clear();
    this.held.delete(e.code);
    this.refresh();
  };

  private toggleCrouch(): void {
    this.intent.crouch = !this.intent.crouch;
    this.on.engage();
  }

  private readonly pointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (document.pointerLockElement !== this.surface) this.surface.setPointerCapture(e.pointerId);
    if (e.pointerType !== 'mouse' && e.clientX < window.innerWidth / 2 && !this.stick) {
      this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
      this.stickView.show(e.clientX, e.clientY);
      this.on.engage();
    } else if (!this.gaze) {
      this.gaze = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0 };
    }
  };

  private readonly pointerMove = (e: PointerEvent): void => {
    if (document.pointerLockElement === this.surface) {
      if (e.movementX || e.movementY) {
        this.on.look(-e.movementX * MOUSE_SPEED, -e.movementY * MOUSE_SPEED);
      }
      return;
    }
    if (this.stick?.id === e.pointerId) {
      this.stick.dx = e.clientX - this.stick.x;
      this.stick.dy = e.clientY - this.stick.y;
      this.stickView.move(this.stick.dx, this.stick.dy);
      this.refresh();
    } else if (this.gaze?.id === e.pointerId) {
      const dx = e.clientX - this.gaze.x;
      const dy = e.clientY - this.gaze.y;
      this.gaze.x = e.clientX;
      this.gaze.y = e.clientY;
      this.gaze.travel += Math.abs(dx) + Math.abs(dy);
      if (this.gaze.travel < 4) return;
      // A held mouse pulls the view, as on a map. A thumb steers it, as on a stick.
      const speed = e.pointerType === 'mouse' ? MOUSE_SPEED * 1.6 : -TOUCH_SPEED;
      this.on.look(dx * speed, dy * speed);
      this.on.engage();
    }
  };

  private readonly pointerUp = (e: PointerEvent): void => {
    if (this.stick?.id === e.pointerId) {
      this.stick = null;
      this.stickView.hide();
      this.refresh();
      return;
    }
    if (this.gaze?.id !== e.pointerId) return;
    const tapped = this.gaze.travel < 6 && e.type === 'pointerup';
    this.gaze = null;
    if (!tapped) return;
    if (e.pointerType === 'mouse') {
      if (document.pointerLockElement === this.surface || !this.on.canLock()) return;
      this.on.engage();
      // Refusal is fine: dragging still works.
      Promise.resolve(this.surface.requestPointerLock()).catch(() => undefined);
    } else {
      if (e.timeStamp - this.lastTap < DOUBLE_TAP_MS) this.toggleCrouch();
      this.lastTap = e.timeStamp;
    }
  };
}
