/**
 * The session saved in this browser (IndexedDB) shortly after each change, and read back when
 * the page opens. The map image is stored apart and only rewritten when it changes: it can be
 * many megabytes, the rest is small.
 */
import type { BackupState } from './backup';
import type { GifOptions } from './gif';
import { t } from './i18n';
import { loadState, saveState } from './storage';
import type { GlobeSettings } from './views/globe';
import type { WandOptions } from './wand';

const STATE_KEY = 'autosave';
const IMAGE_KEY = 'autosave-image';
/** Changes that come close together are saved once. */
const DELAY_MS = 300;

/** Everything but the map image. */
export interface Session {
  version: 1;
  project: string;
  globe: GlobeSettings;
  gif: GifOptions;
  wand: WandOptions;
  snap?: boolean;
  backup?: BackupState;
  lonShift: number;
  view: 'flat' | 'globe';
  savedAt: number;
}

/** The map image: uploaded (a data URL) or a generated planet (its seed). */
export interface SessionImage {
  image: string | null;
  seed: number | null;
}

export class Autosave {
  private timer = 0;
  private imageDirty = true;
  private warned = false;
  /** Resolves when the pending save has been written (tests wait for it). */
  saved: Promise<void> = Promise.resolve();

  constructor(
    private readonly collect: () => { session: Session; image: SessionImage },
    private readonly onError: (message: string) => void,
  ) {}

  /** Saves shortly. `image`: the map image changed too. */
  schedule(image = false): void {
    if (image) this.imageDirty = true;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => (this.saved = this.saveNow()), DELAY_MS);
  }

  /** Forgets a pending save (the state is about to be replaced). */
  cancel(): void {
    clearTimeout(this.timer);
  }

  /** The image now saved is the one on screen (it was just read back). */
  imageSaved(): void {
    this.imageDirty = false;
  }

  async saveNow(): Promise<void> {
    clearTimeout(this.timer);
    const { session, image } = this.collect();
    try {
      if (this.imageDirty) {
        await saveState(IMAGE_KEY, image);
        this.imageDirty = false;
      }
      await saveState(STATE_KEY, session);
    } catch (err) {
      // Said once: it would repeat on every change.
      if (!this.warned) {
        this.warned = true;
        this.onError(t('No se pudo guardar automáticamente en el navegador ({0}). Usa «Archivo → Guardar proyecto» para no perder el trabajo.', (err as Error).message));
      }
    }
  }

  /** The last saved session, or null if there is none (or it cannot be read). */
  async load(): Promise<{ session: Session; image: SessionImage } | null> {
    try {
      const [session, image] = await Promise.all([loadState<Session>(STATE_KEY), loadState<SessionImage>(IMAGE_KEY)]);
      return session && image ? { session, image } : null;
    } catch {
      return null;
    }
  }
}
