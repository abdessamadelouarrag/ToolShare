import {Router} from 'express';
import {allowRoles} from '../middlewares/permissions.js';
import {listMagasins, getMagasin, createMagasin, updateMagasin} from '../controllers/magasinController.js';

const router = Router();
router.get('/', listMagasins);
router.get('/:id', getMagasin);
router.post('/', allowRoles('ADMIN'), createMagasin);
router.patch('/:id', allowRoles('ADMIN'), updateMagasin);
export default router;
