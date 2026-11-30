import {Router} from 'express';
import {allowRoles} from '../middlewares/permissions.js';
import {listReservations, getReservation, createReservation, changeReservation} from '../controllers/reservationController.js';

const router = Router();
router.get('/', listReservations);
router.get('/:id', getReservation);
router.post('/', allowRoles('UTILISATEUR'), createReservation);
router.patch('/:id/:action', changeReservation);
export default router;
