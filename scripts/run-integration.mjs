import {spawn} from 'node:child_process';
import {mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import mongoose from 'mongoose';

const testFiles = (await readdir(new URL('../test/', import.meta.url)))
  .filter(name => name.endsWith('.test.js')).map(name => `test/${name}`);
const testEnv = {...process.env, JWT_SECRET: process.env.JWT_SECRET || 'isolated-integration-test-secret'};

// Use an existing replica set, or launch an isolated local mongod. No download.
if (process.env.TEST_MONGO_URI) {
  const test = spawn(process.execPath, ['--test', ...testFiles], {stdio: 'inherit', windowsHide: true, env: testEnv});
  process.exitCode = await new Promise(resolve => test.once('exit', code => resolve(code ?? 1)));
} else {
  const binary = process.env.MONGOD_BINARY || 'mongod';
  const directory = await mkdtemp(join(tmpdir(), 'toolshare-integration-'));
  const portFinder = createServer();
  await new Promise(resolve => portFinder.listen(0, '127.0.0.1', resolve));
  const port = portFinder.address().port;
  await new Promise(resolve => portFinder.close(resolve));
  const uri = `mongodb://127.0.0.1:${port}/?directConnection=true`;
  let startupError;
  const mongo = spawn(binary, ['--dbpath', directory, '--port', String(port), '--bind_ip', '127.0.0.1', '--replSet', 'toolshare_test'], {stdio: 'ignore', windowsHide: true});
  mongo.once('error', error => { startupError = error; });
  const client = new mongoose.mongo.MongoClient(uri, {serverSelectionTimeoutMS: 500});
  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      if (startupError) throw new Error(`mongod inaccessible. Set MONGOD_BINARY or TEST_MONGO_URI. ${startupError.message}`);
      if (mongo.exitCode !== null) throw new Error(`mongod exited (${mongo.exitCode}).`);
      try { await client.connect(); ready = true; break; } catch { await delay(100); }
    }
    if (!ready) throw new Error('MongoDB startup timed out.');
    await client.db('admin').command({replSetInitiate: {_id: 'toolshare_test', members: [{_id: 0, host: `127.0.0.1:${port}`}]}});
    ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if ((await client.db('admin').command({hello: 1})).isWritablePrimary) { ready = true; break; }
      await delay(100);
    }
    if (!ready) throw new Error('Replica set election timed out.');
    const test = spawn(process.execPath, ['--test', ...testFiles], {
      stdio: 'inherit', windowsHide: true,
      env: {...testEnv, TEST_MONGO_URI: `${uri}&replicaSet=toolshare_test`},
    });
    process.exitCode = await new Promise(resolve => test.once('exit', code => resolve(code ?? 1)));
  } finally {
    await client.close();
    if (mongo.exitCode === null && !startupError) {
      const stopped = new Promise(resolve => mongo.once('exit', resolve));
      mongo.kill();
      await stopped;
    }
    // Only the directory created above is removed, never an existing MongoDB path.
    if (resolve(directory).startsWith(resolve(tmpdir()) + '\\') || resolve(directory).startsWith(resolve(tmpdir()) + '/')) {
      await rm(directory, {recursive: true, force: true, maxRetries: 5, retryDelay: 200});
    }
  }
}
