import mongoose from 'mongoose';
import Materiel from '../models/Materiel.js';
import Magasin from '../models/Magasin.js';
import Reservation from '../models/Reservation.js';
import {storeScope} from '../middlewares/permissions.js';
import {boolean, fail, fields, objectId, paginate, period, search, text} from '../utils/api.js';
import {overlap} from '../services/reservationRules.js';

export async function equipmentFilter(req) {
  const filter = search(req.query.q, ['nom', 'reference', 'categorie', 'description']);
  const requested = req.query.magasinId === undefined ? undefined : objectId(req.query.magasinId, 'magasinId');
  const scope = storeScope(req.user, requested);
  if (scope) filter.magasinId = scope;
  if (req.user.role !== 'ADMIN') {
    filter.actif = true;
    const stores = await Magasin.find({actif: true, ...(scope ? {_id: scope} : {})}).distinct('_id');
    filter.magasinId = {$in: stores};
  }
  if (req.query.categorie !== undefined) filter.categorie = text(req.query.categorie, 'categorie');
  if (req.query.disponible !== undefined) {
    if (!['true', 'false'].includes(req.query.disponible)) fail(400, 'disponible invalide.');
    filter.disponible = req.query.disponible === 'true';
  }
  return filter;
}

export async function listMateriels(req, res) {
  const filter = await equipmentFilter(req);
  res.json(await paginate(Materiel, filter, req.query, ['magasinId']));
}

export async function findEquipment(req) {
  const data = await Materiel.findById(objectId(req.params.id));
  if (!data) fail(404, 'Materiel introuvable.');
  storeScope(req.user, data.magasinId);
  if (req.user.role !== 'ADMIN' && (!data.actif || !await Magasin.exists({_id: data.magasinId, actif: true}))) {
    fail(404, 'Materiel introuvable.');
  }
  return data;
}

export async function getMateriel(req, res) {
  const data = await findEquipment(req);
  await data.populate('magasinId');
  res.json({data});
}

export async function availability(req, res) {
  const equipment = await findEquipment(req);
  const dates = period(req.query.dateDebut, req.query.dureeHeures, true);
  const conflict = await Reservation.exists({materielId: equipment._id, ...overlap(dates)});
  const store = await Magasin.exists({_id: equipment.magasinId, actif: true});
  res.json({data: {materielId: equipment._id, ...dates, disponible: Boolean(equipment.actif && equipment.disponible && store && !conflict)}});
}

function values(body, create) {
  fields(body, create ? ['reference', 'nom', 'categorie', 'magasinId'] : [],
    ['reference', 'nom', 'categorie', 'description', 'actif', 'disponible', ...(create ? ['magasinId'] : [])]);
  return Object.fromEntries(Object.entries(body).map(([key, value]) => [key,
    ['actif', 'disponible'].includes(key) ? boolean(value, key)
      : key === 'magasinId' ? objectId(value, key)
        : key === 'description' && value === '' ? '' : text(value, key, key === 'description' ? 2000 : 200)]));
}

export async function createMateriel(req, res) {
  const data = values(req.body, true);
  storeScope(req.user, data.magasinId);
  if (!await Magasin.exists({_id: data.magasinId, actif: true})) fail(404, 'Magasin actif introuvable.');
  res.status(201).json({data: await Materiel.create(data)});
}

export async function updateMateriel(req, res) {
  const updates = values(req.body, false);
  const id = objectId(req.params.id);
  const data = await mongoose.connection.transaction(async session => {
    const equipment = await Materiel.findOneAndUpdate({_id: id}, {$inc: {reservationVersion: 1}}, {session, returnDocument: 'after'});
    if (!equipment) fail(404, 'Materiel introuvable.');
    storeScope(req.user, equipment.magasinId);
    if ((updates.actif === false || updates.disponible === false)
        && await Reservation.exists({materielId: id, statut: {$in: ['CONFIRMEE', 'EN_COURS']}}).session(session)) {
      fail(409, 'Des reservations actives existent pour ce materiel.');
    }
    Object.assign(equipment, updates);
    await equipment.save({session});
    return equipment;
  });
  res.json({data});
}
