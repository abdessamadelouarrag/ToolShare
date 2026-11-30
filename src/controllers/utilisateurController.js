import Utilisateur from '../models/Utilisateur.js';
import Magasin from '../models/Magasin.js';
import {ROLES} from '../models/constants.js';
import {enumValue, fail, fields, objectId, paginate, search} from '../utils/api.js';

export async function listUtilisateurs(req, res) {
  const filter = search(req.query.q, ['nom', 'prenom', 'email']);
  if (req.query.role !== undefined) filter.role = enumValue(req.query.role, ROLES, 'role');
  if (req.query.magasinId !== undefined) filter.magasinId = objectId(req.query.magasinId, 'magasinId');
  res.json(await paginate(Utilisateur, filter, req.query, ['magasinId']));
}

export async function getUtilisateur(req, res) {
  const data = await Utilisateur.findById(objectId(req.params.id)).populate('magasinId');
  if (!data) fail(404, 'Utilisateur introuvable.');
  res.json({data});
}

export async function assignManager(req, res) {
  fields(req.body, ['magasinId']);
  const magasinId = objectId(req.body.magasinId, 'magasinId');
  if (!await Magasin.exists({_id: magasinId, actif: true})) fail(404, 'Magasin actif introuvable.');
  const data = await Utilisateur.findOneAndUpdate(
    {_id: objectId(req.params.id), role: 'GESTIONNAIRE', actif: true},
    {$set: {magasinId}, $inc: {tokenVersion: 1}}, {returnDocument: 'after', runValidators: true},
  );
  if (!data) fail(404, 'Gestionnaire actif introuvable.');
  res.json({data});
}
