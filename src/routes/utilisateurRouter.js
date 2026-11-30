import {Router} from 'express';
import {register} from '../controllers/authController.js';
import {listUtilisateurs, getUtilisateur, assignManager} from '../controllers/utilisateurController.js';
import {allowRoles} from '../middlewares/permissions.js';

const router = Router();
router.post('/', allowRoles('ADMIN', 'GESTIONNAIRE'), register);
router.use(allowRoles('ADMIN'));
router.get('/', listUtilisateurs);
router.get('/:id', getUtilisateur);
router.patch('/:id/magasin', assignManager);
export default router;
