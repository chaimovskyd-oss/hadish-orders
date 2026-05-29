'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Archive, CalendarDays, CheckCircle2,
  Download, FileText, ImageIcon, Loader2, Package,
  Plus, Save, Search, Truck, Upload, Wifi, WifiOff, X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';

/* ─────────────────────────── Types ─────────────────────────── */
type DeliveryType   = 'pickup' | 'shipping';
type PaymentStatus  = 'unpaid' | 'partial' | 'paid';
type FileKind       = 'design' | 'childrenPhotos' | 'namesList' | 'other';
type OrderStatus    = 'new' | 'waiting' | 'design' | 'print' | 'production' | 'readyPickup' | 'readyShipping' | 'closed';

type Item = { id: string; name: string; qty: number; inStock: boolean; note?: string };
type Attachment = {
  id: string; kind: FileKind; name: string; type: string; size: number;
  note?: string; protected: boolean; dataUrl?: string;
  encrypted?: { iv: string; salt: string; data: string };
  createdAt: string;
};
type Checklist = {
  stockReady: boolean; designReady: boolean; namesReady: boolean;
  photosReady: boolean; pagesPrinted: boolean; productsReady: boolean;
  productsPacked: boolean; cartonPacked: boolean;
  deliveryNotePrinted: boolean; pickupMessageSent: boolean;
};
type Order = {
  id: string; customerName: string; kindergartenName: string; phone: string;
  deliveryType: DeliveryType; dueDate: string; status: OrderStatus;
  designDescription: string; notes: string; paymentStatus: PaymentStatus;
  totalPrice: string; items: Item[]; files: Attachment[];
  checklist: Checklist; createdAt: string; updatedAt: string;
};

/* Row shape in Supabase (snake_case) */
type DbRow = {
  id: string; customer_name: string; kindergarten_name: string; phone: string;
  delivery_type: string; due_date: string; status: string;
  design_description: string; notes: string; payment_status: string;
  total_price: string; items: Item[]; files: Attachment[];
  checklist: Checklist; created_at: string; updated_at: string;
};

/* ─────────────────────────── Helpers ─────────────────────────── */
const emptyChecklist: Checklist = {
  stockReady: false, designReady: false, namesReady: false, photosReady: false,
  pagesPrinted: false, productsReady: false, productsPacked: false,
  cartonPacked: false, deliveryNotePrinted: false, pickupMessageSent: false,
};

const checklistLabels: { key: keyof Checklist; label: string; shippingOnly?: boolean; pickupOnly?: boolean }[] = [
  { key: 'stockReady',          label: 'יש את המוצרים במלאי' },
  { key: 'designReady',         label: 'יש עיצוב / עיצוב אושר' },
  { key: 'namesReady',          label: 'יש רשימת שמות' },
  { key: 'photosReady',         label: 'יש תמונות ילדים' },
  { key: 'pagesPrinted',        label: 'דפים הודפסו' },
  { key: 'productsReady',       label: 'מוצרים מוכנים' },
  { key: 'productsPacked',      label: 'מוצרים ארוזים' },
  { key: 'cartonPacked',        label: 'ארוז בקרטון',                   shippingOnly: true },
  { key: 'deliveryNotePrinted', label: 'הודפסה תעודת משלוח',            shippingOnly: true },
  { key: 'pickupMessageSent',   label: 'נשלחה הודעה ללקוח שמוכן',       pickupOnly: true },
];

const statusLabels: Record<OrderStatus, string> = {
  new: 'חדשה', waiting: 'ממתינה לחומרים', design: 'בעיצוב', print: 'בהדפסה',
  production: 'בייצור', readyPickup: 'מוכנה לאיסוף', readyShipping: 'מוכנה למשלוח', closed: 'נסגרה',
};

const fileKindLabels: Record<FileKind, string> = {
  design: 'קבצי עיצוב', childrenPhotos: 'תמונות ילדים', namesList: 'רשימת שמות', other: 'אחר',
};

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

/* ── DB mapping ── */
function toOrder(row: DbRow): Order {
  return {
    id: row.id,
    customerName: row.customer_name,
    kindergartenName: row.kindergarten_name,
    phone: row.phone,
    deliveryType: row.delivery_type as DeliveryType,
    dueDate: row.due_date,
    status: row.status as OrderStatus,
    designDescription: row.design_description,
    notes: row.notes,
    paymentStatus: row.payment_status as PaymentStatus,
    totalPrice: row.total_price,
    items: row.items ?? [],
    files: row.files ?? [],
    checklist: row.checklist ?? { ...emptyChecklist },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRow(o: Order): Omit<DbRow, 'created_at' | 'updated_at'> & { created_at: string } {
  return {
    id: o.id,
    customer_name: o.customerName,
    kindergarten_name: o.kindergartenName,
    phone: o.phone,
    delivery_type: o.deliveryType,
    due_date: o.dueDate,
    status: o.status,
    design_description: o.designDescription,
    notes: o.notes,
    payment_status: o.paymentStatus,
    total_price: o.totalPrice,
    items: o.items,
    files: o.files,
    checklist: o.checklist,
    created_at: o.createdAt,
  };
}

/* ── Crypto helpers ── */
function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}
function ab2b64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = ''; bytes.forEach(b => (bin += String.fromCharCode(b))); return btoa(bin);
}
function b642ab(b64: string): ArrayBuffer {
  const bin = atob(b64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer as ArrayBuffer;
}
function toU8(buf: ArrayBuffer): Uint8Array<ArrayBuffer> {
  return new Uint8Array(buf) as Uint8Array<ArrayBuffer>;
}
async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encryptText(text: string, password: string) {
  const salt = toU8(crypto.getRandomValues(new Uint8Array(16)).buffer as ArrayBuffer);
  const iv   = toU8(crypto.getRandomValues(new Uint8Array(12)).buffer as ArrayBuffer);
  const key  = await deriveKey(password, salt);
  const enc  = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  return { salt: ab2b64(salt), iv: ab2b64(iv), data: ab2b64(enc) };
}
async function decryptText(encrypted: Attachment['encrypted'], password: string) {
  if (!encrypted) throw new Error('Missing encrypted file');
  const salt = toU8(b642ab(encrypted.salt));
  const iv   = toU8(b642ab(encrypted.iv));
  const key  = await deriveKey(password, salt);
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, b642ab(encrypted.data));
  return new TextDecoder().decode(data);
}

/* ── Misc helpers ── */
function createOrder(): Order {
  const now = new Date().toISOString();
  return {
    id: uid(), customerName: '', kindergartenName: '', phone: '',
    deliveryType: 'pickup', dueDate: '', status: 'new',
    designDescription: '', notes: '', paymentStatus: 'unpaid', totalPrice: '',
    items: [{ id: uid(), name: '', qty: 1, inStock: true }],
    files: [], checklist: { ...emptyChecklist }, createdAt: now, updatedAt: now,
  };
}
function daysUntil(date: string) {
  if (!date) return 999;
  return Math.ceil((new Date(date).setHours(0,0,0,0) - new Date().setHours(0,0,0,0)) / 86400000);
}
function progress(order: Order) {
  const vals = Object.values(order.checklist).filter(Boolean).length;
  return Math.round((vals / Object.keys(order.checklist).length) * 100);
}

/* ─────────────────────────── Main Component ─────────────────────────── */
export default function Home() {
  const [orders,     setOrders]     = useState<Order[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query,      setQuery]      = useState('');
  const [filter,     setFilter]     = useState<'all'|'urgent'|'missing'|'pickup'|'shipping'|'closed'>('all');
  const [loading,    setLoading]    = useState(true);
  const [saving,     setSaving]     = useState(false);
  const [online,     setOnline]     = useState(true);
  const [error,      setError]      = useState<string | null>(null);
  const saveTimer   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const importRef   = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  /* ── Load from Supabase ── */
  useEffect(() => {
    (async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .order('updated_at', { ascending: false });
      if (error) {
        setError('שגיאה בטעינת הנתונים: ' + error.message);
        setOnline(false);
      } else {
        setOrders((data as DbRow[]).map(toOrder));
        setOnline(true);
      }
      setLoading(false);
    })();
  }, []);

  /* ── Realtime subscription ── */
  useEffect(() => {
    const channel = supabase
      .channel('orders-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          setOrders(prev => [toOrder(payload.new as DbRow), ...prev]);
        } else if (payload.eventType === 'UPDATE') {
          setOrders(prev => prev.map(o => o.id === payload.new.id ? toOrder(payload.new as DbRow) : o));
        } else if (payload.eventType === 'DELETE') {
          setOrders(prev => prev.filter(o => o.id !== payload.old.id));
        }
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  /* ── Upsert to Supabase (debounced) ── */
  const upsertOrder = useCallback(async (order: Order) => {
    setSaving(true);
    const { error } = await supabase.from('orders').upsert(toRow(order));
    if (error) setError('שגיאת שמירה: ' + error.message);
    else setError(null);
    setSaving(false);
  }, []);

  /* ── Update helper ── */
  const updateOrder = useCallback((id: string, patch: Partial<Order>) => {
    setOrders(prev => {
      const next = prev.map(o => {
        if (o.id !== id) return o;
        const updated = { ...o, ...patch, updatedAt: new Date().toISOString() };
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => upsertOrder(updated), 800);
        return updated;
      });
      return next;
    });
  }, [upsertOrder]);

  /* ── New order ── */
  const addOrder = useCallback(async () => {
    const o = createOrder();
    setOrders(prev => [o, ...prev]);
    setSelectedId(o.id);
    await upsertOrder(o);
  }, [upsertOrder]);

  /* ── Delete order ── */
  const deleteOrder = useCallback(async (id: string) => {
    setOrders(prev => prev.filter(o => o.id !== id));
    setSelectedId(null);
    await supabase.from('orders').delete().eq('id', id);
  }, []);

  /* ── File attachments ── */
  const addFiles = useCallback(async (order: Order, files: FileList | null, kind: FileKind, protect: boolean) => {
    if (!files) return;
    const password = protect ? (passwordRef.current?.value || '') : '';
    const newFiles: Attachment[] = await Promise.all(
      Array.from(files).map(async (file) => {
        const dataUrl = await readFileAsDataUrl(file);
        const base: Attachment = {
          id: uid(), kind, name: file.name, type: file.type, size: file.size,
          protected: protect && !!password, createdAt: new Date().toISOString(),
        };
        if (protect && password) {
          base.encrypted = await encryptText(dataUrl, password);
        } else {
          base.dataUrl = dataUrl;
        }
        return base;
      })
    );
    updateOrder(order.id, { files: [...order.files, ...newFiles] });
  }, [updateOrder]);

  /* ── Download file ── */
  const downloadFile = useCallback(async (file: Attachment) => {
    let dataUrl = file.dataUrl;
    if (file.protected && file.encrypted) {
      const pw = prompt('הכנס סיסמת קבצים להורדה:');
      if (!pw) return;
      try { dataUrl = await decryptText(file.encrypted, pw); }
      catch { alert('סיסמה שגויה'); return; }
    }
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl; a.download = file.name; a.click();
  }, []);

  /* ── Export / Import ── */
  const exportBackup = useCallback(() => {
    const blob = new Blob([JSON.stringify(orders, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `hadish-backup-${new Date().toISOString().slice(0,10)}.json`; a.click();
  }, [orders]);

  const importBackup = useCallback(async (file?: File | null) => {
    if (!file) return;
    const text = await file.text();
    const imported: Order[] = JSON.parse(text);
    for (const o of imported) {
      await supabase.from('orders').upsert(toRow(o));
    }
    setOrders(imported);
  }, []);

  /* ── Derived data ── */
  const missingStock = useMemo(() => {
    const map: Record<string, { qty: number; orders: string[]; nearest?: string }> = {};
    orders.filter(o => o.status !== 'closed').forEach(o => {
      o.items.filter(i => !i.inStock && i.name).forEach(i => {
        if (!map[i.name]) map[i.name] = { qty: 0, orders: [] };
        map[i.name].qty += i.qty;
        map[i.name].orders.push(o.kindergartenName || 'ללא שם');
        if (o.dueDate && (!map[i.name].nearest || o.dueDate < map[i.name].nearest!))
          map[i.name].nearest = o.dueDate;
      });
    });
    return Object.entries(map).map(([name, v]) => ({ name, ...v }));
  }, [orders]);

  const missingReasons = useCallback((o: Order) => {
    const r: string[] = [];
    if (!o.checklist.designReady) r.push('אין עיצוב');
    if (!o.checklist.namesReady)  r.push('אין שמות');
    if (!o.checklist.photosReady) r.push('אין תמונות');
    return r;
  }, []);

  const ordered = useMemo(() => {
    const q = query.toLowerCase();
    let list = orders.filter(o => {
      if (filter === 'urgent')   return daysUntil(o.dueDate) <= 3 && o.status !== 'closed';
      if (filter === 'missing')  return missingStock.some(m => m.orders.includes(o.kindergartenName || 'ללא שם'));
      if (filter === 'pickup')   return o.deliveryType === 'pickup' && o.status !== 'closed';
      if (filter === 'shipping') return o.deliveryType === 'shipping' && o.status !== 'closed';
      if (filter === 'closed')   return o.status === 'closed';
      return o.status !== 'closed';
    });
    if (q) list = list.filter(o =>
      [o.customerName, o.kindergartenName, o.phone, ...o.items.map(i => i.name)]
        .some(s => s.toLowerCase().includes(q))
    );
    return list.sort((a, b) => daysUntil(a.dueDate) - daysUntil(b.dueDate));
  }, [orders, query, filter, missingStock]);

  const selected = orders.find(o => o.id === selectedId) ?? null;

  /* ─── Render ─── */
  if (loading) return (
    <main className="shell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '80vh' }}>
      <div style={{ textAlign: 'center', color: '#555' }}>
        <Loader2 size={40} style={{ animation: 'spin 1s linear infinite', margin: '0 auto 16px' }} />
        <p>טוען הזמנות מהשרת...</p>
      </div>
    </main>
  );

  return (
    <main className="shell">
      {error && (
        <div style={{ background: '#fff2f2', border: '1px solid #fca5a5', borderRadius: 12, padding: '10px 16px', marginBottom: 12, color: '#b91c1c', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>⚠️ {error}</span>
          <button onClick={() => setError(null)} style={{ background: 'none', boxShadow: 'none', padding: 4 }}><X size={16} /></button>
        </div>
      )}

      <header className="hero">
        <div>
          <span className="brand">חדיש</span>
          <h1>ניהול הזמנות סוף שנה לגנים</h1>
          <p>כל ההזמנות, הקבצים, המוצרים והסטטוסים — במקום אחד</p>
        </div>
        <div className="heroActions">
          <label className="passwordBox">
            🔑 סיסמת קבצים להצפנה
            <input ref={passwordRef} type="password" placeholder="סיסמה לקבצים" />
          </label>
          <button className="primary" onClick={addOrder}><Plus size={18} /> הזמנה חדשה</button>
          <button onClick={exportBackup}><Download size={18} /> גיבוי</button>
          <button onClick={() => importRef.current?.click()}><Upload size={18} /> יבוא</button>
          <input ref={importRef} type="file" accept="application/json" hidden onChange={e => importBackup(e.target.files?.[0])} />
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#fff', opacity: .85 }}>
            {saving ? <><Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> שומר...</>
              : online ? <><Wifi size={14} /> מסונכרן</>
              : <><WifiOff size={14} /> לא מחובר</>}
          </span>
        </div>
      </header>

      <section className="stats">
        <Stat title="הזמנות פתוחות"     value={orders.filter(o => o.status !== 'closed').length} />
        <Stat title="דחופות עד 3 ימים"   value={orders.filter(o => daysUntil(o.dueDate) <= 3 && o.status !== 'closed').length} warn />
        <Stat title="חסרי מלאי"         value={missingStock.length} warn />
        <Stat title="מוכנות לאיסוף"     value={orders.filter(o => o.status === 'readyPickup').length} />
        <Stat title="מוכנות למשלוח"     value={orders.filter(o => o.status === 'readyShipping').length} />
      </section>

      <div className="layoutGrid">
        {/* Orders List */}
        <section className="panel ordersPanel">
          <div className="panelHead">
            <h2>כל ההזמנות</h2>
            <div className="search">
              <Search size={16} />
              <input placeholder="חיפוש לפי לקוח, גן, טלפון או מוצר" value={query} onChange={e => setQuery(e.target.value)} />
            </div>
          </div>
          <div className="filters">
            {(['all','urgent','missing','pickup','shipping','closed'] as const).map(v => (
              <button key={v} className={filter === v ? 'active' : ''} onClick={() => setFilter(v)}>
                {{all:'הכול',urgent:'דחופות',missing:'חוסרים',pickup:'איסוף',shipping:'משלוח',closed:'סגורות'}[v]}
              </button>
            ))}
          </div>
          <div className="orderList">
            {ordered.length === 0 && <div className="empty">אין הזמנות להצגה.</div>}
            {ordered.map(order => {
              const d = daysUntil(order.dueDate);
              const reasons = missingReasons(order);
              return (
                <button key={order.id} className={`orderCard ${selectedId === order.id ? 'selected' : ''}`} onClick={() => setSelectedId(order.id)}>
                  <div className="orderTop">
                    <strong>{order.kindergartenName || 'גן ללא שם'}</strong>
                    <span className={`badge ${d <= 1 ? 'danger' : d <= 3 ? 'warn' : ''}`}>
                      {order.dueDate ? (d < 0 ? 'עבר' : `עוד ${d} ימים`) : 'אין יעד'}
                    </span>
                  </div>
                  <div className="muted">{order.customerName || 'לקוח ללא שם'} · {order.phone || 'אין טלפון'}</div>
                  <div className="chips">
                    <span>{statusLabels[order.status]}</span>
                    <span>{order.deliveryType === 'shipping' ? 'משלוח' : 'איסוף עצמי'}</span>
                    {reasons.slice(0,2).map(r => <span className="warnChip" key={r}>{r}</span>)}
                  </div>
                  <div className="bar"><i style={{ width: `${progress(order)}%` }} /></div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Editor */}
        <section className="panel editorPanel">
          {!selected && <div className="empty big">בחר הזמנה לעריכה או צור הזמנה חדשה.</div>}
          {selected && (
            <OrderEditor
              order={selected}
              update={patch => updateOrder(selected.id, patch)}
              remove={() => deleteOrder(selected.id)}
              addFiles={addFiles}
              downloadFile={downloadFile}
            />
          )}
        </section>

        {/* Missing stock */}
        <section className="panel missingPanel">
          <h2><AlertTriangle size={20} /> מוצרים שלא במלאי</h2>
          {missingStock.length === 0 && <div className="empty">אין מוצרים חסרים כרגע.</div>}
          {missingStock.map(m => (
            <div className="missingItem" key={m.name}>
              <strong>{m.name}</strong>
              <span>חסר: {m.qty} יח׳</span>
              <small>הזמנות: {m.orders.join(', ')}</small>
              <small>יעד קרוב: {m.nearest || 'לא הוגדר'}</small>
            </div>
          ))}
        </section>
      </div>

      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </main>
  );
}

/* ─────────────────────────── Sub-components ─────────────────────────── */
function Stat({ title, value, warn }: { title: string; value: number; warn?: boolean }) {
  return <div className={`stat ${warn ? 'warnStat' : ''}`}><span>{title}</span><strong>{value}</strong></div>;
}

function OrderEditor({ order, update, remove, addFiles, downloadFile }: {
  order: Order;
  update: (patch: Partial<Order>) => void;
  remove: () => void;
  addFiles: (order: Order, files: FileList | null, kind: FileKind, protect: boolean) => void;
  downloadFile: (file: Attachment) => void;
}) {
  const [protectFiles, setProtectFiles] = useState(true);

  function updateItem(itemId: string, patch: Partial<Item>) {
    update({ items: order.items.map(i => i.id === itemId ? { ...i, ...patch } : i) });
  }
  function removeFile(fileId: string) {
    update({ files: order.files.filter(f => f.id !== fileId) });
  }
  function copyPickupMessage() {
    const msg = `שלום, ההזמנה של ${order.kindergartenName || 'הגן'} מוכנה לאיסוף מחדיש 🙂`;
    navigator.clipboard.writeText(msg);
    alert('ההודעה הועתקה');
  }

  return (
    <div className="editor">
      <div className="editorHead">
        <h2>{order.kindergartenName || 'הזמנה חדשה'}</h2>
        <div>
          <button onClick={copyPickupMessage}>העתק הודעת איסוף</button>
          <button className="dangerBtn" onClick={remove}><X size={16} /> מחיקה</button>
        </div>
      </div>

      <div className="formGrid">
        <label>שם לקוח<input value={order.customerName}       onChange={e => update({ customerName: e.target.value })} /></label>
        <label>שם גן<input value={order.kindergartenName}     onChange={e => update({ kindergartenName: e.target.value })} /></label>
        <label>טלפון לקוח<input value={order.phone}           onChange={e => update({ phone: e.target.value })} /></label>
        <label>תאריך יעד<input type="date" value={order.dueDate} onChange={e => update({ dueDate: e.target.value })} /></label>
        <label>סוג מסירה
          <select value={order.deliveryType} onChange={e => update({ deliveryType: e.target.value as DeliveryType })}>
            <option value="pickup">איסוף עצמי</option><option value="shipping">משלוח</option>
          </select>
        </label>
        <label>סטטוס
          <select value={order.status} onChange={e => update({ status: e.target.value as OrderStatus })}>
            {Object.entries(statusLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label>תשלום
          <select value={order.paymentStatus} onChange={e => update({ paymentStatus: e.target.value as PaymentStatus })}>
            <option value="unpaid">לא שולם</option><option value="partial">שולם חלקית</option><option value="paid">שולם</option>
          </select>
        </label>
        <label>סה״כ מחיר<input value={order.totalPrice} onChange={e => update({ totalPrice: e.target.value })} placeholder="₪" /></label>
      </div>

      <section className="box">
        <h3><Package size={18} /> מוצרים וכמויות</h3>
        {order.items.map(item => (
          <div className="itemRow" key={item.id}>
            <input placeholder="שם מוצר" value={item.name} onChange={e => updateItem(item.id, { name: e.target.value })} />
            <input type="number" min={1} value={item.qty} onChange={e => updateItem(item.id, { qty: Number(e.target.value) })} />
            <label className="inline"><input type="checkbox" checked={item.inStock} onChange={e => updateItem(item.id, { inStock: e.target.checked })} /> במלאי</label>
            <input placeholder="הערה" value={item.note || ''} onChange={e => updateItem(item.id, { note: e.target.value })} />
            <button onClick={() => update({ items: order.items.filter(i => i.id !== item.id) })}>מחיקה</button>
          </div>
        ))}
        <button onClick={() => update({ items: [...order.items, { id: uid(), name: '', qty: 1, inStock: true }] })}>
          <Plus size={16} /> הוסף מוצר
        </button>
      </section>

      <section className="box">
        <h3><FileText size={18} /> עיצוב, תמונות ורשימות</h3>
        <label>תיאור העיצוב שנבחר
          <textarea value={order.designDescription} onChange={e => update({ designDescription: e.target.value })} placeholder="לדוגמה: רקע שמנת, שם הילד בזהב, לוגו גן בצד..." />
        </label>
        <label className="inline protect">
          <input type="checkbox" checked={protectFiles} onChange={e => setProtectFiles(e.target.checked)} />
          להצפין קבצים עם סיסמת הקבצים
        </label>
        <div className="uploadGrid">
          {(Object.keys(fileKindLabels) as FileKind[]).map(kind => (
            <label className="uploadBox" key={kind}>
              {kind === 'childrenPhotos' ? <ImageIcon size={22} /> : <Upload size={22} />}
              <span>{fileKindLabels[kind]}</span>
              <input type="file" hidden multiple onChange={e => addFiles(order, e.target.files, kind, protectFiles)} />
            </label>
          ))}
        </div>
        <div className="filesList">
          {order.files.map(file => (
            <div className="fileRow" key={file.id}>
              <span>{file.protected ? '🔒' : '📄'} {file.name}</span>
              <small>{fileKindLabels[file.kind]} · {(file.size / 1024).toFixed(0)}KB</small>
              <button onClick={() => downloadFile(file)}><Download size={15} /> הורדה</button>
              <button onClick={() => removeFile(file.id)}>מחיקה</button>
            </div>
          ))}
        </div>
      </section>

      <section className="box">
        <h3><CheckCircle2 size={18} /> צ׳ק ליסט הזמנה</h3>
        <div className="checkGrid">
          {checklistLabels
            .filter(c => !(c.shippingOnly && order.deliveryType !== 'shipping') && !(c.pickupOnly && order.deliveryType !== 'pickup'))
            .map(c => (
              <label key={c.key} className="checkItem">
                <input type="checkbox" checked={order.checklist[c.key]}
                  onChange={e => update({ checklist: { ...order.checklist, [c.key]: e.target.checked } })} />
                {c.shippingOnly && <Truck size={15} />}
                {c.pickupOnly && <Archive size={15} />}
                {c.label}
              </label>
            ))}
        </div>
      </section>

      <section className="box">
        <h3><CalendarDays size={18} /> הערות פנימיות</h3>
        <textarea value={order.notes} onChange={e => update({ notes: e.target.value })} placeholder="הערות לצוות, תיקונים, בקשות מיוחדות..." />
        <div className="saveHint"><Save size={15} /> נשמר אוטומטית ב-Supabase — מסונכרן בכל מכשיר</div>
      </section>
    </div>
  );
}
