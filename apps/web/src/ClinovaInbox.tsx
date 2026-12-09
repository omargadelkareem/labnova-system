import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';

type Test = { id: string; name: string };
type Order = { id: string; patientName: string; clinicName: string; tests: Test[]; status: 'sent'|'accepted'|'result_ready'; result?: string };
const baseUrl: string = (import.meta.env.VITE_CLINOVA_BRIDGE_URL || '').replace(/\/+$/, '');
const labels = { sent: 'بانتظار الاستلام', accepted: 'تم الاستلام', result_ready: 'النتيجة معتمدة' };
const style = { background: '#fff', padding: 20, borderRadius: 12, marginTop: 18 };
const button = { background: '#087e76', color: '#fff', border: 0, borderRadius: 7, padding: '8px 14px', cursor: 'pointer' };

async function request<T>(user: User, path: string, data?: Record<string, string>): Promise<T> {
  const token = await user.getIdToken();
  const response = await fetch(baseUrl + '/bridge/v1' + path, {
    method: data ? 'POST' : 'GET', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, ...(data ? { 'Content-Type': 'application/json' } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(response.status >= 500 ? 'خدمة الربط غير متاحة حاليًا' : (payload?.message || 'تعذّر تنفيذ الطلب'));
  }
  return response.json();
}

export default function ClinovaInbox({ user, labId, role }: { user: User; labId: string; role: string }) {
  const [rows, setRows] = useState<Order[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState('');
  const [result, setResult] = useState('');
  const path = '/labs/' + encodeURIComponent(labId) + '/orders';
  const load = useCallback(() => request<Order[]>(user, path), [user, path]);

  useEffect(() => {
    if (!baseUrl) return;
    let live = true;
    load().then(items => { if (live) setRows(items); }).catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [load]);

  if (!baseUrl) return <section style={style}><h2>طلبات Clinova</h2><p>الربط غير مفعّل على هذه النسخة.</p></section>;

  async function refresh() {
    setBusy(true); setError('');
    try { setRows(await load()); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function act(row: Order, action: 'accept' | 'publish') {
    if (action === 'publish' && !result.trim()) return;
    setBusy(true); setError('');
    try {
      const changed = await request<Order>(user, path + '/' + encodeURIComponent(row.id) + '/' + action, action === 'publish' ? { result: result.trim() } : {});
      setRows(previous => previous.map(item => item.id === changed.id ? changed : item));
      if (action === 'publish') { setResult(''); setActive(''); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return <section style={style} aria-label="طلبات Clinova">
    <h2>طلبات التحاليل من Clinova</h2>
    <button type="button" style={button} disabled={busy} onClick={refresh}>تحديث الطلبات</button>
    {error && <p role="alert">{error}</p>}
    {!rows.length && !error && <p>لا توجد طلبات من العيادات.</p>}
    {rows.map(row => <article key={row.id} style={{ borderBottom: '1px solid #e3e9ec', marginTop: 16, paddingBottom: 12 }}>
      <h3>{row.patientName} · {row.clinicName}</h3>
      <p>{row.tests.map(t => t.name).join('، ')} • {labels[row.status]}</p>
      {row.status === 'sent' && <button style={button} type="button" disabled={busy} onClick={() => act(row, 'accept')}>استلام الطلب</button>}
      {row.status === 'accepted' && role === 'admin' && (active !== row.id
        ? <button style={button} type="button" disabled={busy} onClick={() => { setActive(row.id); setResult(''); }}>إدخال نتيجة معتمدة</button>
        : <form onSubmit={e => { e.preventDefault(); void act(row, 'publish'); }}>
          <label style={{ display: 'grid', gap: 6 }}>النتيجة النهائية التي ستُرسل للعيادة<textarea required rows={5} maxLength={4000} value={result} onChange={e => setResult(e.target.value)} /></label>
          <button style={button} disabled={busy || !result.trim()}>اعتماد النتيجة وإرسالها</button>{' '}
          <button type="button" disabled={busy} onClick={() => { setActive(''); setResult(''); }}>إلغاء</button>
        </form>)}
      {row.status === 'result_ready' && <p style={{ whiteSpace: 'pre-wrap' }}>{row.result}</p>}
    </article>)}
  </section>;
}
