import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money, fmtDate } from '../api/client';
import { Spinner, ErrorState, EmptyState } from '../components/ui';
import { useAuth } from '../state/AuthContext';
import { FiCalendar, FiRefreshCw, FiZap, FiArrowLeft, FiEye } from 'react-icons/fi';

export default function DailyCollection() {
  const { can } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [selectedLoan, setSelectedLoan] = useState(null);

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
          {can('collection.create') && (
            <Link
              className="btn sm"
              to={selectedLoan.next_due ? `/collection/chit/${selectedLoan.id}?due=${selectedLoan.next_due.id}` : `/collection/chit/${selectedLoan.id}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <FiZap size={13} /> Collect Due
            </Link>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Day-wise Collection Register</h2>
            <button className="btn sm secondary" onClick={load}><FiRefreshCw size={12} /> Refresh</button>
          </div>
          <div className="card-body">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(115px, 1fr))', gap: 10 }}>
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
                return (
                  <Link
                    key={inst.id}
                    to={`/collection/chit/${selectedLoan.id}?due=${inst.id}`}
                    style={{
                      background: bg, color, border: '1px solid rgba(0,0,0,0.08)',
                      borderRadius: 8, padding: '8px 10px', textDecoration: 'none', display: 'block',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700 }}>
                      <span>#{inst.installment_no}</span>
                      <span>{inst.status}</span>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 800, marginTop: 4 }}>
                      {Number(inst.paid_amount) > 0 ? money(inst.paid_amount) : money(inst.balance_amount)}
                    </div>
                    <div style={{ fontSize: 10.5, opacity: 0.85, marginTop: 2 }}>{fmtDate(inst.due_date)}</div>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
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
                      <button className="btn sm secondary" onClick={() => setSelectedLoan(l)} style={{ marginRight: 6, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <FiEye size={12} /> Register
                      </button>
                      {can('collection.create') && (
                        <Link
                          className="btn sm"
                          to={l.next_due ? `/collection/chit/${l.id}?due=${l.next_due.id}` : `/collection/chit/${l.id}`}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <FiZap size={11} /> Collect
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
