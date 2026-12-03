import type { UV, XY } from '../geo';

/** Common interface of the flat map view and the 3D globe view used by the editor. */
export interface MapView {
  readonly kind: 'flat' | 'globe';
  /** Element that receives pointer events. */
  readonly element: HTMLElement;
  /** Screen position (relative to `element`) → map UV, or null when off the map/planet. */
  screenToUV(x: number, y: number): UV | null;
  /**
   * Map UV → screen position, or null when not visible (e.g. far side of the globe).
   * `refU` chooses which horizontal copy of a wrapped flat map to use; `copy` shifts it by
   * whole map widths (see `copies`).
   */
  uvToScreen(p: UV, refU?: number, copy?: number): XY | null;
  /**
   * Horizontal copies to draw and hit-test overlays at. On a fitted flat map a path that
   * crosses the antimeridian leaves one side and comes back on the other, so it is drawn
   * at -1, 0 and +1 map widths (clipped to the map). Otherwise just [0].
   */
  copies(): number[];
  /** Enables/disables panning, zooming and rotating with the pointer. */
  setNavigationEnabled(enabled: boolean): void;
  /** Redraws the view (and the editor overlay). */
  requestRender(): void;
  /** Called when the composite map texture changed. */
  textureChanged(): void;
  setActive(active: boolean): void;
}

export type OverlayDrawer = (ctx: CanvasRenderingContext2D, view: MapView) => void;
