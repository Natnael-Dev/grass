const KEY = 'grass:journal';

export interface Entry {
  id: string;
  name: string;
  /** Where to look, shown until it has been found. */
  hint: string;
  note: string;
}

export const ENTRIES: readonly { title: string; entries: readonly Entry[] }[] = [
  {
    title: 'Plants',
    entries: [
      {
        id: 'poppy',
        name: 'Poppy',
        hint: 'Red, beside the first bend',
        note: 'Paper-thin petals that glow against the sun.',
      },
      {
        id: 'daisy',
        name: 'Daisy',
        hint: 'White drifts in the grass',
        note: 'Every petal is a flower of its own.',
      },
      {
        id: 'cornflower',
        name: 'Cornflower',
        hint: 'A blue that stands out',
        note: 'Once grew in every field of wheat.',
      },
      {
        id: 'buttercup',
        name: 'Buttercup',
        hint: 'Small and very yellow',
        note: 'Its petals shine like varnish.',
      },
      {
        id: 'dandelion',
        name: 'Dandelion clock',
        hint: 'A pale globe on a stem',
        note: 'Walk through it and see where the wind goes.',
      },
      {
        id: 'clover',
        name: 'Clover',
        hint: 'Low, among the blades',
        note: 'Three leaves. Keep looking for four.',
      },
      {
        id: 'seedgrass',
        name: 'Seed grass',
        hint: 'Taller than the rest',
        note: 'The first to bow when a gust arrives.',
      },
      {
        id: 'fern',
        name: 'Fern',
        hint: 'In the shade of trees',
        note: 'Older than flowers by two hundred million years.',
      },
      {
        id: 'mushroom',
        name: 'Mushrooms',
        hint: 'Close to the trunks',
        note: 'Look, but leave these ones alone.',
      },
      {
        id: 'reeds',
        name: 'Cattails',
        hint: 'Where the ground is wet',
        note: 'The brown part holds thousands of seeds.',
      },
      { id: 'lily', name: 'Water lily', hint: 'Floating', note: 'A dry seat for a small frog.' },
    ],
  },
  {
    title: 'Animals',
    entries: [
      {
        id: 'butterfly',
        name: 'Butterfly',
        hint: 'Follow the flowers',
        note: 'Lie still and one may come to you.',
      },
      {
        id: 'bee',
        name: 'Bumblebee',
        hint: 'You will hear it first',
        note: 'Too busy to mind you.',
      },
      {
        id: 'grasshopper',
        name: 'Grasshopper',
        hint: 'Walk through deep grass',
        note: 'Gone before you see where it sat.',
      },
      {
        id: 'flock',
        name: 'Finches',
        hint: 'They hide in the open field',
        note: 'All of them decide at the same moment.',
      },
      {
        id: 'frog',
        name: 'Frog',
        hint: 'Sits at the edge of the pond',
        note: 'Listen for the splash.',
      },
      { id: 'dragonfly', name: 'Dragonfly', hint: 'Above the water', note: 'Can fly backwards.' },
      {
        id: 'rabbit',
        name: 'Rabbit',
        hint: 'Go slowly',
        note: 'Crouch, and it lets you come closer.',
      },
      {
        id: 'deer',
        name: 'Deer',
        hint: 'Far from the path, to the west',
        note: 'It noticed you long before you noticed it.',
      },
      {
        id: 'firefly',
        name: 'Fireflies',
        hint: 'Wait for the night',
        note: 'Each kind blinks in its own rhythm.',
      },
    ],
  },
  {
    title: 'Moments',
    entries: [
      {
        id: 'clouds',
        name: 'Watching clouds',
        hint: 'Lie down for a while',
        note: 'They were moving all along.',
      },
      {
        id: 'swing',
        name: 'The swing',
        hint: 'Under the first big tree',
        note: 'Lean into it and go higher.',
      },
      {
        id: 'bench',
        name: 'The hilltop bench',
        hint: 'The best view has a seat',
        note: 'Somebody carried it all the way up.',
      },
      {
        id: 'bridge',
        name: 'The little bridge',
        hint: 'Follow the path to the water',
        note: 'Look down at the sky.',
      },
      {
        id: 'kite',
        name: 'Flying a kite',
        hint: 'You have one with you',
        note: 'It shows the gusts before you feel them.',
      },
      {
        id: 'seeds',
        name: 'Seeds on the wind',
        hint: 'Find a dandelion clock',
        note: 'Next year there will be more.',
      },
      {
        id: 'mist',
        name: 'Morning mist',
        hint: 'Come at another time of day',
        note: 'The hills go missing one by one.',
      },
      {
        id: 'rainbow',
        name: 'Rainbow',
        hint: 'After rain, with the sun behind you',
        note: 'Always opposite the sun. It moves when you do.',
      },
    ],
  },
];

const byId = new Map(ENTRIES.flatMap((g) => g.entries).map((e) => [e.id, e]));
export const ENTRY_COUNT = byId.size;

/** Remembers what the visitor has come across. No score, no timer, only a list that fills in. */
export class Journal {
  readonly found: Set<string>;

  constructor(private readonly onFind: (entry: Entry) => void) {
    this.found = new Set(this.load().filter((id) => byId.has(id)));
  }

  note(id: string): void {
    if (this.found.has(id)) return;
    const entry = byId.get(id);
    if (!entry) return;
    this.found.add(id);
    try {
      localStorage.setItem(KEY, JSON.stringify([...this.found]));
    } catch {
      // Private mode: the journal just lasts for this visit.
    }
    this.onFind(entry);
  }

  private load(): string[] {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      return Array.isArray(saved) ? saved.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  }
}
