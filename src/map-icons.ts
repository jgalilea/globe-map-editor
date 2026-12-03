/**
 * Map symbols drawn next to labels, from Tabler Icons (MIT). Each icon is a set of 24×24
 * stroke paths that the canvas draws with the label's colour and halo.
 */
import type { Marker } from './model';
import i_building from '@tabler/icons/outline/building.svg?raw';
import i_building_community from '@tabler/icons/outline/building-community.svg?raw';
import i_home from '@tabler/icons/outline/home.svg?raw';
import i_building_castle from '@tabler/icons/outline/building-castle.svg?raw';
import i_tower from '@tabler/icons/outline/tower.svg?raw';
import i_building_church from '@tabler/icons/outline/building-church.svg?raw';
import i_anchor from '@tabler/icons/outline/anchor.svg?raw';
import i_building_lighthouse from '@tabler/icons/outline/building-lighthouse.svg?raw';
import i_ship from '@tabler/icons/outline/ship.svg?raw';
import i_building_bridge_2 from '@tabler/icons/outline/building-bridge-2.svg?raw';
import i_building_arch from '@tabler/icons/outline/building-arch.svg?raw';
import i_pyramid from '@tabler/icons/outline/pyramid.svg?raw';
import i_windmill from '@tabler/icons/outline/windmill.svg?raw';
import i_pick from '@tabler/icons/outline/pick.svg?raw';
import i_tent from '@tabler/icons/outline/tent.svg?raw';
import i_trees from '@tabler/icons/outline/trees.svg?raw';
import i_mountain from '@tabler/icons/outline/mountain.svg?raw';
import i_swords from '@tabler/icons/outline/swords.svg?raw';
import i_skull from '@tabler/icons/outline/skull.svg?raw';
import i_flag from '@tabler/icons/outline/flag.svg?raw';
import i_crown from '@tabler/icons/outline/crown.svg?raw';

/** Simple shapes drawn by hand (no icon file). */
export const SHAPE_MARKERS: Array<{ id: Marker; name: string }> = [
  { id: 'none', name: 'Ninguno' },
  { id: 'dot', name: 'Punto' },
  { id: 'star', name: 'Estrella (capital)' },
  { id: 'square', name: 'Cuadrado' },
];

const ICONS: Array<{ id: Marker; name: string; svg: string }> = [
  { id: 'city', name: 'Ciudad', svg: i_building },
  { id: 'village', name: 'Pueblo', svg: i_building_community },
  { id: 'house', name: 'Casa', svg: i_home },
  { id: 'castle', name: 'Castillo', svg: i_building_castle },
  { id: 'tower', name: 'Torre', svg: i_tower },
  { id: 'temple', name: 'Templo', svg: i_building_church },
  { id: 'port', name: 'Puerto', svg: i_anchor },
  { id: 'lighthouse', name: 'Faro', svg: i_building_lighthouse },
  { id: 'ship', name: 'Barco', svg: i_ship },
  { id: 'bridge', name: 'Puente', svg: i_building_bridge_2 },
  { id: 'ruins', name: 'Ruinas', svg: i_building_arch },
  { id: 'pyramid', name: 'Pirámide', svg: i_pyramid },
  { id: 'farm', name: 'Molino / granja', svg: i_windmill },
  { id: 'mine', name: 'Mina', svg: i_pick },
  { id: 'camp', name: 'Campamento', svg: i_tent },
  { id: 'forest', name: 'Bosque', svg: i_trees },
  { id: 'mountain', name: 'Montaña', svg: i_mountain },
  { id: 'battle', name: 'Batalla', svg: i_swords },
  { id: 'danger', name: 'Peligro', svg: i_skull },
  { id: 'flag', name: 'Bandera', svg: i_flag },
  { id: 'crown', name: 'Corona', svg: i_crown },
];

export const ICON_MARKERS: Array<{ id: Marker; name: string }> = ICONS.map(({ id, name }) => ({ id, name }));

/** Every symbol, in menu order. */
export const ALL_MARKERS = [...SHAPE_MARKERS, ...ICON_MARKERS];

/** The `d` of each visible path (skips Tabler's invisible 24×24 bounding box). */
export function svgPaths(svg: string): string[] {
  const out: string[] = [];
  for (const m of svg.matchAll(/<path([^>]*)\/?>/g)) {
    if (/stroke="none"/.test(m[1])) continue;
    const d = /\sd="([^"]+)"/.exec(m[1]);
    if (d) out.push(d[1]);
  }
  return out;
}

const pathCache = new Map<Marker, Path2D[]>();

/** Canvas paths for an icon symbol, or null for the hand-drawn shapes. */
export function iconPaths(id: Marker): Path2D[] | null {
  const def = ICONS.find((i) => i.id === id);
  if (!def) return null;
  let paths = pathCache.get(id);
  if (!paths) {
    paths = svgPaths(def.svg).map((d) => new Path2D(d));
    pathCache.set(id, paths);
  }
  return paths;
}
