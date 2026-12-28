import { useEffect, useState } from 'react';
import { api, money, fmtDate } from '../api/client';
import { Spinner, ErrorState, EmptyState } from '../components/ui';
import CollectModal from '../components/CollectModal';
import { useAuth } from '../state/AuthContext';
import { useI18n } from '../state/I18nContext';
import { FiCalendar, FiRefreshCw, FiZap, FiArrowLeft, FiEye } from 'react-icons/fi';

export default function DailyCollection() {
  const { can } = useAuth();
  const { lang } = useI18n();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [selectedLoan, setSelectedLoan] = useState(null);
  const [collectTarget, setCollectTarget] = useState(null);

  const openCollect = (loan, dueId = null) => {
    const targetId = dueId || loan?.next_due?.id || loan?.installments?.[0]?.id;
    if (!targetId) return;
    setCollectTarget({ loan, dueIds: [targetId] });
  };

  const load = () => {
    setLoading(true);
    setError(null);
    api.get('/api/daily-register', { params: q ? { q } : undefined })
      .then((r) => {
        setData(r.data);
        if (selectedLoan) {
          const updated = (r.data?.loans || []).find((x) => x.id === selectedLoan.id);
          if (updated) setSelectedLoan(updated);
        }
      })
      .catch(setError)
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const loans = data?.loans || [];

  if (selectedLoan) {
    const insts = selectedLoan.installments || [];
    return (
      <>
        <div className="page-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="btn sm secondary" onClick={() => setSelectedLoan(null)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <FiArrowLeft size={13} /> Back to Daily Customers
            </button>
            <div>
              <h1 className="page-title" style={{ margin: 0 }}>
                {selectedLoan.customer_name} · <span className="badge PENDING">{selectedLoan.code}</span>
              </h1>
              <div className="muted" style={{ fontSize: 12 }}>
                Chit: {money(selectedLoan.principal_amount)} · Daily EMI: {money(selectedLoan.installment_amount)} · Paid: {money(selectedLoan.total_paid)} · Balance: {money(selectedLoan.outstanding)}
              </div>
            </div>
          </div>
          {can('collection.create') && selectedLoan.next_due && (
            <button
              className="btn sm"
              onClick={() => openCollect(selectedLoan, selectedLoan.next_due.id)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <FiZap size={13} /> Collect Due
            </button>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Day-wise Collection Register</h2>
            <button className="btn sm secondary" onClick={load}><FiRefreshCw size={12} /> Refresh</button>
          </div>
          <div className="card-body">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
              {insts.map((inst) => {
                const bg = inst.status === 'COMPLETED'
                  ? '#dcfce7'
                  : inst.status === 'PARTIAL'
                    ? '#fef9c3'
                    : inst.status === 'OVERDUE'
                      ? '#ffe4e6'
                      : '#f8fafc';
                const color = inst.status === 'COMPLETED'
                  ? '#166534'
                  : inst.status === 'PARTIAL'
                    ? '#854d0e'
                    : inst.status === 'OVERDUE'
                      ? '#be123c'
                      : '#475569';
                const canCollectDue = can('collection.create') && Number(inst.balance_amount) > 0;
                return (
                  <div
                    key={inst.id}
                    onClick={() => { if (canCollectDue) openCollect(selectedLoan, inst.id); }}
                    style={{
                      background: bg, color, border: '1px solid rgba(0,0,0,0.08)',
                      borderRadius: 8, padding: '10px 12px', display: 'flex',
                      flexDirection: 'column', justifyContent: 'space-between',
                      cursor: canCollectDue ? 'pointer' : 'default',
                      minWidth: 0,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, fontWeight: 700, gap: 6 }}>
                      <span style={{ whiteSpace: 'nowrap' }}>{lang === 'ta' ? `தவணை ${inst.installment_no}` : `Due ${inst.installment_no}`}</span>
                      <span style={{ whiteSpace: 'nowrap', fontSize: 10 }}>{inst.status}</span>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 800, marginTop: 4 }}>
                      {Number(inst.paid_amount) > 0 ? money(inst.paid_amount) : money(inst.balance_amount)}
                    </div>
                    <div style={{ fontSize: 10.5, opacity: 0.85, marginTop: 2 }}>{fmtDate(inst.due_date)}</div>
                    {Number(inst.paid_amount) > 0 && inst.last_paid_date && (
                      <div style={{ fontSize: 10.5, fontWeight: 600, marginTop: 2 }}>
                        Paid: {fmtDate(inst.last_paid_date)}
                      </div>
                    )}
                    {inst.bill_no && (
                      <div style={{ fontSize: 10.5, fontWeight: 700, marginTop: 2 }}>
                        Bill: {inst.bill_no}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {collectTarget && (
          <CollectModal
            selectedIds={collectTarget.dueIds}
            loan={collectTarget.loan}
            onClose={() => setCollectTarget(null)}
            onDone={() => { setCollectTarget(null); load(); }}
          />
        )}
      </>
    );
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FiCalendar /> Daily Collection (தினசரி வசூல்)
          </h1>
          <div className="muted" style={{ fontSize: 12 }}>
            Click any customer row to open their day-wise collection register.
          </div>
        </div>
        <button className="btn sm secondary" onClick={load} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <FiRefreshCw size={13} /> Refresh
        </button>
      </div>

      <div className="toolbar">
        <input
          type="search"
          placeholder="Search customer name, code, mobile, chit code…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') load(); }}
        />
        <button className="btn sm" onClick={load}>Search</button>
      </div>

      {loading && <Spinner />}
      {error && <ErrorState error={error} onRetry={load} />}
      {!loading && !error && loans.length === 0 && (
        <EmptyState title="No active daily chits" hint="Daily frequency chits will appear here." />
      )}

      {!loading && !error && loans.length > 0 && (
        <div className="card">
          <div className="table-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th className="nowrap">S.No</th>
                  <th>Customer</th>
                  <th className="nowrap">Chit Code</th>
                  <th className="right nowrap">Chit Amount</th>
                  <th className="right nowrap">Daily EMI</th>
                  <th className="right nowrap">Paid</th>
                  <th className="right nowrap">Balance</th>
                  <th className="right nowrap">Action</th>
                </tr>
              </thead>
              <tbody>
                {loans.map((l, idx) => (
                  <tr key={l.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedLoan(l)}>
                    <td className="nowrap">{idx + 1}</td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{l.customer_name}</div>
                      <div className="muted" style={{ fontSize: 11 }}>{l.customer_code} · {l.mobile || '—'}</div>
                    </td>
                    <td className="nowrap"><span className="badge PENDING">{l.code}</span></td>
                    <td className="right nowrap">{money(l.principal_amount)}</td>
                    <td className="right nowrap" style={{ fontWeight: 700 }}>{money(l.installment_amount)}</td>
                    <td className="right nowrap" style={{ color: '#10b981', fontWeight: 700 }}>{money(l.total_paid)}</td>
                    <td className="right nowrap" style={{ color: '#e11d48', fontWeight: 700 }}>{money(l.outstanding)}</td>
                    <td className="right nowrap" onClick={(e) => e.stopPropagation()}>
                      <button className="btn sm" onClick={() => setSelectedLoan(l)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <FiZap size={12} /> Collect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {collectTarget && (
        <CollectModal
          selectedIds={collectTarget.dueIds}
          loan={collectTarget.loan}
          onClose={() => setCollectTarget(null)}
          onDone={() => { setCollectTarget(null); load(); }}
        />
      )}
    </>
  );
}
