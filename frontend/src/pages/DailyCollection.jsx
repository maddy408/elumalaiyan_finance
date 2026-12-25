import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money, fmtDate } from '../api/client';
import { Spinner, ErrorState, EmptyState } from '../components/ui';
import { useAuth } from '../state/AuthContext';
import { FiCalendar, FiRefreshCw, FiZap } from 'react-icons/fi';

export default function DailyCollection() {
  const { can } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');

  const load = () => {
    setLoading(true);
    setError(null);
    api.get('/api/daily-register', { params: q ? { q } : undefined })
      .then((r) => setData(r.data))
      .catch(setError)
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const loans = data?.loans || [];
  const maxInst = loans.reduce((m, l) => Math.max(m, (l.installments || []).length), 0);
  const cols = Array.from({ length: Math.min(maxInst, 31) }, (_, i) => i + 1);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FiCalendar /> Daily Collection Register (தினசரி வசூல் நோட்டு)
          </h1>
          <div className="muted" style={{ fontSize: 12 }}>
            Daily chits register view — click Collect on any row to record today&rsquo;s collection.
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
        <EmptyState title="No active daily chits" hint="Daily frequency chits will appear here in register format." />
      )}

      {!loading && !error && loans.length > 0 && (
        <div className="card">
          <div className="table-wrap" style={{ overflowX: 'auto' }}>
            <table className="grid" style={{ fontSize: 12 }}>
              <thead>
                <tr>
                  <th>S.No</th>
                  <th>Customer / Chit</th>
                  <th className="right">Chit Amt</th>
                  <th className="right">Daily EMI</th>
                  <th className="right">Paid</th>
                  <th className="right">Balance</th>
                  <th>Action</th>
                  {cols.map((n) => (
                    <th key={n} className="center" style={{ minWidth: 68 }}>#{n}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loans.map((l, idx) => (
                  <tr key={l.id}>
                    <td>{idx + 1}</td>
                    <td className="nowrap">
                      <div style={{ fontWeight: 700 }}>{l.customer_name}</div>
                      <div className="muted" style={{ fontSize: 11 }}>{l.code} · {l.mobile || '—'}</div>
                    </td>
                    <td className="right">{money(l.principal_amount)}</td>
                    <td className="right" style={{ fontWeight: 700 }}>{money(l.installment_amount)}</td>
                    <td className="right" style={{ color: '#10b981', fontWeight: 700 }}>{money(l.total_paid)}</td>
                    <td className="right" style={{ color: '#e11d48', fontWeight: 700 }}>{money(l.outstanding)}</td>
                    <td className="nowrap">
                      {can('collection.create') ? (
                        <Link
                          className="btn sm"
                          to={l.next_due ? `/collection/chit/${l.id}?due=${l.next_due.id}` : `/collection/chit/${l.id}`}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <FiZap size={11} /> Collect
                        </Link>
                      ) : (
                        <Link className="btn sm secondary" to={`/collection/chit/${l.id}`}>View</Link>
                      )}
                    </td>
                    {cols.map((n) => {
                      const inst = (l.installments || []).find((x) => Number(x.installment_no) === n);
                      if (!inst) return <td key={n} className="center muted">—</td>;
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
                            : '#64748b';
                      return (
                        <td key={n} className="center" style={{ background: bg, color, padding: '4px 6px' }}>
                          <div style={{ fontWeight: 700, fontSize: 11 }}>
                            {Number(inst.paid_amount) > 0 ? money(inst.paid_amount) : money(inst.balance_amount)}
                          </div>
                          <div style={{ fontSize: 9.5, opacity: 0.8 }}>{fmtDate(inst.due_date)}</div>
                        </td>
                      );
                    })}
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
