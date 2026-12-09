import { Body, Controller, Get, Headers, HttpException, Injectable, Param, Post } from '@nestjs/common';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { createHash } from 'node:crypto';

type Side = 'clinic' | 'lab';
type Action = 'accept' | 'publish';
type Status = 'sent' | 'accepted' | 'result_ready';
type Test = { id: string; name: string };
type Row = {
  id: string; scopeTime: string; clinicId: string; labId: string; patientId: string; patientName: string;
  clinicName: string; labName: string; tests: Test[]; status: Status; createdAt: number; createdBy: string;
  acceptedAt?: number; acceptedBy?: string; publishedAt?: number; publishedBy?: string; result?: string;
};
const root = 'clinovaBridge';
const fail = (message: string, status: number): never => { throw new HttpException({ message }, status); };
export function key(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) return fail('معرّف غير صالح', 400);
  return value;
}
const values = <T>(object: Record<string, T> | null | undefined): [string, T][] => Object.entries(object || {});
const isKey = (value: string) => /^[a-zA-Z0-9_-]{1,128}$/.test(value);
function cappedText(value: unknown, max: number, error: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) return fail(error, 400);
  return value.trim();
}
export function testIds(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 20) return fail('اختر من ١ إلى ٢٠ تحليلًا', 400);
  const ids = value.map(key);
  if (new Set(ids).size !== ids.length) return fail('لا تكرر التحليل في نفس الطلب', 400);
  return ids;
}
export function orderKey(clinicId: string, patientId: string, requestId: string) {
  return createHash('sha256').update(JSON.stringify([clinicId, patientId, requestId])).digest('hex');
}
export function nextOrder(row: Row | null, action: Action, result: unknown, uid: string, now: number): Row {
  if (!row) return fail('الطلب غير موجود', 404);
  if (action === 'accept' && row.status === 'accepted') return row;
  if (action === 'publish' && row.status === 'result_ready' && row.result === result) return row;
  if (action === 'accept' && row.status === 'sent') return { ...row, status: 'accepted', acceptedAt: now, acceptedBy: uid };
  if (action === 'publish' && row.status === 'accepted') return {
    ...row, status: 'result_ready', publishedAt: now, publishedBy: uid,
    result: cappedText(result, 4000, 'أدخل النتيجة المعتمدة (بحد أقصى ٤٠٠٠ حرف)'),
  };
  return fail('لا يمكن تنفيذ الإجراء في حالة الطلب الحالية', 409);
}
const DTO = (r: Row, side: Side) => ({
  id: r.id, labId: r.labId, labName: r.labName, status: r.status, tests: r.tests, createdAt: r.createdAt,
  ...(side === 'lab' ? { clinicName: r.clinicName, patientName: r.patientName } : {}),
  ...(r.status === 'result_ready' ? { result: r.result, publishedAt: r.publishedAt } : {}),
});
const ordered = (rows: Row[]) => rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
type Config = { clinicProject: string; clinicDb: string; labProject: string; labDb: string };
function config(): Config {
  const { BRIDGE_CLINOVA_PROJECT_ID: clinicProject, BRIDGE_CLINOVA_DATABASE_URL: clinicDb,
    BRIDGE_LABNOVA_PROJECT_ID: labProject, BRIDGE_LABNOVA_DATABASE_URL: labDb } = process.env;
  if (process.env.CLINOVA_BRIDGE_ENABLED !== 'true' || !clinicProject || !clinicDb || !labProject || !labDb || clinicProject === labProject || clinicDb === labDb) {
    return fail('تكامل المعمل غير متاح حاليًا', 503);
  }
  return { clinicProject, clinicDb, labProject, labDb };
}

@Injectable()
export class ClinovaBridgeService {
  private app(side: Side) {
    const c = config();
    const name = 'clinova-labnova-bridge-' + side;
    return getApps().find(a => a.name === name) || initializeApp({
      credential: applicationDefault(),
      projectId: side === 'clinic' ? c.clinicProject : c.labProject,
      databaseURL: side === 'clinic' ? c.clinicDb : c.labDb,
    }, name);
  }

  async identity(side: Side, bearer?: string): Promise<string> {
    const app = this.app(side);
    if (!bearer?.startsWith('Bearer ') || bearer.length > 8192) return fail('سجّل الدخول مرة أخرى', 401);
    try {
      return key((await getAuth(app).verifyIdToken(bearer.slice(7), true)).uid);
    } catch {
      return fail('سجّل الدخول مرة أخرى', 401);
    }
  }

  private db() { return getDatabase(this.app('lab')); }
  private clinicDb() { return getDatabase(this.app('clinic')); }
  async clinicAccess(clinicId: string, uid: string) {
    const [permission, staffProfile] = await Promise.all([
      this.db().ref(`${root}/clinicUsers/${clinicId}/${uid}`).get(),
      this.clinicDb().ref(`users/${uid}`).get(),
    ]);
    const profile = staffProfile.val();
    if (permission.val()?.active !== true || profile?.clinicId !== clinicId || profile?.status !== 'active' || profile?.active === false || profile?.disabled === true) {
      return fail('الحساب غير مفعّل لطلبات هذه العيادة', 403);
    }
  }

  async labAccess(labId: string, uid: string, admin = false) {
    const s = (await this.db().ref(`labMembers/${labId}/${uid}`).get()).val();
    if (s?.active !== true || (s.role !== 'admin' && (admin || s.role !== 'reception'))) return fail('لا توجد صلاحية لهذا الإجراء', 403);
  }

  async labs(clinicId: string) {
    const s = await this.db().ref(`${root}/links/${clinicId}`).get();
    return values<{ active?: boolean; labName?: string }>(s.val()).filter(([id, v]) => isKey(id) && v?.active === true)
      .map(([id, v]) => ({ id, name: typeof v.labName === 'string' && v.labName.trim() ? v.labName : id }));
  }

  async catalog(labId: string): Promise<Test[]> {
    const s = await this.db().ref(`labs/${labId}/tests`).get();
    return values<{ active?: boolean; name_en?: string; name_ar?: string }>(s.val())
      .filter(([id, v]) => isKey(id) && v && v.active !== false && (typeof v.name_ar === 'string' || typeof v.name_en === 'string'))
      .map(([id, v]) => ({ id, name: (v.name_ar || v.name_en || '').trim() })).filter(t => t.name).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }

  private async link(clinicId: string, labId: string) {
    const v = (await this.db().ref(`${root}/links/${clinicId}/${labId}`).get()).val();
    if (v?.active !== true) return fail('المعمل غير مرتبط بهذه العيادة', 403);
    return { clinicName: typeof v.clinicName === 'string' ? v.clinicName : clinicId, labName: typeof v.labName === 'string' ? v.labName : labId };
  }

  async clinicCatalog(clinicId: string, labId: string) {
    await this.link(clinicId, labId);
    return this.catalog(labId);
  }

  async create(clinicId: string, patientId: string, uid: string, input: Record<string, unknown> | undefined) {
    const labId = key(input?.labId);
    const requestId = key(input?.requestId);
    const ids = testIds(input?.testIds);
    const link = await this.link(clinicId, labId);
    const id = orderKey(clinicId, patientId, requestId);
    const target = this.db().ref(`${root}/orders/${labId}/${id}`);
    const sameOrder = (row: Row) => row.clinicId === clinicId && row.patientId === patientId && row.labId === labId
      && [...row.tests.map(t => t.id)].sort().join(',') === [...ids].sort().join(',');
    const existing = (await target.get()).val() as Row | null;
    if (existing) {
      if (!sameOrder(existing)) return fail('الطلب موجود باختيارات مختلفة', 409);
      return DTO(existing, 'clinic');
    }
    const [patient, selectedCatalog] = await Promise.all([
      this.clinicDb().ref(`clinics/${clinicId}/patients/${patientId}`).get(),
      this.catalog(labId),
    ]);
    const patientName = patient.val()?.name;
    if (typeof patientName !== 'string' || !patientName.trim() || patientName.length > 180) return fail('تعذّر العثور على بيانات المريض', 404);
    const catalog = new Map(selectedCatalog.map(t => [t.id, t]));
    const selected = ids.map(i => catalog.get(i));
    if (selected.some(v => !v)) return fail('أحد التحاليل المختارة غير متاح', 400);
    const createdAt = Date.now();
    const row: Row = { id, scopeTime: clinicId + ':' + patientId + ':' + String(createdAt).padStart(15, '0'), clinicId, patientId, labId, ...link,
      patientName: patientName.trim(), tests: selected as Test[], status: 'sent', createdAt, createdBy: uid };
    const { snapshot } = await target.transaction((current: Row | null) => current || row);
    const result = snapshot.val() as Row;
    if (!sameOrder(result)) return fail('الطلب موجود باختيارات مختلفة', 409);
    return DTO(result, 'clinic');
  }

  async patientOrders(clinicId: string, patientId: string) {
    const labs = await this.labs(clinicId);
    const batches = await Promise.all(labs.map(async ({ id }) => {
      const prefix = clinicId + ':' + patientId + ':';
      const s = await this.db().ref(`${root}/orders/${id}`).orderByChild('scopeTime').startAt(prefix).endAt(prefix + '\uf8ff').limitToLast(50).get();
      return values<Row>(s.val()).map(([, row]) => row);
    }));
    return ordered(batches.flat()).map(row => DTO(row, 'clinic'));
  }

  async labOrders(labId: string) {
    const s = await this.db().ref(`${root}/orders/${labId}`).orderByChild('createdAt').limitToLast(50).get();
    return ordered(values<Row>(s.val()).map(([, row]) => row)).map(row => DTO(row, 'lab'));
  }

  async act(labId: string, id: string, uid: string, action: Action, result: unknown) {
    const target = this.db().ref(`${root}/orders/${labId}/${id}`);
    const previous = (await target.get()).val() as Row | null;
    if (!previous || previous.labId !== labId) return fail('الطلب غير موجود', 404);
    const prepared = action === 'publish' ? cappedText(result, 4000, 'أدخل النتيجة المعتمدة (بحد أقصى ٤٠٠٠ حرف)') : null;
    const now = Date.now();
    nextOrder(previous, action, prepared, uid, now);
    // RTDB transactions may start with a stale or empty local cache. Retry with
    // the server snapshot rather than rejecting before the compare-and-set.
    const { snapshot, committed } = await target.transaction((current: Row | null) => {
      const row = current || previous;
      if (row.labId !== labId) return undefined;
      try { return nextOrder(row, action, prepared, uid, now); }
      catch { return undefined; }
    });
    if (!committed) return fail('الطلب اتغيّر. حدّث الصفحة وحاول مرة أخرى', 409);
    return DTO(snapshot.val(), 'lab');
  }
}

@Controller('bridge/v1')
export class ClinovaBridgeController {
  constructor(private readonly bridge: ClinovaBridgeService) {}
  private async clinic(id: string, auth?: string) {
    const uid = await this.bridge.identity('clinic', auth);
    await this.bridge.clinicAccess(key(id), uid);
    return uid;
  }
  @Get('clinics/:clinicId/labs') async labs(@Param('clinicId') clinicId: string, @Headers('authorization') auth?: string) {
    await this.clinic(clinicId, auth);
    return this.bridge.labs(clinicId);
  }
  @Get('clinics/:clinicId/labs/:labId/tests') async tests(@Param('clinicId') clinicId: string, @Param('labId') labId: string, @Headers('authorization') auth?: string) {
    await this.clinic(clinicId, auth);
    return this.bridge.clinicCatalog(clinicId, key(labId));
  }
  @Get('clinics/:clinicId/patients/:patientId/orders') async orders(@Param('clinicId') clinicId: string, @Param('patientId') id: string, @Headers('authorization') auth?: string) {
    await this.clinic(clinicId, auth);
    return this.bridge.patientOrders(clinicId, key(id));
  }
  @Post('clinics/:clinicId/patients/:patientId/orders') async create(@Param('clinicId') clinicId: string, @Param('patientId') id: string,
    @Headers('authorization') auth: string, @Body() body: Record<string, unknown>) {
    const uid = await this.clinic(clinicId, auth);
    return this.bridge.create(clinicId, key(id), uid, body);
  }
  @Get('labs/:labId/orders') async inbox(@Param('labId') labId: string, @Headers('authorization') auth?: string) {
    const uid = await this.bridge.identity('lab', auth);
    await this.bridge.labAccess(key(labId), uid);
    return this.bridge.labOrders(labId);
  }
  @Post('labs/:labId/orders/:id/:action') async act(@Param('labId') labId: string, @Param('id') id: string, @Param('action') action: string,
    @Headers('authorization') auth: string, @Body() body: Record<string, unknown>) {
    const uid = await this.bridge.identity('lab', auth);
    if (action !== 'accept' && action !== 'publish') return fail('إجراء غير معروف', 404);
    await this.bridge.labAccess(key(labId), uid, action === 'publish');
    return this.bridge.act(labId, key(id), uid, action, body?.result);
  }
}
