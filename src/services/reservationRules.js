// Half-open intervals allow a new reservation to begin exactly when another ends.
// Cancelled and completed reservations do not block a slot.
export const overlap = ({dateDebut, dateFin}) => ({
  statut: {$in: ['CONFIRMEE', 'EN_COURS']}, dateDebut: {$lt: dateFin}, dateFin: {$gt: dateDebut},
});
