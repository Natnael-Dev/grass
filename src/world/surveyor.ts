import { SURVEYS, type Survey } from './survey';

/**
 * Starts the named surveys on another thread, in that order, and returns how to collect them.
 * Where no worker will run, collecting one works it out on the spot.
 */
export function startSurveys(
  names: (keyof Survey)[],
): <K extends keyof Survey>(name: K) => Promise<Survey[K]> {
  const done: Partial<Survey> = {};
  let failed = false;
  let wake = (): void => undefined;
  let left = names.length;
  try {
    const worker = new Worker(new URL('./survey.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<{ name: keyof Survey; result: never }>) => {
      done[data.name] = data.result;
      if (--left === 0) worker.terminate();
      wake();
    };
    worker.onerror = (event) => {
      event.preventDefault();
      failed = true;
      worker.terminate();
      wake();
    };
    worker.postMessage(names);
  } catch {
    failed = true;
  }
  return async <K extends keyof Survey>(name: K): Promise<Survey[K]> => {
    while (!done[name] && !failed) await new Promise<void>((resolve) => (wake = resolve));
    return done[name] ?? SURVEYS[name]();
  };
}
