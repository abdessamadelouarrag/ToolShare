import Magasin from '../models/Magasin.js';
import Materiel from '../models/Materiel.js';
import Utilisateur from '../models/Utilisateur.js';
import Reservation from '../models/Reservation.js';
import {STATUTS_RESERVATION} from '../models/constants.js';
import {reservationScope, storeScope} from '../middlewares/permissions.js';

export async function dashboard(req, res) {
  const scope = reservationScope(req.user);
  const magasinId = storeScope(req.user);
  const stock = magasinId ? {magasinId} : {};
  const counts = {};
  // Sequential reads keep the result simple; each count is scoped on the server.
  for (const statut of STATUTS_RESERVATION) counts[statut] = await Reservation.countDocuments({...scope, statut});
  const data = {
    magasins: await Magasin.countDocuments(magasinId ? {_id: magasinId} : {}),
    materiels: await Materiel.countDocuments(stock),
    reservations: counts,
    empruntsEnCours: counts.EN_COURS,
    retoursEnRetard: await Reservation.countDocuments({...scope, statut: 'EN_COURS', dateFin: {$lt: new Date()}}),
  };
  if (req.user.role === 'ADMIN') data.utilisateurs = await Utilisateur.countDocuments();
  res.json({data});
}
