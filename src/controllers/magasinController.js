import Magasin from '../models/Magasin.js';
import {boolean, fail, fields, objectId, paginate, search, text} from '../utils/api.js';
import {storeScope} from '../middlewares/permissions.js';

export async function listMagasins(req, res) {
  const filter = search(req.query.q, ['nom', 'site', 'adresse']);
  if (req.user.role !== 'ADMIN') filter.actif = true;
  const scope = storeScope(req.user);
  if (scope) filter._id = scope;
  res.json(await paginate(Magasin, filter, req.query));
}

export async function getMagasin(req, res) {
  const id = objectId(req.params.id);
  storeScope(req.user, id);
  const filter = {_id: id};
  if (req.user.role !== 'ADMIN') filter.actif = true;
  const data = await Magasin.findOne(filter);
  if (!data) fail(404, 'Magasin introuvable.');
  res.json({data});
}

function values(body, create) {
  fields(body, create ? ['nom', 'site', 'adresse'] : [], ['nom', 'site', 'adresse', 'actif']);
  return Object.fromEntries(Object.entries(body).map(([key, value]) => [key,
    key === 'actif' ? boolean(value, key) : text(value, key, 500)]));
}

export async function createMagasin(req, res) {
  const data = await Magasin.create(values(req.body, true));
  res.status(201).json({data});
}

export async function updateMagasin(req, res) {
  const updates = values(req.body, false);
  const data = await Magasin.findByIdAndUpdate(objectId(req.params.id), {$set: updates}, {returnDocument: 'after', runValidators: true});
  if (!data) fail(404, 'Magasin introuvable.');
  res.json({data});
}
