import mongoose from 'mongoose';

export function fail(status, message, code) {
  const error = new Error(message);
  error.status = status;
  error.codeApi = code;
  throw error;
}

export function objectId(value, field = 'id') {
  if (typeof value !== 'string' || !mongoose.isObjectIdOrHexString(value)) {
    fail(400, `${field} invalide.`);
  }
  return value.toLowerCase();
}

export function text(value, field, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    fail(400, `${field} obligatoire (maximum ${max} caracteres).`);
  }
  return value.trim();
}

export function fields(body, required, optional = []) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Objet JSON attendu.');
  for (const key of Object.keys(body)) {
    if (![...required, ...optional].includes(key)) fail(400, `Champ non autorise : ${key}.`);
  }
  for (const key of required) if (body[key] === undefined) fail(400, `${key} obligatoire.`);
  if (!Object.keys(body).length) fail(400, 'Aucun champ fourni.');
  return body;
}

export function boolean(value, field) {
  if (typeof value !== 'boolean') fail(400, `${field} doit etre un booleen.`);
  return value;
}

export function enumValue(value, values, field) {
  if (typeof value !== 'string' || !values.includes(value)) fail(400, `${field} invalide.`);
  return value;
}

export function search(query, names) {
  if (query === undefined) return {};
  const escaped = text(query, 'q', 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {$or: names.map(name => ({[name]: {$regex: escaped, $options: 'i'}}))};
}

export async function paginate(Model, filter, query, populate = []) {
  const number = (value, fallback, max) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > max) {
      fail(400, 'Pagination invalide.');
    }
    return Number(value);
  };
  const page = number(query.page, 1, 1000000);
  const limit = number(query.limit, 20, 100);
  const [data, total] = await Promise.all([
    Model.find(filter).sort({createdAt: -1, _id: -1}).skip((page - 1) * limit).limit(limit).populate(populate),
    Model.countDocuments(filter),
  ]);
  return {data, pagination: {page, limit, total, totalPages: Math.ceil(total / limit)}};
}

export function period(dateDebut, dureeHeures, fromQuery = false) {
  // Require an explicit timezone so browser and API agree on the reserved instant.
  if (typeof dateDebut !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(dateDebut)) {
    fail(400, 'dateDebut doit etre une date ISO avec fuseau horaire.');
  }
  const start = new Date(dateDebut);
  const wall = new Date(dateDebut.replace(/(?:Z|[+-]\d{2}:\d{2})$/, 'Z'));
  if (!Number.isFinite(wall.getTime()) || wall.toISOString().slice(0, 16) !== dateDebut.slice(0, 16)) {
    fail(400, 'Date calendrier invalide.');
  }
  const hours = fromQuery && typeof dureeHeures === 'string' && dureeHeures.trim() ? Number(dureeHeures) : dureeHeures;
  const end = new Date(start.getTime() + hours * 3600000);
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0
      || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start
      || start.getTime() <= Date.now()) {
    fail(400, 'Date future et dureeHeures strictement positive obligatoires.');
  }
  return {dateDebut: start, dateFin: end, dureeHeures: hours};
}
