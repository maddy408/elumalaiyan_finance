import { useEffect, useState } from 'react';
import { api, money, fmtDate } from '../api/client';
import { Spinner, EmptyState } from '../components/ui';
import { useAuth } from '../state/AuthContext';
import { useToast } from '../state/ToastContext';
import { FiSearch, FiTrash2, FiRefreshCw, FiLayers } from 'react-icons/fi';

const today = () => new Date().toISOString().slice(0, 10);

export default function SpecialCollection() {
  const { meta, can } = useAuth();
  const toast = useToast();
  const modes = (meta?.payment_modes || []).filter((m) => String(m.code).toUpperCase() !== 'SPLIT');
  const accounts = meta?.accounts || [];
  const defaultMode = modes.find((m) => String(m.code).toUpperCase() === 'CASH') || modes[0];
  const defaultAcc = accounts.find((a) => a.type === 'cash') || accounts[0];

  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [showDrop, setShowDrop] = useState(false);
  const [nominee, setNominee] = useState(null);
  const [basket, setBasket] = useState([]);
  const [paymentDate, setPaymentDate] = useState(today());
  const [modeId, setModeId] = useState(defaultMode?.id || '');
  const [accountId, setAccountId] = useState(defaultAcc?.id || '');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [batches, setBatches] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(true);

  const loadBatches = () => {
    setLoadingBatches(true);
    api.get('/api/special-collections/batches')
      .then((r) => setBatches(r.data || []))
      .catch(() => {})
      .finally(() => setLoadingBatches(false));
  };

  useEffect(() => { loadBatches(); }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      api.get('/api/special-collections/search', { params: { q } })
        .then((r) => setResults(r.data || []))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const pickNominee = async (n) => {
    setNominee(n);
    setShowDrop(false);
    setQ(`${n.name} (${n.mobile || n.customer_code})`);
    try {
      const r = await api.get(`/api/special-collections/nominee/${n.id}/basket`);
      const items = (r.data || []).map((it) => {
        const firstDue = it.due_installments[0];
        return {
          ...it,
          selected_inst_ids: firstDue ? [firstDue.id] : [],
          doc_charges: 0,
          paying_amount: firstDue ? Number(firstDue.balance_amount) : 0,
        };
      });
      setBasket(items);
      if (items.length === 0) toast.info('No pending installments for this group.');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const toggleDueInRow = (loanId, inst) => {
    setBasket((prev) => prev.map((row) => {
      if (row.loan_id !== loanId) return row;
      const has = row.selected_inst_ids.includes(inst.id);
      const nextIds = has
        ? row.selected_inst_ids.filter((x) => x !== inst.id)
        : [...row.selected_inst_ids, inst.id];
      const nextPay = row.due_installments
        .filter((d) => nextIds.includes(d.id))
        .reduce((s, d) => s + Number(d.balance_amount || 0), 0);
      return { ...row, selected_inst_ids: nextIds, paying_amount: nextPay };
    }));
  };

  const updateRowField = (loanId, field, val) => {
    setBasket((prev) => prev.map((r) => r.loan_id === loanId ? { ...r, [field]: val } : r));
  };

  const removeRow = (loanId) => setBasket((prev) => prev.filter((r) => r.loan_id !== loanId));

  const totalOutstanding = basket.reduce((s, r) => s + Number(r.outstanding || 0), 0);
  const totalDocCharges = basket.reduce((s, r) => s + Number(r.doc_charges || 0), 0);
  const totalPaying = basket.reduce((s, r) => s + Number(r.paying_amount || 0) + Number(r.doc_charges || 0), 0);

  const submitBulk = async () => {
    if (basket.length === 0) return toast.error('Collection basket is empty');
    const items = basket
      .filter((r) => r.selected_inst_ids.length > 0 && (Number(r.paying_amount) > 0 || Number(r.doc_charges) > 0))
      .map((r) => ({
        loan_id: r.loan_id,
        installment_ids: r.selected_inst_ids,
        paying_amount: Number(r.paying_amount || 0),
        doc_charges: Number(r.doc_charges || 0),
      }));
    if (items.length === 0) return toast.error('Select at least one due with amount > 0');

    setBusy(true);
    try {
      const res = await api.post('/api/special-collections/submit', {
        nominee_customer_id: nominee?.id || null,
        payment_date: paymentDate,
        payment_mode_id: Number(modeId || defaultMode?.id),
        account_id: Number(accountId || defaultAcc?.id),
        remarks,
        items,
      });
      toast.success(`Bulk collection saved (${res.data?.batch_code})`);
      setBasket([]);
      setRemarks('');
      loadBatches();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const cancelBatch = async (b) => {
    if (!window.confirm(`Cancel batch ${b.batch_code}?`)) return;
    try {
      await api.post(`/api/special-collections/batches/${b.id}/cancel`, {});
      toast.success('Batch cancelled');
      loadBatches();
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <>
      <div className="page-header">
        <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FiLayers /> Special Collection (Bulk Collection)
        </h1>
      </div>

      <div className="card" style={{ marginBottom: 16, overflow: 'visible', position: 'relative', zIndex: 20 }}>
        <div className="card-head">
          <h2>Special Collection Management</h2>
        </div>
        <div className="card-body" style={{ position: 'relative' }}>
          <label style={{ fontSize: 11, fontWeight: 700, color: '#64748b', display: 'block', marginBottom: 6 }}>
            LOAD BY NOMINEE / SPECIAL CUSTOMER:
          </label>
          <div style={{ position: 'relative' }}>
            <input
              type="text"
              placeholder="Search by Name, Mobile, or Customer Code…"
              value={q}
              onFocus={() => setShowDrop(true)}
              onChange={(e) => { setQ(e.target.value); setShowDrop(true); }}
              style={{ width: '100%', padding: '10px 14px', borderRadius: 8, border: '1.5px solid #cbd5e1' }}
            />
            {showDrop && results.length > 0 && (
              <div style={{
                position: 'absolute', left: 0, right: 0, top: '100%', zIndex: 30,
                background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8,
                maxHeight: 260, overflowY: 'auto', boxShadow: '0 8px 20px rgba(0,0,0,0.12)', marginTop: 4,
              }}>
                {results.map((r) => (
                  <div
                    key={r.id}
                    onClick={() => pickNominee(r)}
                    style={{
                      padding: '10px 14px', cursor: 'pointer', borderBottom: '1px solid #f1f5f9',
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    }}
                  >
                    <div>
                      <b>{r.name}</b> <span className="muted">({r.customer_code})</span>
                      <div className="muted" style={{ fontSize: 11 }}>Mobile: {r.mobile || '—'}</div>
                    </div>
                    <span className="badge PENDING">{r.linked_count} LINKED</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {basket.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 16, marginBottom: 18 }}>
          <div className="card">
            <div className="card-head">
              <h2>Basket Summary ({basket.length})</h2>
            </div>
            <div className="table-wrap">
              <table className="grid">
                <thead>
                  <tr>
                    <th></th>
                    <th>CHIT CODE</th>
                    <th>CUSTOMER NAME</th>
                    <th>INSTALLMENT # / DATE</th>
                    <th className="right">OUTSTANDING</th>
                    <th className="right">DOC. CHARGES (₹)</th>
                    <th className="right">PAYING AMOUNT (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {basket.map((r) => (
                    <tr key={r.loan_id}>
                      <td>
                        <button className="btn sm danger" onClick={() => removeRow(r.loan_id)}><FiTrash2 size={12} /></button>
                      </td>
                      <td><span className="badge PENDING">{r.loan_code}</span></td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{r.customer_name}</div>
                        <div className="muted" style={{ fontSize: 11 }}>{r.mobile || '—'}</div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {r.due_installments.slice(0, 6).map((d) => {
                            const active = r.selected_inst_ids.includes(d.id);
                            return (
                              <button
                                key={d.id}
                                type="button"
                                onClick={() => toggleDueInRow(r.loan_id, d)}
                                className={`btn sm ${active ? '' : 'secondary'}`}
                                style={{ padding: '2px 7px', fontSize: 11 }}
                              >
                                #{d.installment_no}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="right" style={{ color: '#e11d48', fontWeight: 700 }}>{money(r.outstanding)}</td>
                      <td className="right">
                        <input
                          type="number"
                          min="0"
                          value={r.doc_charges}
                          onChange={(e) => updateRowField(r.loan_id, 'doc_charges', e.target.value)}
                          style={{ width: 80, textAlign: 'right' }}
                        />
                      </td>
                      <td className="right">
                        <input
                          type="number"
                          min="0"
                          value={r.paying_amount}
                          onChange={(e) => updateRowField(r.loan_id, 'paying_amount', e.target.value)}
                          style={{ width: 100, textAlign: 'right', fontWeight: 700 }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card-body" style={{ display: 'flex', justifyContent: 'flex-end', gap: 24, background: '#f8fafc' }}>
              <div><div className="muted" style={{ fontSize: 11 }}>Total Outstanding</div><b>{money(totalOutstanding)}</b></div>
              <div><div className="muted" style={{ fontSize: 11 }}>Doc. Charges</div><b>{money(totalDocCharges)}</b></div>
              <div><div className="muted" style={{ fontSize: 11 }}>Total Paying Amount</div><b style={{ color: '#1d4ed8', fontSize: 16 }}>{money(totalPaying)}</b></div>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h2>Payment Details</h2></div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label style={{ fontSize: 11, fontWeight: 700 }}>DATE</label>
              <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
              <label style={{ fontSize: 11, fontWeight: 700 }}>PAYMENT MODE</label>
              <select value={modeId} onChange={(e) => setModeId(e.target.value)}>
                {modes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <label style={{ fontSize: 11, fontWeight: 700 }}>ACCOUNT</label>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <label style={{ fontSize: 11, fontWeight: 700 }}>REMARKS</label>
              <textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional remarks…" />
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
                <span>Selected Accounts:</span><b>{basket.length}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16 }}>
                <span>Total Collection:</span><b style={{ color: '#1d4ed8' }}>{money(totalPaying)}</b>
              </div>
              {can('collection.create') && (
                <button className="btn" disabled={busy} onClick={submitBulk} style={{ marginTop: 8 }}>
                  {busy ? 'Submitting…' : 'Submit Bulk Collection'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h2>Recent Batch Collection Summary</h2>
          <button className="btn sm secondary" onClick={loadBatches} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <FiRefreshCw size={12} /> Refresh
          </button>
        </div>
        {loadingBatches ? <Spinner /> : batches.length === 0 ? (
          <EmptyState title="No bulk batches yet" hint="Submitted bulk collections will appear here." />
        ) : (
          <div className="table-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th>BATCH CODE</th>
                  <th>PAYMENT DATE</th>
                  <th>ACCOUNTS</th>
                  <th className="right">TOTAL COLLECTION</th>
                  <th>MODE</th>
                  <th>COLLECTED BY</th>
                  <th>STATUS</th>
                  <th className="right">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b, idx) => (
                  <tr key={b.id}>
                    <td>
                      <span className="badge PENDING">{b.batch_code}</span>
                      {idx === 0 && <span className="badge COMPLETED" style={{ marginLeft: 6, fontSize: 9 }}>LATEST</span>}
                    </td>
                    <td>{fmtDate(b.payment_date)}</td>
                    <td>
                      <b>{b.accounts_count} Accounts</b>
                      {b.nominee_name && <div className="muted" style={{ fontSize: 11 }}>Nominee: {b.nominee_name}</div>}
                    </td>
                    <td className="right" style={{ fontWeight: 700, color: '#1d4ed8' }}>{money(b.total_amount)}</td>
                    <td><span className="badge PENDING">{b.payment_mode_name || 'CASH'}</span></td>
                    <td>{b.collected_by_name || '—'}</td>
                    <td><span className={`badge ${b.status === 'cancelled' ? 'OVERDUE' : 'COMPLETED'}`}>{b.status.toUpperCase()}</span></td>
                    <td className="right">
                      {b.status === 'posted' && can('collection.cancel') && (
                        <button className="btn sm danger" onClick={() => cancelBatch(b)}>Cancel</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
