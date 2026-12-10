// Paneles de campañas y del agente ciudadano (solo Prevención). Se registran desde su propio módulo.
import { Megaphone, MessagesSquare } from 'lucide-react';
import { registrarPanel } from '@/lib/paneles';
import { PanelCampanas } from './PanelCampanas';
import { PanelAgenteCiudadano } from './PanelAgenteCiudadano';

registrarPanel({
  id: 'campanas', titulo: 'Campañas y alertas', icono: Megaphone, orden: 7, tamano: 'amplio', roles: ['funcionario'],
  descripcion: 'Plantillas de SMS, WhatsApp y llamada; alerta temprana urgente',
  palabras: ['plantillas', 'sms', 'whatsapp', 'llamada', 'alerta temprana', 'urgente', 'prevencion', 'enviar', 'avisos'],
  componente: PanelCampanas,
});
registrarPanel({
  id: 'agente-ciudadano', titulo: 'Agente ciudadano', icono: MessagesSquare, orden: 8, roles: ['funcionario'], secundario: true,
  descripcion: 'Pruebe lo que responde AlertMe por SMS, WhatsApp y llamada',
  palabras: ['agente', 'ciudadania', 'respuestas', 'sms', 'whatsapp', 'llamada', 'probar'],
  componente: PanelAgenteCiudadano,
});
