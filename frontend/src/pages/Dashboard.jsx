import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money, fmtDate } from '../api/client';
import { Spinner, ErrorState } from '../components/ui';
import { useAuth } from '../state/AuthContext';
import { useI18n } from '../state/I18nContext';
import {
  FiFileText, FiBarChart2, FiTrendingDown, FiTrendingUp,
  FiRefreshCw, FiZap, FiCalendar, FiSun, FiUsers, FiInbox,
} from 'react-icons/fi';

const TYPE_LABEL = { collection: 'Collection', distribution: 'Distribution', expense: 'Expense', income: 'Income' };

function fmtLongDate(ymd) {
  if (!ymd) return '';
  const d = new Date(ymd + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function Dashboard() {
  const { user, isAdmin, can } = useAuth();
  const { t } = useI18n();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [activity, setActivity] = useState(null);

  const load = useCallback(() => {
    setError(null);
    api.get('/api/dashboard').then((r) => setData(r.data)).catch(setError);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Recent activity re-uses the existing /api/transactions list (same endpoint
  // the Transactions page calls) - just the latest 5 rows. Permission-gated
  // exactly like the Transactions page itself, so an employee without
  // transactions.view never triggers this call.
  useEffect(() => {
    if (!isAdmin || !can('transactions.view')) return;
    api.get('/api/transactions', { params: { page: 1, per_page: 5, sort_by: 'txn_date', sort_dir: 'desc' } })
      .then((r) => setActivity(Array.isArray(r.data) ? r.data : (r.data?.rows || [])))
      .catch(() => setActivity([]));
  }, [isAdmin, can]);

  if (error) return <ErrorState error={error} onRetry={load} />;
  if (!data) return <Spinner />;

  const c = data.cards || {};
  const perf = data.performance || {};
  const today = data.today || {};

  // Admin: office-wide "at a glance" figures (Total Collection moves into the
  // hero snapshot card above, so it isn't repeated here).
  const glanceCards = isAdmin
    ? [
        { key: 'total_collection', label: 'ALL-TIME TOTAL COLLECTED', subtext: 'Cumulative historical collection since inception', icon: <FiTrendingUp />, value: c.total_collection, tone: 'emerald' },
        { key: 'total_amount', label: 'CASH IN HAND + BANK', subtext: 'Current liquid office cash & bank balances', icon: <FiBarChart2 />, value: c.total_amount, tone: 'accent' },
        { key: 'total_chit_amount', label: 'TOTAL CHIT VALUE', subtext: 'Combined portfolio face value of all chits', icon: <FiFileText />, value: c.total_chit_amount, tone: 'purple' },
        { key: 'total_expense', label: 'TOTAL EXPENSE', subtext: 'Total office expenses recorded', icon: <FiTrendingDown />, value: c.total_expense, tone: 'rose' },
      ]
    : [
        { key: 'my_collection_today', label: 'COLLECTED TODAY', subtext: 'Today collected by you', icon: <FiTrendingUp />, value: c.my_collection_today, tone: 'emerald' },
        { key: 'my_collection_week', label: 'THIS WEEK', subtext: 'Collected so far this week', icon: <FiCalendar />, value: c.my_collection_week, tone: 'accent' },
        { key: 'my_collection_month', label: 'THIS MONTH', subtext: 'Collected so far this month', icon: <FiBarChart2 />, value: c.my_collection_month, tone: 'amber' },
        { key: 'my_collection_total', label: 'YOUR ALL-TIME TOTAL', subtext: 'Your lifetime collections since joining', icon: <FiFileText />, value: c.my_collection_total, tone: 'purple' },
      ];

  const heroTodayCollected = today.collected ?? (isAdmin ? c.collected_today : c.my_collection_today) ?? 0;
  const heroMonthCollected = isAdmin ? (c.monthly_collection || c.collected_month || 0) : (c.my_collection_month || 0);

  const perfCards = [
    { key: 'daily', label: 'Daily Chit Performance', icon: <FiSun />, period: "Today's collection", data: perf.daily },
    { key: 'weekly', label: 'Weekly Chit Performance', icon: <FiCalendar />, period: "This week's collection", data: perf.weekly },
    { key: 'monthly', label: 'Monthly Chit Performance', icon: <FiBarChart2 />, period: "This month's collection", data: perf.monthly },
  ];

  const showOfficeSections = isAdmin;

  return (
    <>
      <div className="page-header" style={{ marginBottom: 22 }}>
        <div>
          <div className="breadcrumb"><span>Workspace</span><span>›</span><span className="current">Dashboard</span></div>
          <h1 className="page-title" style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>Financial overview</h1>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
            {t('dash.hello', 'Welcome back')}, {user?.name?.split(' ')[0]}. Here&rsquo;s where things stand today.
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="btn sm secondary" style={{ cursor: 'default' }}>
            <FiCalendar size={13} /> {fmtLongDate(data.as_of) || 'Today'}
          </span>
          <button className="btn sm secondary" onClick={load} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <FiRefreshCw size={13} /> Refresh
          </button>
          <Link className="btn sm" to="/collection" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><FiZap size={13} /> Collect Dues</Link>
        </div>
      </div>

      {/* Today's Collection Hero Snapshot */}
      <div className="dash-hero">
        <div>
          <div className="dash-hero-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#10b981' }} />
            TODAY'S COLLECTION (இன்றைய வசூல்)
          </div>
          <div className="dash-hero-amount">{money(heroTodayCollected)}</div>
          <div className="dash-hero-sub">
            {isAdmin ? 'Cash collected today across all active chits' : 'Cash collected by you today'}
          </div>
        </div>
        <div className="dash-hero-divider" />
        <div className="dash-hero-figures">
          <div className="dash-hero-figure">
            <div className="fig-label">Pending Today (இன்று பாக்கி)</div>
            <div className="fig-value" style={{ color: Number(today.pending || 0) > 0 ? '#f43f5e' : '#10b981' }}>
              {money(today.pending)}
            </div>
          </div>
          <div className="dash-hero-figure">
            <div className="fig-label">This Month (இந்த மாதம்)</div>
            <div className="fig-value" style={{ color: '#1d4ed8' }}>
              {money(heroMonthCollected)}
            </div>
          </div>
        </div>
      </div>

      {/* At a glance */}
      <div className="glance-head-row">
        <div className="glance-head">
          <h2>At a glance</h2>
          <p>Your financial position in one view</p>
        </div>
        <span className="hint">All amounts in INR</span>
      </div>
      <div className="stat-grid" style={{ marginBottom: 26 }}>
        {glanceCards.map((m) => (
          <div key={m.key} className={`stat ${m.tone}`}>
            <div className="label">
              {m.label}
              <span className="icon-chip" style={{ marginBottom: 0 }}>{m.icon}</span>
            </div>
            <div className="value">{money(m.value)}</div>
            <div className="sub">{m.subtext}</div>
          </div>
        ))}
      </div>

      {/* Collection performance */}
      <div className="glance-head" style={{ marginBottom: 4 }}>
        <h2>Collection performance</h2>
        <p>Track progress across time periods</p>
      </div>
      <div className="dash-perf-grid">
        {perfCards.map((p) => (
          <PerfCard key={p.key} label={p.label} icon={p.icon} period={p.period} data={p.data} />
        ))}
      </div>

      {showOfficeSections && (
        <div className="dash-split-grid">
          <div className="card">
            <div className="card-head">
              <h2>Staff collection leaderboard</h2>
              <span className="muted" style={{ fontSize: 12 }}>Actual collections logged per employee</span>
            </div>
            {(data.employee_collections || []).length === 0 ? (
              <div style={{ padding: 20 }}>
                <div className="dash-empty-box">
                  <div className="icon"><FiUsers /></div>
                  <div className="title">No collections yet</div>
                  <div className="hint">Staff activity will appear here.</div>
                </div>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="grid">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Code</th>
                      <th className="right">Today</th>
                      <th className="right">This Month</th>
                      <th className="right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.employee_collections.slice(0, 8).map((r, i) => (
                      <tr key={r.employee_id ?? 'admin-' + i}>
                        <td style={{ fontWeight: 700 }}>{r.employee_name}</td>
                        <td><span className="badge PENDING">{r.emp_code}</span></td>
                        <td className="right" style={{ color: 'var(--emerald)', fontWeight: 700 }}>{money(r.collected_today)}</td>
                        <td className="right">{money(r.collected_month)}</td>
                        <td className="right" style={{ fontWeight: 800, color: 'var(--blue-primary)' }}>{money(r.collected_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {can('transactions.view') && (
            <div className="card">
              <div className="card-head">
                <h2>Recent activity</h2>
                <span className="muted" style={{ fontSize: 12 }}>Your latest transactions</span>
              </div>
              {activity === null ? (
                <div style={{ padding: 20 }}><Spinner label="Loading activity…" /></div>
              ) : activity.length === 0 ? (
                <div style={{ padding: 20 }}>
                  <div className="dash-empty-box">
                    <div className="icon"><FiInbox /></div>
                    <div className="title">No activity to show</div>
                    <div className="hint">Transactions will appear here.</div>
                  </div>
                </div>
              ) : (
                <div className="activity-list" style={{ padding: '4px 20px 12px' }}>
                  {activity.map((r) => (
                    <div className="activity-row" key={r.id ?? r.transaction_no}>
                      <div className="a-main">
                        <div className="a-title">{TYPE_LABEL[r.txn_type] || r.txn_type}{r.customer_name ? ` · ${r.customer_name}` : ''}</div>
                        <div className="a-sub">{fmtDate(r.txn_date)}{r.chit_code ? ` · ${r.chit_code}` : ''}</div>
                      </div>
                      <div className={`a-amount ${r.direction === 'credit' ? 'amount-credit' : 'amount-debit'}`}>
                        {r.direction === 'credit' ? '+' : '-'}{money(r.amount)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function PerfCard({ label, icon, period, data }) {
  const d = data || { collected: 0, expected: 0, pending: 0, rate: 0 };
  const hasExpected = Number(d.expected) > 0;
  const rateStr = hasExpected ? `${d.rate}%` : '0%';
  const rateHint = hasExpected ? `${money(d.collected)} / ${money(d.expected)}` : 'No dues in this period';

  return (
    <div className="perf-card">
      <div className="perf-card-head">
        <span className="perf-card-icon">{icon}</span>
        <span className="perf-card-title">{label}</span>
      </div>

      <div className="perf-card-rate-row">
        <span className="muted" style={{ fontWeight: 600 }}>Collection rate</span>
        <span className="perf-card-rate">{rateStr}</span>
      </div>
      <div className="muted" style={{ fontSize: 11.5, marginBottom: 8, marginTop: -4 }}>{rateHint}</div>

      <div className="perf-bar-track">
        <div className="perf-bar-fill" style={{ width: `${hasExpected ? d.rate : 0}%` }} />
      </div>

      <div className="perf-card-figures">
        <div className="perf-figure">
          <span className="muted">Collected</span>
          <span className="perf-figure-value emerald">{money(d.collected)}</span>
        </div>
        <div className="perf-figure">
          <span className="muted">Pending</span>
          <span className="perf-figure-value amber">{money(d.pending)}</span>
        </div>
      </div>
      <div className="muted" style={{ fontSize: 11, marginTop: 10 }}>{period}</div>
    </div>
  );
}
