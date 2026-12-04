import { describe, expect, it } from 'vitest';
import { FIRST_REMINDER, NEXT_REMINDER, parseBackup, reminderDue } from '../../src/backup';

describe('recordatorio de copia', () => {
  it('a los 50 cambios y luego cada 100', () => {
    const due = Array.from({ length: 400 }, (_, i) => i).filter(reminderDue);
    expect(due).toEqual([FIRST_REMINDER, FIRST_REMINDER + NEXT_REMINDER, FIRST_REMINDER + 2 * NEXT_REMINDER, FIRST_REMINDER + 3 * NEXT_REMINDER]);
  });

  it('lee un estado guardado roto sin fallar', () => {
    expect(parseBackup(undefined)).toEqual({ changes: 0, savedAt: null });
    expect(parseBackup({ changes: -3, savedAt: 'ayer' })).toEqual({ changes: 0, savedAt: null });
    expect(parseBackup({ changes: 12.7, savedAt: 1000 })).toEqual({ changes: 12, savedAt: 1000 });
  });
});
