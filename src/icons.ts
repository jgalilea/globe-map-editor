/**
 * Tabler Icons (https://tabler.io/icons, MIT), bundled as inline SVG so they work offline.
 */
import adjustmentsHorizontal from '@tabler/icons/outline/adjustments-horizontal.svg?raw';
import arrowBackUp from '@tabler/icons/outline/arrow-back-up.svg?raw';
import arrowDown from '@tabler/icons/outline/arrow-down.svg?raw';
import arrowForwardUp from '@tabler/icons/outline/arrow-forward-up.svg?raw';
import arrowUp from '@tabler/icons/outline/arrow-up.svg?raw';
import arrowsMaximize from '@tabler/icons/outline/arrows-maximize.svg?raw';
import check from '@tabler/icons/outline/check.svg?raw';
import deviceFloppy from '@tabler/icons/outline/device-floppy.svg?raw';
import dice5 from '@tabler/icons/outline/dice-5.svg?raw';
import download from '@tabler/icons/outline/download.svg?raw';
import filePlus from '@tabler/icons/outline/file-plus.svg?raw';
import folderOpen from '@tabler/icons/outline/folder-open.svg?raw';
import map from '@tabler/icons/outline/map.svg?raw';
import mapDown from '@tabler/icons/outline/map-down.svg?raw';
import movie from '@tabler/icons/outline/movie.svg?raw';
import photoDown from '@tabler/icons/outline/photo-down.svg?raw';
import pointer from '@tabler/icons/outline/pointer.svg?raw';
import polygon from '@tabler/icons/outline/polygon.svg?raw';
import restore from '@tabler/icons/outline/restore.svg?raw';
import route from '@tabler/icons/outline/route.svg?raw';
import rulerMeasure from '@tabler/icons/outline/ruler-measure.svg?raw';
import stack2 from '@tabler/icons/outline/stack-2.svg?raw';
import trash from '@tabler/icons/outline/trash.svg?raw';
import typography from '@tabler/icons/outline/typography.svg?raw';
import upload from '@tabler/icons/outline/upload.svg?raw';
import wand from '@tabler/icons/outline/wand.svg?raw';
import world from '@tabler/icons/outline/world.svg?raw';
import worldDownload from '@tabler/icons/outline/world-download.svg?raw';
import x from '@tabler/icons/outline/x.svg?raw';
import file from '@tabler/icons/outline/file.svg?raw';
import chevronDown from '@tabler/icons/outline/chevron-down.svg?raw';
import help from '@tabler/icons/outline/help.svg?raw';
import language from '@tabler/icons/outline/language.svg?raw';
import plus from '@tabler/icons/outline/plus.svg?raw';
import eye from '@tabler/icons/outline/eye.svg?raw';
import eyeOff from '@tabler/icons/outline/eye-off.svg?raw';
import infoCircle from '@tabler/icons/outline/info-circle.svg?raw';
import click from '@tabler/icons/outline/click.svg?raw';
import planet from '@tabler/icons/outline/planet.svg?raw';
import keyboard from '@tabler/icons/outline/keyboard.svg?raw';
import handFinger from '@tabler/icons/outline/hand-finger.svg?raw';
import sun from '@tabler/icons/outline/sun.svg?raw';
import moon from '@tabler/icons/outline/moon.svg?raw';
import brightnessAuto from '@tabler/icons/outline/brightness-auto.svg?raw';
import colorPicker from '@tabler/icons/outline/color-picker.svg?raw';
import copy from '@tabler/icons/outline/copy.svg?raw';
import copyPlus from '@tabler/icons/outline/copy-plus.svg?raw';
import clipboard from '@tabler/icons/outline/clipboard.svg?raw';
import lock from '@tabler/icons/outline/lock.svg?raw';
import lockOpen from '@tabler/icons/outline/lock-open.svg?raw';
import worldLatitude from '@tabler/icons/outline/world-latitude.svg?raw';
import fileVector from '@tabler/icons/outline/file-vector.svg?raw';
import selectAll from '@tabler/icons/outline/select-all.svg?raw';
import search from '@tabler/icons/outline/search.svg?raw';
import focusCentered from '@tabler/icons/outline/focus-centered.svg?raw';
import magnet from '@tabler/icons/outline/magnet.svg?raw';
import crop from '@tabler/icons/outline/crop.svg?raw';
import history from '@tabler/icons/outline/history.svg?raw';
import brush from '@tabler/icons/outline/brush.svg?raw';
import bulb from '@tabler/icons/outline/bulb.svg?raw';
import paint from '@tabler/icons/outline/paint.svg?raw';
import alertTriangle from '@tabler/icons/outline/alert-triangle.svg?raw';
import settings from '@tabler/icons/outline/settings.svg?raw';

const ICONS = {
  copy,
  'copy-plus': copyPlus,
  clipboard,
  lock,
  'lock-open': lockOpen,
  'world-latitude': worldLatitude,
  'file-vector': fileVector,
  'select-all': selectAll,
  search,
  'focus-centered': focusCentered,
  magnet,
  crop,
  history,
  brush,
  bulb,
  paint,
  'alert-triangle': alertTriangle,
  settings,
  'adjustments-horizontal': adjustmentsHorizontal,
  check,
  'stack-2': stack2,
  'arrow-back-up': arrowBackUp,
  'arrow-down': arrowDown,
  'arrow-forward-up': arrowForwardUp,
  'arrow-up': arrowUp,
  'arrows-maximize': arrowsMaximize,
  'device-floppy': deviceFloppy,
  'dice-5': dice5,
  download,
  'file-plus': filePlus,
  'folder-open': folderOpen,
  map,
  'map-down': mapDown,
  movie,
  'photo-down': photoDown,
  pointer,
  polygon,
  restore,
  route,
  'ruler-measure': rulerMeasure,
  trash,
  typography,
  upload,
  wand,
  world,
  'world-download': worldDownload,
  x,
  file,
  'chevron-down': chevronDown,
  help,
  language,
  plus,
  eye,
  'eye-off': eyeOff,
  'info-circle': infoCircle,
  click,
  planet,
  keyboard,
  'hand-finger': handFinger,
  sun,
  moon,
  'brightness-auto': brightnessAuto,
  'color-picker': colorPicker,
} as const;

export type IconName = keyof typeof ICONS;

const parsed = new Map<IconName, SVGSVGElement>();

/** A Tabler icon as an inline <svg> that takes the text colour (currentColor). */
export function icon(name: IconName, size = 16): SVGSVGElement {
  let svg = parsed.get(name);
  if (!svg) {
    const tpl = document.createElement('template');
    tpl.innerHTML = ICONS[name].trim();
    svg = tpl.content.firstElementChild as SVGSVGElement;
    parsed.set(name, svg);
  }
  const el = svg.cloneNode(true) as SVGSVGElement;
  el.setAttribute('width', String(size));
  el.setAttribute('height', String(size));
  el.setAttribute('aria-hidden', 'true');
  el.classList.add('ti');
  el.dataset.icon = name;
  return el;
}

/** Icon followed by a text label, for button contents (the label hides on narrow screens). */
export function withIcon(name: IconName, text: string): Array<Node | string> {
  const label = document.createElement('span');
  label.className = 'btn-label';
  label.textContent = text;
  return [icon(name), label];
}
