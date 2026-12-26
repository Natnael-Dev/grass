import { SURVEYS, type Survey } from './survey';

onmessage = ({ data: names }: MessageEvent<(keyof Survey)[]>) => {
  for (const name of names) postMessage({ name, result: SURVEYS[name]() });
};
