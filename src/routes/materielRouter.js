import {Router} from 'express';
import {allowRoles} from '../middlewares/permissions.js';
import {listMateriels, getMateriel, availability, createMateriel, updateMateriel} from '../controllers/materielController.js';

const router = Router();
router.get('/', listMateriels);
router.get('/:id/disponibilite', availability);
router.get('/:id', getMateriel);
router.post('/', allowRoles('ADMIN', 'GESTIONNAIRE'), createMateriel);
router.patch('/:id', allowRoles('ADMIN', 'GESTIONNAIRE'), updateMateriel);
export default router;
