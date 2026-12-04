/** The help dialog: first steps, where the work is kept, and the gestures or shortcuts. */
import threeLicense from '../../node_modules/three/LICENSE?raw';
import gifencLicense from '../../node_modules/gifenc/LICENSE.md?raw';
import tablerLicense from '../../node_modules/@tabler/icons/LICENSE?raw';
import { h } from '../dom';
import { t } from '../i18n';
import { modal, touchFirst } from './common';

/** Licences of the libraries bundled into the app (MIT asks to keep their notice with every copy). */
const THIRD_PARTY_LICENSES = [
  ['three.js', threeLicense],
  ['gifenc', gifencLicense],
  ['Tabler Icons', tablerLicense],
]
  .map(([name, text]) => `${name}\n\n${text.trim()}`)
  .join('\n\n----------------------------------------\n\n');

export function buildHelpDialog(): HTMLDialogElement {
  return modal({ testid: 'help-dialog', closeTestid: 'help-close', title: t('Ayuda'), icon: 'help' }, ...helpLines());
}

function helpLines(): Node[] {
  // Touch screens get the gestures; keyboard shortcuts are of little use there.
  const lines: Array<[string, string]> = touchFirst()
    ? [
        [t('Tocar'), t('Seleccionar, o añadir un punto con la herramienta activa')],
        [t('Arrastrar'), t('Mover el mapa o girar el globo; sobre el elemento seleccionado, moverlo o mover sus puntos')],
        [t('Pellizcar'), 'Zoom'],
        [t('Dos dedos'), t('Desplazar el mapa, también mientras dibujas o editas')],
        [t('Arrastrar un punto ◦'), t('Añadir un vértice entre otros dos')],
        [t('Mantener pulsado un punto'), t('Borrarlo')],
        [t('Terminar'), t('Acabar la ruta o la región que estás dibujando')],
        [t('Tocar el último punto'), t('También termina; en una región, tocar el primero la cierra')],
        [t('Último punto'), t('Quitar el último punto dibujado')],
        [t('Seleccionar varios'), t('Cada toque añade o quita un elemento; arrastrar en un hueco selecciona con un rectángulo')],
        [t('Duplicar · Copiar · Pegar · Estilo'), t('Botones del panel de propiedades')],
        [t('Verlo en el mapa'), t('Botón del panel de propiedades: lleva el mapa a lo seleccionado')],
        [t('Imán'), t('Sobre el mapa, al dibujar: los puntos se pegan a otras regiones y rutas y siguen su borde')],
      ]
    : [
        ['V', t('Seleccionar y editar')],
        ['T', t('Añadir nombre')],
        ['R', t('Dibujar ruta')],
        ['G', t('Dibujar región')],
        ['W', t('Varita: región que sigue los bordes del mapa')],
        ['M', t('Medir distancias')],
        [t('Intro / doble clic / clic derecho'), t('Terminar ruta/región')],
        [t('Clic en el primer vértice'), t('Cerrar la región')],
        ['Esc', t('Cancelar / deseleccionar')],
        [t('Supr'), t('Borrar elemento')],
        [t('Arrastrar'), t('Mover el mapa o girar el globo; sobre el elemento seleccionado, moverlo o mover sus puntos')],
        [t('Arrastrar un punto ◦'), t('Añadir un vértice entre otros dos')],
        [t('Alt+clic'), t('Borrar un punto')],
        [t('Alt al dibujar o arrastrar'), t('Sin imán: el punto no se pega a otras regiones ni rutas')],
        [t('Flechas'), t('Mover lo seleccionado (con Mayús, más rápido)')],
        ['F', t('Ver lo seleccionado en el mapa')],
        [t('Doble clic en la lista de capas'), t('Ver ese elemento en el mapa')],
        [t('Mayús+clic / Mayús+arrastrar'), t('Seleccionar varios')],
        [t('Mayús+clic en la lista de capas'), t('Añadir o quitar de la selección')],
        ['Ctrl+A', t('Seleccionar todo')],
        ['Ctrl+D', t('Duplicar')],
        ['Ctrl+C / Ctrl+X / Ctrl+V', t('Copiar / cortar / pegar')],
        ['Ctrl+Alt+C / Ctrl+Alt+V', t('Copiar / pegar estilo')],
        ['Ctrl+Z / Ctrl+Y', t('Deshacer / rehacer (también Ctrl+Mayús+Z)')],
        ['Ctrl+S / Ctrl+O', t('Guardar / abrir proyecto')],
        [t('Rueda'), 'Zoom'],
      ];
  const touch = touchFirst();
  return [
    h('h3', { text: t('Primeros pasos') }),
    h(
      'ol',
      { class: 'steps' },
      h('li', { text: t('Sube un mapa en proyección equirectangular (proporción 2:1) para que envuelva el planeta sin deformarse. También puedes arrastrarlo a la ventana.') }),
      h('li', { text: t('Elige una herramienta en la barra superior y haz clic en el mapa: nombres, rutas, regiones o la varita, que sigue los bordes del mapa.') }),
      h('li', { text: t('Cambia entre el mapa plano y el globo con los botones de arriba a la izquierda del mapa.') }),
      h('li', { text: t('Exporta imágenes o un GIF desde el menú Exportar.') }),
    ),
    h('h3', { text: t('Dónde se guarda tu trabajo') }),
    h('p', { testid: 'help-storage', text: t('Todo (el mapa, las ediciones y las versiones guardadas) se queda solo en este navegador y en este dispositivo: no se sube a ningún servidor. El navegador puede borrarlo si falta espacio, si borras los datos de navegación o, en Safari, tras unos días sin abrir la web. Para no perder nada, descarga el proyecto con Archivo → Guardar proyecto (Ctrl+S) y guarda ese archivo donde quieras; con Archivo → Abrir proyecto lo recuperas aquí o en otro dispositivo.') }),
    h('p', { class: 'muted', text: t('Las capas de arriba se dibujan encima. Los elementos nuevos van a la capa activa si es del tipo adecuado.') }),
    h('h3', { text: touch ? t('Gestos') : t('Atajos de teclado') }),
    h('div', { class: 'shortcuts' }, ...lines.map(([keys, what]) => h('div', {}, h('kbd', { text: keys.replace(' ◦', '\u00a0◦') }), h('span', { text: what })))),
    h('p', { class: 'credits muted', text: t('Hecho con three.js, gifenc y Tabler Icons, con licencia MIT.') }),
    h('details', { class: 'licenses', testid: 'third-party-licenses' }, h('summary', { text: t('Licencias de terceros') }), h('pre', { text: THIRD_PARTY_LICENSES })),
  ];
}
