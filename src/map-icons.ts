/**
 * Map symbols drawn next to labels, grouped by theme. The icons come from Tabler Icons (MIT):
 * 24×24 stroke paths that the canvas draws with the label's colour and halo.
 */
import { t } from './i18n';
import type { Marker } from './model';
import i_alien from '@tabler/icons/outline/alien.svg?raw';
import i_anchor from '@tabler/icons/outline/anchor.svg?raw';
import i_antenna from '@tabler/icons/outline/antenna.svg?raw';
import i_atom from '@tabler/icons/outline/atom.svg?raw';
import i_building from '@tabler/icons/outline/building.svg?raw';
import i_building_arch from '@tabler/icons/outline/building-arch.svg?raw';
import i_building_bank from '@tabler/icons/outline/building-bank.svg?raw';
import i_building_bridge_2 from '@tabler/icons/outline/building-bridge-2.svg?raw';
import i_building_castle from '@tabler/icons/outline/building-castle.svg?raw';
import i_building_church from '@tabler/icons/outline/building-church.svg?raw';
import i_building_community from '@tabler/icons/outline/building-community.svg?raw';
import i_building_factory_2 from '@tabler/icons/outline/building-factory-2.svg?raw';
import i_building_hospital from '@tabler/icons/outline/building-hospital.svg?raw';
import i_building_lighthouse from '@tabler/icons/outline/building-lighthouse.svg?raw';
import i_building_monument from '@tabler/icons/outline/building-monument.svg?raw';
import i_building_skyscraper from '@tabler/icons/outline/building-skyscraper.svg?raw';
import i_building_stadium from '@tabler/icons/outline/building-stadium.svg?raw';
import i_building_store from '@tabler/icons/outline/building-store.svg?raw';
import i_cactus from '@tabler/icons/outline/cactus.svg?raw';
import i_campfire from '@tabler/icons/outline/campfire.svg?raw';
import i_car from '@tabler/icons/outline/car.svg?raw';
import i_compass from '@tabler/icons/outline/compass.svg?raw';
import i_crown from '@tabler/icons/outline/crown.svg?raw';
import i_diamond from '@tabler/icons/outline/diamond.svg?raw';
import i_door from '@tabler/icons/outline/door.svg?raw';
import i_dragon from '@tabler/icons/outline/dragon.svg?raw';
import i_droplet from '@tabler/icons/outline/droplet.svg?raw';
import i_fish from '@tabler/icons/outline/fish.svg?raw';
import i_flag from '@tabler/icons/outline/flag.svg?raw';
import i_flame from '@tabler/icons/outline/flame.svg?raw';
import i_flask_2 from '@tabler/icons/outline/flask-2.svg?raw';
import i_galaxy from '@tabler/icons/outline/galaxy.svg?raw';
import i_gas_station from '@tabler/icons/outline/gas-station.svg?raw';
import i_home from '@tabler/icons/outline/home.svg?raw';
import i_horse from '@tabler/icons/outline/horse.svg?raw';
import i_key from '@tabler/icons/outline/key.svg?raw';
import i_map_pin from '@tabler/icons/outline/map-pin.svg?raw';
import i_meteor from '@tabler/icons/outline/meteor.svg?raw';
import i_mountain from '@tabler/icons/outline/mountain.svg?raw';
import i_mushroom from '@tabler/icons/outline/mushroom.svg?raw';
import i_paw from '@tabler/icons/outline/paw.svg?raw';
import i_pick from '@tabler/icons/outline/pick.svg?raw';
import i_plane from '@tabler/icons/outline/plane.svg?raw';
import i_planet from '@tabler/icons/outline/planet.svg?raw';
import i_pyramid from '@tabler/icons/outline/pyramid.svg?raw';
import i_radar_2 from '@tabler/icons/outline/radar-2.svg?raw';
import i_radioactive from '@tabler/icons/outline/radioactive.svg?raw';
import i_ripple from '@tabler/icons/outline/ripple.svg?raw';
import i_robot from '@tabler/icons/outline/robot.svg?raw';
import i_rocket from '@tabler/icons/outline/rocket.svg?raw';
import i_sailboat_2 from '@tabler/icons/outline/sailboat-2.svg?raw';
import i_satellite from '@tabler/icons/outline/satellite.svg?raw';
import i_school from '@tabler/icons/outline/school.svg?raw';
import i_shield from '@tabler/icons/outline/shield.svg?raw';
import i_ship from '@tabler/icons/outline/ship.svg?raw';
import i_skull from '@tabler/icons/outline/skull.svg?raw';
import i_snowflake from '@tabler/icons/outline/snowflake.svg?raw';
import i_swords from '@tabler/icons/outline/swords.svg?raw';
import i_tent from '@tabler/icons/outline/tent.svg?raw';
import i_torii from '@tabler/icons/outline/torii.svg?raw';
import i_tower from '@tabler/icons/outline/tower.svg?raw';
import i_train from '@tabler/icons/outline/train.svg?raw';
import i_tree from '@tabler/icons/outline/tree.svg?raw';
import i_trees from '@tabler/icons/outline/trees.svg?raw';
import i_ufo from '@tabler/icons/outline/ufo.svg?raw';
import i_volcano from '@tabler/icons/outline/volcano.svg?raw';
import i_wand from '@tabler/icons/outline/wand.svg?raw';
import i_wheat from '@tabler/icons/outline/wheat.svg?raw';
import i_windmill from '@tabler/icons/outline/windmill.svg?raw';

interface IconDef {
  id: Marker;
  name: string;
  svg: string;
}

export interface MarkerGroup {
  name: string;
  items: Array<{ id: Marker; name: string }>;
}

/** Simple shapes drawn by hand (no icon file). */
const SHAPES: Array<{ id: Marker; name: string; svg: string }> = [
  { id: 'none', name: t('Ninguno'), svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 18L18 6" /></svg>' },
  { id: 'dot', name: t('Punto'), svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="currentColor" /></svg>' },
  { id: 'star', name: t('Estrella (capital)'), svg: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 3.6l2.2 5.6 6 .4-4.6 3.9 1.5 5.9L12 16.2l-5.1 3.2 1.5-5.9-4.6-3.9 6-.4z" /></svg>' },
  { id: 'square', name: t('Cuadrado'), svg: '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" fill="currentColor" /></svg>' },
];

const ICON_GROUPS: Array<{ name: string; items: IconDef[] }> = [
  {
    name: t('Fantasía y medieval'),
    items: [
      { id: 'castle', name: t('Castillo'), svg: i_building_castle },
      { id: 'tower', name: t('Torre'), svg: i_tower },
      { id: 'temple', name: t('Templo'), svg: i_building_church },
      { id: 'shrine', name: t('Santuario'), svg: i_torii },
      { id: 'house', name: t('Casa'), svg: i_home },
      { id: 'sailboat', name: t('Velero'), svg: i_sailboat_2 },
      { id: 'ruins', name: t('Ruinas'), svg: i_building_arch },
      { id: 'pyramid', name: t('Pirámide'), svg: i_pyramid },
      { id: 'farm', name: t('Molino / granja'), svg: i_windmill },
      { id: 'mine', name: t('Mina'), svg: i_pick },
      { id: 'camp', name: t('Campamento'), svg: i_tent },
      { id: 'campfire', name: t('Hoguera'), svg: i_campfire },
      { id: 'stable', name: t('Establo / caballos'), svg: i_horse },
      { id: 'battle', name: t('Batalla'), svg: i_swords },
      { id: 'shield', name: t('Defensa'), svg: i_shield },
      { id: 'magic', name: t('Magia'), svg: i_wand },
      { id: 'potion', name: t('Alquimia'), svg: i_flask_2 },
      { id: 'dragon', name: t('Dragón'), svg: i_dragon },
      { id: 'treasure', name: t('Tesoro'), svg: i_diamond },
      { id: 'crown', name: t('Corona'), svg: i_crown },
      { id: 'danger', name: t('Peligro'), svg: i_skull },
    ],
  },
  {
    name: t('Moderno'),
    items: [
      { id: 'city', name: t('Ciudad'), svg: i_building },
      { id: 'village', name: t('Pueblo'), svg: i_building_community },
      { id: 'skyscraper', name: t('Rascacielos'), svg: i_building_skyscraper },
      { id: 'factory', name: t('Fábrica'), svg: i_building_factory_2 },
      { id: 'ship', name: t('Barco'), svg: i_ship },
      { id: 'airport', name: t('Aeropuerto'), svg: i_plane },
      { id: 'train', name: t('Tren / estación'), svg: i_train },
      { id: 'car', name: t('Carretera'), svg: i_car },
      { id: 'fuel', name: t('Gasolinera'), svg: i_gas_station },
      { id: 'hospital', name: t('Hospital'), svg: i_building_hospital },
      { id: 'school', name: t('Escuela'), svg: i_school },
      { id: 'bank', name: t('Banco'), svg: i_building_bank },
      { id: 'stadium', name: t('Estadio'), svg: i_building_stadium },
      { id: 'monument', name: t('Monumento'), svg: i_building_monument },
    ],
  },
  {
    name: t('Ciencia ficción'),
    items: [
      { id: 'rocket', name: t('Cohete / puerto espacial'), svg: i_rocket },
      { id: 'planet', name: t('Planeta'), svg: i_planet },
      { id: 'ufo', name: t('OVNI'), svg: i_ufo },
      { id: 'satellite', name: t('Satélite'), svg: i_satellite },
      { id: 'alien', name: t('Alienígenas'), svg: i_alien },
      { id: 'robot', name: t('Robots'), svg: i_robot },
      { id: 'atom', name: t('Reactor'), svg: i_atom },
      { id: 'radioactive', name: t('Zona radiactiva'), svg: i_radioactive },
      { id: 'radar', name: t('Radar'), svg: i_radar_2 },
      { id: 'antenna', name: t('Antena'), svg: i_antenna },
      { id: 'meteor', name: t('Meteorito'), svg: i_meteor },
      { id: 'galaxy', name: t('Galaxia'), svg: i_galaxy },
    ],
  },
  {
    name: t('Naturaleza'),
    items: [
      { id: 'forest', name: t('Bosque'), svg: i_trees },
      { id: 'tree', name: t('Árbol'), svg: i_tree },
      { id: 'mountain', name: t('Montaña'), svg: i_mountain },
      { id: 'volcano', name: t('Volcán'), svg: i_volcano },
      { id: 'waves', name: t('Mar / olas'), svg: i_ripple },
      { id: 'lake', name: t('Lago / fuente'), svg: i_droplet },
      { id: 'desert', name: t('Desierto'), svg: i_cactus },
      { id: 'snow', name: t('Nieve / hielo'), svg: i_snowflake },
      { id: 'fire', name: t('Fuego'), svg: i_flame },
      { id: 'wheat', name: t('Cultivos'), svg: i_wheat },
      { id: 'fish', name: t('Pesca'), svg: i_fish },
      { id: 'wildlife', name: t('Fauna'), svg: i_paw },
      { id: 'mushroom', name: t('Setas'), svg: i_mushroom },
    ],
  },
  {
    name: t('Mapa y general'),
    items: [
      { id: 'flag', name: t('Bandera'), svg: i_flag },
      { id: 'pin', name: t('Lugar'), svg: i_map_pin },
      { id: 'compass', name: t('Brújula'), svg: i_compass },
      { id: 'port', name: t('Puerto'), svg: i_anchor },
      { id: 'lighthouse', name: t('Faro'), svg: i_building_lighthouse },
      { id: 'bridge', name: t('Puente'), svg: i_building_bridge_2 },
      { id: 'store', name: t('Tienda / mercado'), svg: i_building_store },
      { id: 'key', name: t('Llave'), svg: i_key },
      { id: 'door', name: t('Entrada'), svg: i_door },
    ],
  },
];

const ICONS: IconDef[] = ICON_GROUPS.flatMap((g) => g.items);

/** Every symbol, grouped for the menu (first group: the simple shapes). */
export const MARKER_GROUPS: MarkerGroup[] = [
  { name: t('Básicos'), items: SHAPES.map(({ id, name }) => ({ id, name })) },
  ...ICON_GROUPS.map((g) => ({ name: g.name, items: g.items.map(({ id, name }) => ({ id, name })) })),
];

export const ALL_MARKERS = MARKER_GROUPS.flatMap((g) => g.items);

/** SVG markup of a symbol for the menu (inherits the text colour). */
export function markerSvg(id: Marker): string {
  return (SHAPES.find((s) => s.id === id) ?? ICONS.find((i) => i.id === id))?.svg ?? SHAPES[0].svg;
}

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
/** SVG path data of each icon path, for the SVG export. */
const commands = new WeakMap<Path2D, string>();

export function pathCommands(path: Path2D): string | null {
  return commands.get(path) ?? null;
}

/** Canvas paths for an icon symbol, or null for the hand-drawn shapes. */
export function iconPaths(id: Marker): Path2D[] | null {
  const def = ICONS.find((i) => i.id === id);
  if (!def) return null;
  let paths = pathCache.get(id);
  if (!paths) {
    paths = svgPaths(def.svg).map((d) => {
      const path = new Path2D(d);
      commands.set(path, d);
      return path;
    });
    pathCache.set(id, paths);
  }
  return paths;
}
