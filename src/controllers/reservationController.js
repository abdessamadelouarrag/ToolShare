import mongoose from 'mongoose';
import Reservation from '../models/Reservation.js';
import Materiel from '../models/Materiel.js';
import Magasin from '../models/Magasin.js';
import Mouvement from '../models/Mouvement.js';
import {STATUTS_RESERVATION, ETATS_MATERIEL} from '../models/constants.js';
import {reservationScope, storeScope} from '../middlewares/permissions.js';
import {enumValue, fail, fields, objectId, paginate, period, text} from '../utils/api.js';
import {overlap} from '../services/reservationRules.js';

const populate = [
  {path: 'materielId', select: 'reference nom categorie disponible actif'},
  {path: 'magasinId', select: 'nom site adresse actif'},
  {path: 'utilisateurId', select: 'nom prenom email'},
];

export function actions(booking, user) {
  const staff = user.role === 'ADMIN' || (user.role === 'GESTIONNAIRE' && String(booking.magasinId?._id ?? booking.magasinId) === String(user.magasinId));
  const owner = String(booking.utilisateurId?._id ?? booking.utilisateurId) === String(user._id);
  const now = Date.now();
  return {
    annuler: (owner || staff) && booking.statut === 'CONFIRMEE' && booking.dateDebut.getTime() > now,
    remise: staff && booking.statut === 'CONFIRMEE' && booking.dateDebut.getTime() <= now && booking.dateFin.getTime() > now,
    retour: staff && booking.statut === 'EN_COURS',
  };
}

async function presentAll(bookings, user) {
  const busy = new Set((await Reservation.find({
    materielId: {$in: bookings.map(booking => booking.materielId?._id ?? booking.materielId)}, statut: 'EN_COURS',
  }).distinct('materielId')).map(String));
  return bookings.map(data => {
    const permitted = actions(data, user);
    permitted.remise = permitted.remise && Boolean(data.materielId?.actif && data.materielId?.disponible && data.magasinId?.actif)
      && !busy.has(String(data.materielId?._id));
    return {...data.toJSON(), actions: permitted};
  });
}

export async function listReservations(req, res) {
  const filter = reservationScope(req.user);
  if (req.query.magasinId !== undefined) {
    const id = objectId(req.query.magasinId, 'magasinId');
    storeScope(req.user, id);
    filter.magasinId = id;
  }
  if (req.query.statut !== undefined) filter.statut = enumValue(req.query.statut, STATUTS_RESERVATION, 'statut');
  if (req.query.materielId !== undefined) filter.materielId = objectId(req.query.materielId, 'materielId');
  if (req.query.utilisateurId !== undefined) {
    const id = objectId(req.query.utilisateurId, 'utilisateurId');
    if (req.user.role === 'UTILISATEUR' && id !== String(req.user._id)) fail(403, 'Acces limite a vos reservations.');
    filter.utilisateurId = id;
  }
  if (req.query.q !== undefined) {
    const q = text(req.query.q, 'q', 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const equipmentFilter = {nom: {$regex: q, $options: 'i'}};
    if (req.user.role === 'GESTIONNAIRE') equipmentFilter.magasinId = storeScope(req.user);
    const ids = await Materiel.find(equipmentFilter).distinct('_id');
    filter.$or = [{materielId: {$in: ids}}];
    if (mongoose.isObjectIdOrHexString(req.query.q)) filter.$or.push({_id: req.query.q});
  }
  const result = await paginate(Reservation, filter, req.query, populate);
  res.json({...result, data: await presentAll(result.data, req.user)});
}

export async function getReservation(req, res) {
  const data = await Reservation.findOne({_id: objectId(req.params.id), ...reservationScope(req.user)}).populate(populate);
  if (!data) fail(404, 'Reservation introuvable.');
  const mouvements = await Mouvement.find({reservationId: data._id}).sort({date: 1, _id: 1});
  const [presented] = await presentAll([data], req.user);
  res.json({data: {...presented, mouvements}});
}

export async function createReservation(req, res) {
  fields(req.body, ['materielId', 'magasinId', 'dateDebut', 'dureeHeures']);
  const materielId = objectId(req.body.materielId, 'materielId');
  const magasinId = objectId(req.body.magasinId, 'magasinId');
  const dates = period(req.body.dateDebut, req.body.dureeHeures);
  const data = await mongoose.connection.transaction(async session => {
    // A real write on the shared equipment serializes concurrent bookings.
    const equipment = await Materiel.findOneAndUpdate(
      {_id: materielId}, {$inc: {reservationVersion: 1}}, {session, returnDocument: 'after'},
    );
    if (!equipment) fail(404, 'Materiel introuvable.');
    if (String(equipment.magasinId) !== magasinId) fail(400, 'Ce materiel ne fait pas partie du magasin.');
    if (!equipment.actif || !equipment.disponible || !await Magasin.exists({_id: magasinId, actif: true}).session(session)) {
      fail(409, 'Materiel ou magasin indisponible.', 'INDISPONIBLE');
    }
    if (await Reservation.exists({materielId, ...overlap(dates)}).session(session)) {
      fail(409, 'Ce materiel est deja reserve sur cette periode.', 'RESERVATION_CONFLICT');
    }
    const booking = new Reservation({materielId, magasinId, utilisateurId: req.user._id, ...dates});
    await booking.save({session});
    return booking;
  });
  await data.populate(populate);
  const [presented] = await presentAll([data], req.user);
  res.status(201).json({data: presented});
}

export async function changeReservation(req, res) {
  const action = req.params.action;
  if (!['annuler', 'remise', 'retour'].includes(action)) fail(404, 'Action introuvable.');
  const body = req.body ?? {};
  if (typeof body !== 'object' || Array.isArray(body)) fail(400, 'Objet JSON attendu.');
  if (action === 'retour') fields(body, ['etatRetour'], ['commentaireRetour']);
  else if (Object.keys(body).length) fail(400, 'Aucun champ attendu pour cette action.');
  const etat = action === 'retour' ? enumValue(body.etatRetour, ETATS_MATERIEL, 'etatRetour') : undefined;
  const commentaire = body.commentaireRetour === undefined || body.commentaireRetour === '' ? '' : text(body.commentaireRetour, 'commentaireRetour', 2000);
  const id = objectId(req.params.id);
  const data = await mongoose.connection.transaction(async session => {
    const booking = await Reservation.findOne({_id: id, ...reservationScope(req.user)}).session(session);
    if (!booking) fail(404, 'Reservation introuvable.');
    const equipment = await Materiel.findOneAndUpdate({_id: booking.materielId}, {$inc: {reservationVersion: 1}}, {session, returnDocument: 'after'});
    if (!equipment) fail(404, 'Materiel introuvable.');
    if (action !== 'annuler' && req.user.role === 'UTILISATEUR') fail(403, 'Action reservee au personnel.');
    if (!actions(booking, req.user)[action]) fail(409, 'Transition impossible pour ce statut ou cette date.', 'INVALID_TRANSITION');
    const now = new Date();
    if (action === 'annuler') booking.statut = 'ANNULEE';
    if (action === 'remise') {
      if (!equipment.actif || !equipment.disponible || !await Magasin.exists({_id: booking.magasinId, actif: true}).session(session)) {
        fail(409, 'Materiel ou magasin indisponible.', 'INDISPONIBLE');
      }
      if (await Reservation.exists({materielId: equipment._id, statut: 'EN_COURS'}).session(session)) {
        fail(409, 'Un emprunt est encore en cours pour ce materiel.', 'RESERVATION_CONFLICT');
      }
      booking.statut = 'EN_COURS';
      booking.dateSortieReelle = now;
    }
    if (action === 'retour') {
      booking.statut = 'TERMINEE';
      booking.dateRetourReelle = now;
      booking.etatRetour = etat;
      booking.commentaireRetour = commentaire;
      if (etat === 'ENDOMMAGE') {
        equipment.disponible = false;
        await equipment.save({session});
      }
    }
    await booking.save({session});
    if (action !== 'annuler') {
      const movement = new Mouvement({
        reservationId: booking._id, magasinId: booking.magasinId, effectuePar: req.user._id,
        type: action === 'remise' ? 'SORTIE' : 'RETOUR', date: now,
        ...(action === 'retour' ? {etat, commentaire} : {}),
      });
      await movement.save({session});
    }
    return booking;
  });
  await data.populate(populate);
  const [presented] = await presentAll([data], req.user);
  res.json({data: presented});
}
