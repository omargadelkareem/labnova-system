require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { Module, HttpException } = require('@nestjs/common');
const { ClinovaBridgeController, ClinovaBridgeService, nextOrder, testIds } = require('../dist/clinova-bridge');

function fakeDb(tree) {
  function at(path) { return path.split('/').reduce((node, key) => node?.[key], tree); }
  function put(path, value) {
    const parts = path.split('/');
    const leaf = parts.pop();
    const parent = parts.reduce((node, name) => node[name] ||= {}, tree);
    parent[leaf] = value;
  }
  const snap = value => ({ val: () => value == null ? null : structuredClone(value) });
  return { ref(path) {
    const query = {};
    const ref = {
      orderByChild(field) { query.field = field; return ref; },
      startAt(value) { query.start = value; return ref; },
      endAt(value) { query.end = value; return ref; },
      limitToLast(value) { query.limit = value; return ref; },
      async get() {
        let value = at(path);
        if (query.field) {
          const field = query.field;
          value = Object.fromEntries(Object.entries(value || {}).filter(([, row]) =>
            (query.start == null || row[field] >= query.start) && (query.end == null || row[field] <= query.end))
            .sort(([, a], [, b]) => a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0).slice(-query.limit));
        }
        return snap(value);
      },
      async transaction(change) {
        const value = change(snap(at(path)).val());
        if (value === undefined) return { committed: false, snapshot: snap(at(path)) };
        put(path, structuredClone(value));
        return { committed: true, snapshot: snap(value) };
      },
    };
    return ref;
  } };
}

test('order validation and terminal state', () => {
  assert.throws(() => testIds(['a', 'a']), e => e.getStatus() === 400);
  assert.throws(() => testIds(['x/y']), e => e.getStatus() === 400);
  assert.throws(() => nextOrder({ status: 'sent' }, 'publish', 'test', 'admin', 10), e => e.getStatus() === 409);
  assert.throws(() => nextOrder({ status: 'accepted' }, 'publish', ' ', 'admin', 10), e => e.getStatus() === 400);
  const ready = nextOrder({ status: 'accepted' }, 'publish', ' Ready ', 'admin', 10);
  assert.equal(ready.result, 'Ready');
  assert.equal(ready.publishedBy, 'admin');
  assert.throws(() => nextOrder(ready, 'publish', 'changed', 'admin', 11), e => e.getStatus() === 409);
});

test('HTTP flow: clinic sends, lab accepts, admin publishes, clinic sees only its own result', async () => {
  const tree = {
    clinovaBridge: {
      clinicUsers: { clinic_a: { doctor: { active: true }, disabled: { active: true } }, clinic_b: { other: { active: true } } },
      links: { clinic_a: { lab_a: { active: true, clinicName: 'Demo clinic', labName: 'Demo lab' } }, clinic_b: { lab_a: { active: true } } },
    },
    labs: { lab_a: { tests: { cbc: { name_en: 'CBC', active: true }, retired: { name_en: 'Old', active: false } } } },
    labMembers: { lab_a: { receiver: { active: true, role: 'reception' }, admin: { active: true, role: 'admin' } },
      lab_b: { receiver_b: { active: true, role: 'reception' } } },
  };
  const clinicTree = {
    users: { doctor: { clinicId: 'clinic_a', status: 'active' }, disabled: { clinicId: 'clinic_a', status: 'inactive' }, other: { clinicId: 'clinic_b', status: 'active' } },
    clinics: { clinic_a: { patients: { patient_a: { name: 'Synthetic patient', phone: 'not shared' } } } },
  };
  // Firebase Auth and RTDB are replaced here; the Nest routes and service logic are real.
  const service = new ClinovaBridgeService();
  service.db = () => fakeDb(tree);
  service.clinicDb = () => fakeDb(clinicTree);
  service.identity = async (side, bearer) => {
    const users = side === 'clinic' ? ['doctor','disabled','other'] : ['receiver','admin','receiver_b'];
    const uid = bearer?.split(' ')[1];
    if (!users.includes(uid)) throw new HttpException('Unauthorized', 401);
    return uid;
  };
  class TestModule {}
  Module({ controllers: [ClinovaBridgeController], providers: [{ provide: ClinovaBridgeService, useValue: service }] })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl() + '/bridge/v1';
  const patient = '/clinics/clinic_a/patients/patient_a/orders';
  const inbox = '/labs/lab_a/orders';
  async function request(path, user, body) {
    const response = await fetch(url + path, { method: body ? 'POST' : 'GET', headers: {
      ...(user ? { Authorization: 'Bearer ' + user } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  }
  try {
    assert.equal((await request(patient)).status, 401);
    assert.equal((await request(patient, 'other')).status, 403);
    assert.equal((await request(patient, 'disabled')).status, 403);
    assert.deepEqual((await request('/clinics/clinic_a/labs', 'doctor')).body, [{ id: 'lab_a', name: 'Demo lab' }]);
    assert.deepEqual((await request('/clinics/clinic_a/labs/lab_a/tests', 'doctor')).body, [{ id: 'cbc', name: 'CBC' }]);
    const payload = { labId: 'lab_a', testIds: ['cbc'], requestId: 'retry-id' };
    assert.equal((await request(patient, 'doctor', { ...payload, labId: 'lab_b' })).status, 403);
    assert.equal((await request(patient, 'doctor', { ...payload, testIds: ['retired'] })).status, 400);
    const created = await request(patient, 'doctor', payload);
    assert.equal(created.status, 201);
    assert.equal(created.body.status, 'sent');
    assert.equal((await request(patient, 'doctor', payload)).body.id, created.body.id);
    const order = inbox + '/' + created.body.id;
    assert.equal((await request(order + '/publish', 'admin', { result: 'not yet' })).status, 409);
    assert.equal((await request(inbox, 'receiver_b')).status, 403);
    assert.equal((await request('/labs/lab_b/orders/' + created.body.id + '/accept', 'receiver_b', {})).status, 404);
    assert.equal((await request(inbox, 'receiver')).body.length, 1);
    const labOrder = (await request(inbox, 'receiver')).body[0];
    assert.equal(labOrder.patientName, 'Synthetic patient');
    assert.equal(labOrder.phone, undefined);
    assert.equal((await request(order + '/accept', 'receiver', {})).body.status, 'accepted');
    assert.equal((await request(order + '/publish', 'receiver', { result: 'fake' })).status, 403);
    assert.equal((await request(patient, 'doctor')).body[0].result, undefined);
    const report = { result: 'Synthetic result only' };
    assert.equal((await request(order + '/publish', 'admin', report)).body.status, 'result_ready');
    assert.equal((await request(order + '/publish', 'admin', report)).status, 201);
    assert.equal((await request(order + '/publish', 'admin', { result: 'altered' })).status, 409);
    const visible = (await request(patient, 'doctor')).body;
    assert.equal(visible.length, 1);
    assert.equal(visible[0].result, report.result);
    assert.equal(visible[0].acceptedBy, undefined);
    assert.deepEqual((await request('/clinics/clinic_b/patients/patient_a/orders', 'other')).body, []);
    assert.deepEqual((await request('/clinics/clinic_a/patients/another/orders', 'doctor')).body, []);
  } finally { await app.close(); }
});
