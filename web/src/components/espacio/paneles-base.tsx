// Los paneles que antes eran páginas de la barra lateral. Envuelven las vistas tal cual.
// Para sumar otro (clima, avisos…): registrarPanel({ id, titulo, icono, componente }) desde su propio módulo.
import { Activity, BarChart3, CalendarRange, ClipboardList, CloudRain, Database, ListOrdered, Map as MapaIcono, MapPinned, Wallet } from 'lucide-react';
import { registrarPanel, type PropsPanel } from '@/lib/paneles';
import { VistaPlan } from '../VistaPlan';
import { VistaIndicadores } from '../VistaIndicadores';
import { VistaFinanzas } from '../VistaFinanzas';
import { VistaLluvia } from '../VistaLluvia';
import { VistaPrioridad } from '../VistaPrioridad';
import { VistaCalidad } from '../VistaCalidad';
import { PanelCiclo, PanelPlanTerritorial } from '../monitoreo/paneles-monitoreo';
import { VentanaPestanas } from './VentanaPestanas';

const zonaDe = (p: PropsPanel) => (typeof p.params.zona === 'string' ? p.params.zona : null);

// «Mapa» es una acción, no un panel: App la intercepta y muestra el mapa del Asistente (el ícono del encabezado lo abre y lo cierra).
registrarPanel({
  id: 'mapa', titulo: 'Mapa', icono: MapaIcono, orden: 1, accion: true,
  descripcion: 'Ver todo el territorio en el mapa del Asistente',
  palabras: ['capas', 'filtros', 'leyenda', 'niveles', 'territorio'],
  componente: () => null,
});
registrarPanel({
  id: 'plan', titulo: 'Plan', icono: ClipboardList, orden: 2,
  descripcion: 'Por zona (orden de intervención, medidas y costo) y territorial (qué puede pasar y qué hacer)',
  palabras: ['zonas', 'medidas', 'costo', 'orden', 'territorial', 'escenario', 'temporada', 'pmgrd'],
  componente: (p) => (
    <VentanaPestanas params={p.params} etiqueta="Vistas del plan" pestanas={[
      { id: 'zona', titulo: 'Por zona', icono: MapPinned, contenido: <VistaPlan rol={p.rol} d={p.d} zona={zonaDe(p)} alZona={p.alZona} /> },
      ...(p.rol === 'funcionario' || p.rol === 'campo' ? [{ id: 'territorial', titulo: 'Territorial', icono: CalendarRange, contenido: <PanelPlanTerritorial {...p} /> }] : []),
    ]} />
  ),
});
registrarPanel({
  id: 'indicadores', titulo: 'Indicadores', icono: BarChart3, orden: 3,
  descripcion: 'Críticos hoy, después del plan y la meta',
  palabras: ['meta', 'metricas', 'cifras'],
  componente: (p) => <VistaIndicadores rol={p.rol} d={p.d} />,
});
registrarPanel({
  id: 'finanzas', titulo: 'Finanzas', icono: Wallet, orden: 3.5, roles: ['funcionario'],
  descripcion: 'Costo del plan por zona y por etapas, costo por persona, mitigar frente a reubicar e inversión por año',
  palabras: ['presupuesto', 'costo', 'plata', 'inversion', 'dinero', 'financiero', 'rentable', 'ahorro'],
  componente: (p) => <VistaFinanzas rol={p.rol} />,
});
registrarPanel({
  id: 'lluvia', titulo: 'Alertas', icono: CloudRain, orden: 4, tamano: 'amplio',
  descripcion: 'Alerta por lluvia (zonas que superan su umbral) y el ciclo de alertas (qué se avisó)',
  palabras: ['lluvia', 'alerta', 'cap', 'mm', 'estaciones', 'ciclo', 'monitoreo', 'avisos'],
  componente: (p) => (
    <VentanaPestanas params={p.params} etiqueta="Vistas de alertas" pestanas={[
      { id: 'lluvia', titulo: 'Por lluvia', icono: CloudRain, contenido: <VistaLluvia rol={p.rol} d={p.d} /> },
      ...(p.rol === 'funcionario' ? [{ id: 'ciclo', titulo: 'Ciclo de alertas', icono: Activity, contenido: <PanelCiclo {...p} /> }] : []),
    ]} />
  ),
});
registrarPanel({
  id: 'prioridad', titulo: 'Lista priorizada', icono: ListOrdered, orden: 5, roles: ['funcionario'],
  descripcion: 'Inmuebles en orden de prioridad',
  palabras: ['inmuebles', 'prioridad', 'ranking', 'lista'],
  componente: (p) => <VistaPrioridad d={p.d} sel={p.sel} alInmueble={p.alInmueble ?? (() => {})} />,
});
registrarPanel({
  // También está en Configuración; como ventana se abre desde el chat (/calidad, tarjeta) o la paleta.
  id: 'calidad', titulo: 'Calidad de datos', icono: Database, orden: 6, secundario: true,
  descripcion: 'Qué errores tenía la data y qué se corrigió',
  palabras: ['errores', 'datos', 'validacion'],
  componente: (p) => <VistaCalidad rol={p.rol} />,
});
