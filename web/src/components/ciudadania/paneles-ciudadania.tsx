// Panel de ciudadanía (solo Prevención): inscritos a alertas y consultas de riesgo que llegan desde la landing.
import { UsersRound } from 'lucide-react';
import { registrarPanel } from '@/lib/paneles';
import { PanelCiudadania } from './PanelCiudadania';

registrarPanel({
  id: 'ciudadania', titulo: 'Ciudadanía', icono: UsersRound, orden: 9, tamano: 'amplio', roles: ['funcionario'],
  descripcion: 'Inscritos a alertas y consultas de riesgo desde la página pública',
  palabras: ['ciudadania', 'inscritos', 'inscripciones', 'suscripciones', 'alertas', 'consultas', 'direcciones', 'landing', 'registros'],
  componente: PanelCiudadania,
});
