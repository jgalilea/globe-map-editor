/**
 * Everything lives in this browser, which may clear it (low disk space, "clear browsing data",
 * Safari after some days without a visit). This module asks the browser to keep it, says so
 * clearly once, and reminds the user to download the project after a lot of work without a copy.
 */
import { t } from './i18n';
import type { Tips } from './tips';

/** Changes without a downloaded copy before the first reminder, and between later ones. */
export const FIRST_REMINDER = 50;
export const NEXT_REMINDER = 100;
/** The "it is all in this browser" notice was shown (a fact about the browser, not a project). */
const TOLD_KEY = 'globe-map-editor-storage-told';

/** Kept with the autosave. */
export interface BackupState {
  /** Changes since the project was last downloaded (or opened from a file). */
  changes: number;
  /** When it was last downloaded, or null. */
  savedAt: number | null;
}

export function defaultBackup(): BackupState {
  return { changes: 0, savedAt: null };
}

export function parseBackup(raw: unknown): BackupState {
  const b = (raw ?? {}) as Partial<BackupState>;
  return {
    changes: Number.isFinite(b.changes) ? Math.max(0, Math.floor(b.changes!)) : 0,
    savedAt: Number.isFinite(b.savedAt) ? b.savedAt! : null,
  };
}

/** True when this many changes without a copy deserve a reminder. */
export function reminderDue(changes: number): boolean {
  return changes === FIRST_REMINDER || (changes > FIRST_REMINDER && (changes - FIRST_REMINDER) % NEXT_REMINDER === 0);
}

function told(): boolean {
  try {
    return globalThis.localStorage?.getItem(TOLD_KEY) === '1';
  } catch {
    return false;
  }
}

function setTold(): void {
  try {
    globalThis.localStorage?.setItem(TOLD_KEY, '1');
  } catch {
    // Blocked storage: the notice may show again, which is no harm.
  }
}

export class Backup {
  state = defaultBackup();
  private asked = false;

  constructor(
    private tips: Tips,
    private saveProject: () => void,
  ) {}

  /** A change was made (called on every commit). */
  changed(): void {
    this.state.changes++;
    this.askToKeep();
    const save = { label: t('Guardar proyecto ahora'), run: () => this.saveProject() };
    if (!told()) {
      setTold();
      this.tips.notice('storage', t('Tu mapa se guarda solo en este navegador. Para no perderlo, descarga una copia de vez en cuando con Archivo → Guardar proyecto (Ctrl+S).'), save);
    } else if (reminderDue(this.state.changes)) {
      this.tips.notice('backup', t('Llevas {0} cambios sin descargar una copia del proyecto. Todo está solo en este navegador: guárdalo en un archivo para no perderlo.', this.state.changes), save);
    }
  }

  /** The project was downloaded, or opened from a file: there is a copy outside the browser. */
  saved(): void {
    this.state.changes = 0;
    this.state.savedAt = Date.now();
  }

  /**
   * Asks the browser not to clear this site's data when it needs space (once a visit, after the
   * first real change). Chrome and Edge decide by themselves; Firefox may ask the user.
   */
  private askToKeep(): void {
    if (this.asked) return;
    this.asked = true;
    const storage = navigator.storage;
    if (!storage?.persist) return;
    void storage
      .persisted()
      .then((yes) => yes || storage.persist())
      .catch(() => false);
  }
}
