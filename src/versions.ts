/**
 * Named copies of the project kept in this browser («antes de rehacer el sur»), to go back to.
 * Each one holds the project and the map it was drawn on. A map image is stored once however
 * many versions use it: images are megabytes, projects are small.
 */
import { deleteState, loadState, saveState } from './storage';

const LIST_KEY = 'versions';
const versionKey = (id: string) => `version:${id}`;
const imageKey = (hash: string) => `version-image:${hash}`;

export interface VersionInfo {
  id: string;
  name: string;
  savedAt: number;
  /** Names, routes and regions in it (shown in the list). */
  items: number;
  /** The stored map image it uses, or null for a generated planet. */
  image: string | null;
}

export interface VersionData {
  project: string;
  image: string | null;
  seed: number | null;
}

/** A short fingerprint of an image (equal images share one stored copy). */
export function imageHash(dataUrl: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < dataUrl.length; i++) {
    const c = dataUrl.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) + i;
  }
  return `${dataUrl.length.toString(36)}-${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

export async function listVersions(): Promise<VersionInfo[]> {
  const list = await loadState<VersionInfo[]>(LIST_KEY);
  return Array.isArray(list) ? list : [];
}

export async function saveVersion(name: string, data: VersionData, items: number): Promise<VersionInfo> {
  const list = await listVersions();
  const hash = data.image ? imageHash(data.image) : null;
  if (data.image && hash && !list.some((v) => v.image === hash)) await saveState(imageKey(hash), data.image);
  const info: VersionInfo = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, savedAt: Date.now(), items, image: hash };
  await saveState(versionKey(info.id), { project: data.project, seed: data.seed });
  await saveState(LIST_KEY, [info, ...list]);
  return info;
}

export async function loadVersion(info: VersionInfo): Promise<VersionData> {
  const v = await loadState<{ project: string; seed: number | null }>(versionKey(info.id));
  if (!v) throw new Error('missing version');
  const image = info.image ? await loadState<string>(imageKey(info.image)) : null;
  if (info.image && !image) throw new Error('missing image');
  return { project: v.project, seed: v.seed, image: image ?? null };
}

export async function renameVersion(id: string, name: string): Promise<void> {
  const list = await listVersions();
  await saveState(
    LIST_KEY,
    list.map((v) => (v.id === id ? { ...v, name } : v)),
  );
}

export async function deleteVersion(id: string): Promise<void> {
  const list = await listVersions();
  const gone = list.find((v) => v.id === id);
  const rest = list.filter((v) => v.id !== id);
  await saveState(LIST_KEY, rest);
  await deleteState(versionKey(id));
  // Its map image goes too when no other version uses it.
  if (gone?.image && !rest.some((v) => v.image === gone.image)) await deleteState(imageKey(gone.image));
}
