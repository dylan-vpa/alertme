// Los paneles que antes eran páginas de la barra lateral. Envuelven las vistas tal cual.
// Para sumar otro (clima, avisos…): registrarPanel({ id, titulo, icono, componente }) desde su propio módulo.
import { BarChart3, ClipboardList, CloudRain, Database, ListOrdered, Map as MapaIcono } from 'lucide-react';
import { registrarPanel, type PropsPanel } from '@/lib/paneles';
import { VistaPlan } from '../VistaPlan';
import { VistaIndicadores } from '../VistaIndicadores';
import { VistaLluvia } from '../VistaLluvia';
import { VistaPrioridad } from '../VistaPrioridad';
import { VistaCalidad } from '../VistaCalidad';

const zonaDe = (p: PropsPanel) => (typeof p.params.zona === 'string' ? p.params.zona : null);

// «Mapa» es una acción, no un panel: App la intercepta y muestra el mapa del Asistente (el ícono del encabezado lo abre y lo cierra).
registrarPanel({
  id: 'mapa', titulo: 'Mapa', icono: MapaIcono, orden: 1, accion: true,
  descripcion: 'Ver todo el territorio en el mapa del Asistente',
  palabras: ['capas', 'filtros', 'leyenda', 'niveles', 'territorio'],
  componente: () => null,
});
registrarPanel({
  id: 'plan', titulo: 'Plan por zona', icono: ClipboardList, orden: 2,
  descripcion: 'Zonas en orden de intervención, medidas y costo',
  palabras: ['zonas', 'medidas', 'costo', 'orden'],
  componente: (p) => <VistaPlan rol={p.rol} d={p.d} zona={zonaDe(p)} alZona={p.alZona} />,
});
registrarPanel({
  id: 'indicadores', titulo: 'Indicadores', icono: BarChart3, orden: 3,
  descripcion: 'Críticos hoy, después del plan y la meta',
  palabras: ['meta', 'metricas', 'cifras'],
  componente: (p) => <VistaIndicadores rol={p.rol} d={p.d} />,
});
registrarPanel({
  id: 'lluvia', titulo: 'Alerta por lluvia', icono: CloudRain, orden: 4, tamano: 'amplio',
  descripcion: 'Zonas en alerta según la lluvia y la alerta CAP',
  palabras: ['lluvia', 'alerta', 'cap', 'mm', 'estaciones'],
  componente: (p) => <VistaLluvia rol={p.rol} d={p.d} />,
});
registrarPanel({
  id: 'prioridad', titulo: 'Lista priorizada', icono: ListOrdered, orden: 5, roles: ['funcionario'],
  descripcion: 'Inmuebles en orden de prioridad',
  palabras: ['inmuebles', 'prioridad', 'ranking', 'lista'],
  componente: (p) => <VistaPrioridad d={p.d} sel={p.sel} alInmueble={p.alInmueble ?? (() => {})} />,
});
registrarPanel({
  id: 'calidad', titulo: 'Calidad de datos', icono: Database, orden: 6,
  descripcion: 'Qué errores tenía la data y qué se corrigió',
  palabras: ['errores', 'datos', 'validacion'],
  componente: (p) => <VistaCalidad rol={p.rol} />,
});
