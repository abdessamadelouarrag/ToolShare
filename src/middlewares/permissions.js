import {fail} from '../utils/api.js';

export const allowRoles = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) return next(Object.assign(new Error('Acces interdit.'), {status: 403}));
  next();
};

export function storeScope(user, requested) {
  if (user.role === 'GESTIONNAIRE') {
    if (!user.magasinId || (requested && String(requested) !== String(user.magasinId))) {
      fail(403, 'Acces limite a votre magasin.');
    }
    return user.magasinId;
  }
  return requested;
}

export function reservationScope(user) {
  if (user.role === 'UTILISATEUR') return {utilisateurId: user._id};
  if (user.role === 'GESTIONNAIRE') return {magasinId: storeScope(user)};
  return {};
}
