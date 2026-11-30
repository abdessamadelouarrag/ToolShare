import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import app from '../server.js';
import {Utilisateur, Magasin, Materiel, Reservation, Mouvement} from '../src/models/index.js';

process.env.JWT_SECRET ||= 'local-test-secret';

test('HTTP contracts without a database', async t => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of ['/api/magasins', '/api/materiels', '/api/reservations', '/api/utilisateurs', '/api/dashboard']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 401, path);
    assert.equal(typeof (await response.json()).message_error, 'string');
  }
  const origin = (process.env.CORS_ORIGINS ?? 'http://localhost:5173').split(',')[0].trim();
  const preflight = await fetch(base + '/api/auth/login', {
    method: 'OPTIONS', headers: {Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type'},
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);
  const blocked = await fetch(base + '/api/auth/login', {method: 'OPTIONS', headers: {Origin: 'https://untrusted.invalid'}});
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get('access-control-allow-origin'), null);
  const missing = await fetch(base + '/api/unknown');
  assert.equal(missing.status, 404);
  assert.equal(typeof (await missing.json()).message_error, 'string');
  const invalidJson = await fetch(base + '/api/auth/login', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{'});
  assert.equal(invalidJson.status, 400);
});

test('frontend API journeys on a real MongoDB replica set', {skip: !process.env.TEST_MONGO_URI}, async t => {
  const databaseName = 'toolshare_api_test_' + randomUUID().replaceAll('-', '');
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.name === databaseName && databaseName.startsWith('toolshare_api_test_')) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await mongoose.connect(process.env.TEST_MONGO_URI, {dbName: databaseName, serverSelectionTimeoutMS: 5000});
  assert.ok((await mongoose.connection.db.admin().command({hello: 1})).setName);
  await Promise.all(Object.values(mongoose.models).map(Model => Model.init()));
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(method, path, token, body, expected = 200) {
    const response = await fetch(base + '/api' + path, {
      method,
      headers: {'Content-Type': 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {})},
      ...(body === undefined ? {} : {body: JSON.stringify(body)}),
    });
    const result = await response.json();
    assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(result)}`);
    return result;
  }
  const password = 'Test-password-123';
  const hash = await bcrypt.hash(password, 4);
  const admin = await Utilisateur.create({nom: 'Admin', prenom: 'Test', email: 'admin@example.com', motDePasseHash: hash, role: 'ADMIN'});
  const login = async email => (await request('POST', '/auth/login', null, {email, motDePasse: password})).token;
  const adminToken = await login(admin.email);
  let store, otherStore, manager, managerToken, client, clientToken, otherToken, equipment, otherEquipment, booking;
  const future = hours => new Date(Date.now() + hours * 3600000).toISOString();
  const bookingBody = (overrides = {}) => ({materielId: equipment._id, magasinId: store._id, dateDebut: future(24), dureeHeures: 1, ...overrides});
  const advanceToStart = async id => {
    // Simulate elapsed time without delaying the suite or altering the process clock.
    await Reservation.collection.updateOne({_id: new mongoose.Types.ObjectId(id)}, {$set: {dateDebut: new Date(Date.now() - 60000), dateFin: new Date(Date.now() + 3600000), dureeHeures: 2}});
  };

  await t.test('admin creates and edits stores, duplicate queries and invalid ids are rejected', async () => {
    store = (await request('POST', '/magasins', adminToken, {nom: 'Central', site: 'Safi', adresse: 'Rue 1'}, 201)).data;
    otherStore = (await request('POST', '/magasins', adminToken, {nom: 'Nord', site: 'Casa', adresse: 'Rue 2'}, 201)).data;
    assert.equal((await request('PATCH', `/magasins/${store._id}`, adminToken, {nom: 'Central modifie'})).data.nom, 'Central modifie');
    await request('POST', '/magasins', adminToken, {nom: '  ', site: 'x', adresse: 'x'}, 400);
    await request('GET', '/magasins/not-an-id', adminToken, undefined, 400);
    await request('GET', '/magasins?page=0', adminToken, undefined, 400);
    await request('GET', '/magasins?q=a&q=b', adminToken, undefined, 400);
    await request('PATCH', `/magasins/${store._id}`, adminToken, {actif: 'false'}, 400);
  });

  await t.test('authorized account creation, manager assignment and safe account responses', async () => {
    manager = (await request('POST', '/utilisateurs', adminToken, {nom: 'Manager', prenom: 'Test', email: 'manager@example.com', motDePasse: password, role: 'GESTIONNAIRE', magasinId: store._id}, 201)).user;
    client = (await request('POST', '/auth/register', adminToken, {nom: 'Client', prenom: 'Test', email: ' CLIENT@example.com ', motDePasse: password}, 201)).user;
    await request('POST', '/utilisateurs', adminToken, {nom: 'Autre', prenom: 'Client', email: 'other@example.com', motDePasse: password}, 201);
    managerToken = await login(manager.email);
    clientToken = await login(client.email);
    otherToken = await login('other@example.com');
    assert.equal(client.email, 'client@example.com');
    assert.equal(client.motDePasseHash, undefined);
    assert.equal(client.tokenVersion, undefined);
    await request('POST', '/utilisateurs', clientToken, {}, 403);
    await request('GET', '/utilisateurs', managerToken, undefined, 403);
    await request('POST', '/auth/register', managerToken, {role: 'GESTIONNAIRE'}, 403);
    const users = await request('GET', '/utilisateurs?role=GESTIONNAIRE', adminToken);
    assert.equal(users.pagination.total, 1);
    assert.equal(users.data[0].magasinId._id, store._id);
    assert.equal(users.data[0].motDePasseHash, undefined);
  });

  await t.test('catalog CRUD, search, pagination and manager store restrictions', async () => {
    equipment = (await request('POST', '/materiels', managerToken, {reference: 'PER-001', nom: 'Perceuse', categorie: 'Percage', magasinId: store._id}, 201)).data;
    otherEquipment = (await request('POST', '/materiels', adminToken, {reference: 'PER-002', nom: 'Autre perceuse', categorie: 'Percage', magasinId: otherStore._id}, 201)).data;
    await request('POST', '/materiels', managerToken, {reference: 'NO', nom: 'Interdit', categorie: 'x', magasinId: otherStore._id}, 403);
    await request('PATCH', `/materiels/${otherEquipment._id}`, managerToken, {nom: 'Interdit'}, 403);
    await request('GET', `/materiels/${otherEquipment._id}`, managerToken, undefined, 403);
    await request('POST', '/magasins', clientToken, {}, 403);
    await request('POST', '/materiels', clientToken, {}, 403);
    assert.equal((await request('GET', '/magasins', managerToken)).pagination.total, 1);
    const catalog = await request('GET', '/materiels?q=perceuse&categorie=Percage&limit=1&page=2', clientToken);
    assert.equal(catalog.pagination.total, 2);
    assert.equal(catalog.data.length, 1);
    assert.ok(catalog.data[0].magasinId.nom);
    assert.equal(catalog.data[0].reservationVersion, undefined);
    assert.equal((await request('GET', '/materiels?q=%2E%2A', clientToken)).pagination.total, 0);
    assert.equal((await request('GET', '/materiels', managerToken)).pagination.total, 1);
    await request('PATCH', `/materiels/${equipment._id}`, managerToken, {description: 'Description test'});
    await request('PATCH', `/materiels/${equipment._id}`, managerToken, {magasinId: otherStore._id}, 400);
  });

  await t.test('invalid bookings are rejected and ownership cannot be supplied by clients', async () => {
    for (const overrides of [
      {dureeHeures: 0}, {dureeHeures: -1}, {dureeHeures: '1'}, {dateDebut: '2020-01-01T00:00:00Z'},
      {dateDebut: '2030-01-01T12:00'}, {dateDebut: '2030-02-31T12:00:00Z'}, {dateDebut: '2030-01-01T24:00:00Z'},
      {materielId: 'invalid'}, {magasinId: otherStore._id}, {utilisateurId: admin._id},
    ]) await request('POST', '/reservations', clientToken, bookingBody(overrides), 400);
    await request('POST', '/reservations', managerToken, bookingBody(), 403);
    assert.equal(await Reservation.countDocuments(), 0);
  });

  await t.test('simultaneous overlapping bookings yield one success and explicit conflicts', async () => {
    const body = bookingBody();
    const responses = await Promise.all(Array.from({length: 6}, () => fetch(base + '/api/reservations', {
      method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${clientToken}`}, body: JSON.stringify(body),
    })));
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409, 409, 409, 409, 409]);
    for (const response of responses) {
      const json = await response.json();
      if (response.status === 201) booking = json.data;
      else assert.equal(json.code, 'RESERVATION_CONFLICT');
    }
    assert.equal(await Reservation.countDocuments(), 1);
    const query = new URLSearchParams({dateDebut: body.dateDebut, dureeHeures: '1'});
    assert.equal((await request('GET', `/materiels/${equipment._id}/disponibilite?${query}`, clientToken)).data.disponible, false);
    const adjacent = await request('POST', '/reservations', clientToken, bookingBody({dateDebut: booking.dateFin}), 201);
    assert.equal(adjacent.data.statut, 'CONFIRMEE');
    await request('PATCH', `/reservations/${adjacent.data._id}/annuler`, clientToken);
    await request('PATCH', `/materiels/${equipment._id}`, managerToken, {actif: false}, 409);
  });

  await t.test('clients see only their own reservations and manager cannot see or mutate another store', async () => {
    const other = (await request('POST', '/reservations', otherToken, {materielId: otherEquipment._id, magasinId: otherStore._id, dateDebut: future(24), dureeHeures: 1}, 201)).data;
    await request('GET', `/reservations/${booking._id}`, otherToken, undefined, 404);
    await request('PATCH', `/reservations/${booking._id}/annuler`, otherToken, undefined, 404);
    await request('GET', `/reservations/${other._id}`, managerToken, undefined, 404);
    await request('PATCH', `/reservations/${other._id}/remise`, managerToken, undefined, 404);
    await request('GET', `/reservations?magasinId=${otherStore._id}`, managerToken, undefined, 403);
    await request('GET', `/reservations?utilisateurId=${admin._id}`, clientToken, undefined, 403);
    const mine = await request('GET', '/reservations?statut=CONFIRMEE&q=Perceuse', clientToken);
    assert.equal(mine.pagination.total, 1);
    assert.equal(mine.data[0].actions.annuler, true);
    assert.equal(mine.data[0].actions.remise, false);
    assert.equal((await request('GET', '/reservations?statut=CONFIRMEE', managerToken)).pagination.total, 1);
    assert.equal((await request('GET', '/reservations?statut=CONFIRMEE', adminToken)).pagination.total, 2);
  });

  await t.test('cancellation frees the slot and cannot be repeated or used after handover', async () => {
    await request('PATCH', `/reservations/${booking._id}/annuler`, clientToken);
    await request('PATCH', `/reservations/${booking._id}/annuler`, clientToken, undefined, 409);
    await request('PATCH', `/reservations/${booking._id}/retour`, managerToken, {etatRetour: 'BON'}, 409);
    booking = (await request('POST', '/reservations', clientToken, bookingBody({dateDebut: booking.dateDebut}), 201)).data;
    await request('PATCH', `/reservations/${booking._id}/remise`, managerToken, undefined, 409);
    await advanceToStart(booking._id);
    await request('PATCH', `/reservations/${booking._id}/annuler`, clientToken, undefined, 409);
    await request('PATCH', `/reservations/${booking._id}/remise`, clientToken, undefined, 403);
    const loan = (await request('PATCH', `/reservations/${booking._id}/remise`, managerToken)).data;
    assert.equal(loan.statut, 'EN_COURS');
    assert.ok(loan.dateSortieReelle);
    assert.equal(loan.actions.retour, true);
    await request('PATCH', `/reservations/${booking._id}/remise`, managerToken, undefined, 409);
    await request('PATCH', `/reservations/${booking._id}/annuler`, clientToken, undefined, 409);
    assert.equal(await Mouvement.countDocuments({reservationId: booking._id, type: 'SORTIE'}), 1);
  });

  await t.test('return failure rolls back booking, movement and equipment in one transaction', async () => {
    const original = Mouvement.prototype.save;
    const mock = t.mock.method(Mouvement.prototype, 'save', async function(options) {
      await original.call(this, options);
      throw new Error('Simulated movement write failure');
    });
    const log = t.mock.method(console, 'error', () => {});
    try {
      await request('PATCH', `/reservations/${booking._id}/retour`, managerToken, {etatRetour: 'ENDOMMAGE'}, 500);
    } finally { mock.mock.restore(); log.mock.restore(); }
    assert.equal((await Reservation.findById(booking._id)).statut, 'EN_COURS');
    assert.equal((await Materiel.findById(equipment._id)).disponible, true);
    assert.equal(await Mouvement.countDocuments({reservationId: booking._id, type: 'RETOUR'}), 0);
  });

  await t.test('damaged return completes the loan, records history and blocks new bookings', async () => {
    await request('PATCH', `/reservations/${booking._id}/retour`, managerToken, {etatRetour: 'OTHER'}, 400);
    const result = (await request('PATCH', `/reservations/${booking._id}/retour`, managerToken, {etatRetour: 'ENDOMMAGE', commentaireRetour: 'Cable casse'})).data;
    assert.equal(result.statut, 'TERMINEE');
    assert.equal(result.commentaireRetour, 'Cable casse');
    assert.ok(result.dateRetourReelle);
    assert.equal((await Materiel.findById(equipment._id)).disponible, false);
    const detail = (await request('GET', `/reservations/${booking._id}`, clientToken)).data;
    assert.deepEqual(detail.mouvements.map(m => m.type), ['SORTIE', 'RETOUR']);
    assert.equal(detail.mouvements[1].commentaire, 'Cable casse');
    await request('PATCH', `/reservations/${booking._id}/retour`, managerToken, {etatRetour: 'BON'}, 409);
    assert.equal((await request('POST', '/reservations', clientToken, bookingBody({dateDebut: future(48)}), 409)).code, 'INDISPONIBLE');
    await request('PATCH', `/materiels/${equipment._id}`, managerToken, {disponible: true});
    assert.equal((await request('POST', '/reservations', clientToken, bookingBody({dateDebut: future(48)}), 201)).data.statut, 'CONFIRMEE');
  });

  await t.test('dashboards are scoped and overdue returns are counted', async () => {
    const overdue = await Reservation.findOne({materielId: otherEquipment._id, statut: 'CONFIRMEE'});
    await Reservation.collection.updateOne({_id: overdue._id}, {$set: {
      dateDebut: new Date(Date.now() - 7200000), dateFin: new Date(Date.now() - 3600000),
      dateSortieReelle: new Date(Date.now() - 7200000), statut: 'EN_COURS',
    }});
    const managerData = (await request('GET', '/dashboard', managerToken)).data;
    const adminData = (await request('GET', '/dashboard', adminToken)).data;
    assert.equal(managerData.magasins, 1);
    assert.equal(managerData.materiels, 1);
    assert.equal(managerData.utilisateurs, undefined);
    assert.equal(managerData.reservations.TERMINEE, 1);
    assert.equal(adminData.magasins, 2);
    assert.equal(adminData.utilisateurs, 4);
    assert.equal(adminData.retoursEnRetard, 1);
    assert.equal(managerData.retoursEnRetard, 0);
    await request('GET', '/dashboard', clientToken, undefined, 403);
  });

  await t.test('reassigning a manager invalidates the old session and applies the new store', async () => {
    await request('PATCH', `/utilisateurs/${client._id}/magasin`, adminToken, {magasinId: store._id}, 404);
    await request('PATCH', `/utilisateurs/${manager._id}/magasin`, adminToken, {magasinId: otherStore._id});
    await request('GET', '/magasins', managerToken, undefined, 401);
    managerToken = await login(manager.email);
    assert.equal((await request('GET', '/magasins', managerToken)).data[0]._id, otherStore._id);
    await request('GET', `/reservations/${booking._id}`, managerToken, undefined, 404);
  });

  await t.test('logout revokes tokens and expired tokens are refused', async () => {
    const expired = jwt.sign({sub: String(client._id), tokenVersion: 0}, process.env.JWT_SECRET, {expiresIn: -1});
    await request('GET', '/profile/infos', expired, undefined, 401);
    await request('POST', '/auth/logout', clientToken);
    await request('GET', '/profile/infos', clientToken, undefined, 401);
    assert.ok((await request('GET', '/profile/infos', await login(client.email))).user);
  });
});
