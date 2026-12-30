import { useEffect, useRef, useState } from 'react';
import { api, money, fmtDate } from '../api/client';
import { Spinner, ErrorState, EmptyState, Modal, Field, Confirm } from '../components/ui';
import CollectionEditModal from '../components/CollectionEditModal';
import { useAuth } from '../state/AuthContext';
import { useI18n, TOWNS } from '../state/I18nContext';
import { useToast } from '../state/ToastContext';
import { FiCalendar, FiCreditCard, FiRefreshCw, FiZap, FiArrowLeft, FiEdit2, FiTrash2, FiChevronDown, FiX } from 'react-icons/fi';

const today = () => new Date().toISOString().slice(0, 10);
const toPaise = (v) => Math.round((Number(v) || 0) * 100);
const fromPaise = (p) => Number((p / 100).toFixed(2));

const REGISTER_ENDPOINT = {
  daily: '/api/daily-register',
  weekly: '/api/weekly-register',
  monthly: '/api/monthly-register',
};

const TITLE_KEY = {
  daily: ['col.daily_title', 'Daily Collection'],
  weekly: ['col.weekly_title', 'Weekly Collection'],
  monthly: ['col.monthly_title', 'Monthly Collection'],
};

const BACK_LABEL = {
  daily: 'Back to Daily Customers',
  weekly: 'Back to Weekly Customers',
  monthly: 'Back to Monthly Customers',
};

export default function DailyCollection({ frequency = 'daily', initialLoanId = null, embedded = false }) {
  const { can, meta } = useAuth();
  const { t, townLabel } = useI18n();
  const toast = useToast();

  const modes = meta?.payment_modes || [];
  const accounts = meta?.accounts || [];
  const cashMode = modes.find((m) => String(m.code).toUpperCase() === 'CASH') || modes[0];
  const splitMode = modes.find((m) => String(m.code).toUpperCase() === 'SPLIT');
  const officeCash = accounts.find((a) => a.type === 'cash') || accounts[0];
  const bankAccount = accounts.find((a) => a.type === 'bank') || accounts[0];

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [townFilter, setTownFilter] = useState('');
  const [selectedLoan, setSelectedLoan] = useState(null);
  const [selectedMonthDue, setSelectedMonthDue] = useState('');
  const [monthSearch, setMonthSearch] = useState('');
  const [monthDropOpen, setMonthDropOpen] = useState(false);
  const monthDropRef = useRef(null);

  // In-page Collect modal state
  const [collectOpen, setCollectOpen] = useState(false);
  const [collectDate, setCollectDate] = useState(today());
  const [collectAmount, setCollectAmount] = useState('');
  const [collectBillNo, setCollectBillNo] = useState('');
  const [collectModeId, setCollectModeId] = useState('');
  const [collectAccountId, setCollectAccountId] = useState('');
  const [collectCashAmount, setCollectCashAmount] = useState('');
  const [collectUpiAmount, setCollectUpiAmount] = useState('');
  const [collectRemarks, setCollectRemarks] = useState('');
  const [collectBusy, setCollectBusy] = useState(false);
  const [collectErrors, setCollectErrors] = useState({});
  const [collectIdemKey, setCollectIdemKey] = useState('');
  const collectLockRef = useRef(false);

  // Edit / Delete state for collection entries
  const [editEntry, setEditEntry] = useState(null);
  const [delEntry, setDelEntry] = useState(null);
  const [delBusy, setDelBusy] = useState(false);

  const endpoint = REGISTER_ENDPOINT[frequency] || '/api/daily-register';
  const showMonthFilter = true;

  const load = (targetLoanId = null, townOverride = undefined) => {
    const activeTown = townOverride !== undefined ? townOverride : townFilter;
    setLoading(true);
    setError(null);
    const params = {};
    if (q) params.q = q;
    if (activeTown) params.location = activeTown;
    api.get(endpoint, { params: Object.keys(params).length ? params : undefined })
      .then((r) => {
        setData(r.data);
        const matchId = targetLoanId || selectedLoan?.id;
        if (matchId) {
          const updated = (r.data?.loans || []).find((x) => x.id === Number(matchId));
          setSelectedLoan(updated || null);
        }
      })
      .catch(setError)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setSelectedLoan(null);
    setQ('');
    setTownFilter('');
    setSelectedMonthDue('');
    setMonthSearch('');
    setMonthDropOpen(false);
    load(initialLoanId, '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frequency, initialLoanId]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (monthDropRef.current && !monthDropRef.current.contains(e.target)) {
        setMonthDropOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const openCollectModal = () => {
    setCollectDate(today());
    setCollectAmount('');
    setCollectBillNo('');
    setCollectModeId(cashMode?.id ? String(cashMode.id) : '');
    setCollectAccountId(officeCash?.id ? String(officeCash.id) : '');
    setCollectCashAmount('');
    setCollectUpiAmount('');
    setCollectRemarks('');
    setCollectErrors({});
    setCollectIdemKey(`reg-${selectedLoan?.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setCollectOpen(true);
  };

  const isSplitCollect = splitMode && String(collectModeId) === String(splitMode.id);
  const effectiveCollectAmount = isSplitCollect
    ? fromPaise(toPaise(collectCashAmount) + toPaise(collectUpiAmount))
    : fromPaise(toPaise(collectAmount));

  const submitCollect = async (e) => {
    e.preventDefault();
    if (collectLockRef.current || collectBusy) return;
    if (!selectedLoan?.next_due?.id) {
      toast.error('No pending monthly due remaining on this chit.');
      return;
    }
    collectLockRef.current = true;
    setCollectBusy(true);
    setCollectErrors({});
    try {
      const res = await api.post('/api/collections', {
        installment_id: selectedLoan.next_due.id,
        collection_date: collectDate,
        amount: effectiveCollectAmount,
        bill_no: collectBillNo.trim() || undefined,
        payment_mode_id: Number(collectModeId || cashMode?.id),
        account_id: isSplitCollect ? undefined : (Number(collectAccountId || officeCash?.id) || undefined),
        cash_amount: isSplitCollect ? fromPaise(toPaise(collectCashAmount)) : undefined,
        upi_amount: isSplitCollect ? fromPaise(toPaise(collectUpiAmount)) : undefined,
        cash_account_id: isSplitCollect && officeCash?.id ? Number(officeCash.id) : undefined,
        upi_account_id: isSplitCollect && bankAccount?.id ? Number(bankAccount.id) : undefined,
        remarks: collectRemarks.trim() || undefined,
        idempotency_key: collectIdemKey || undefined,
      });
      toast.success(`Collected ${money(res.data?.collection?.amount ?? effectiveCollectAmount)}`);
      setCollectOpen(false);
      load();
    } catch (err) {
      if (err.errors) {
        setCollectErrors(Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])));
      } else {
        toast.error(err.message);
      }
    } finally {
      collectLockRef.current = false;
      setCollectBusy(false);
    }
  };

  const confirmDeleteEntry = async () => {
    if (!delEntry) return;
    setDelBusy(true);
    try {
      await api.del(`/api/collections/${delEntry.id}`, { reason: 'Deleted from collection register' });
      toast.success('Collection deleted');
      setDelEntry(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDelBusy(false);
    }
  };

  const loans = data?.loans || [];
  const openCustomer = (loan) => {
    setSelectedMonthDue('');
    setMonthSearch('');
    setMonthDropOpen(false);
    setSelectedLoan(loan);
  };
  const dueColLabel = t('col.due_no', 'Due No');
  const duePrefix = t('col.due_prefix', 'Due');
  const billColLabel = t('col.bill_no', 'Bill No');
  const monthlyEmiLabel = t('col.monthly_emi', 'Monthly EMI');
  const formatDueLabel = (dueNos) => (dueNos ? `${duePrefix} ${dueNos}` : '—');
  const [titleKey, titleFallback] = TITLE_KEY[frequency] || TITLE_KEY.daily;
  const pageHeading = t(titleKey, titleFallback);

  if (selectedLoan) {
    const allEntries = selectedLoan.collections || [];
    const nd = selectedLoan.next_due;
    const canModify = can('collection.edit') || can('collection.delete');

    const instOptions = (selectedLoan.installments || []).map((inst) => ({
      value: String(inst.installment_no),
      month: inst.month_ym || '',
      installment_no: inst.installment_no,
      label: inst.month_due_label || `${formatDueLabel(String(inst.installment_no))}`,
      inst,
    }));
    const selectedOpt = instOptions.find((o) => o.value === selectedMonthDue) || null;
    const filteredInstOptions = instOptions.filter((o) => {
      const s = monthSearch.trim().toLowerCase();
      if (!s) return true;
      return o.label.toLowerCase().includes(s) || o.month.includes(s) || String(o.installment_no).includes(s);
    });

    const entriesRaw = selectedOpt
      ? allEntries.filter((e) =>
          String(e.due_nos || '')
            .split(',')
            .map((x) => x.trim())
            .includes(selectedOpt.value)
        )
      : allEntries;

    let runningPaise = 0;
    const entries = entriesRaw.map((e) => {
      runningPaise += toPaise(e.amount);
      return { ...e, display_running_total: fromPaise(runningPaise) };
    });
    const totalCollected = fromPaise(runningPaise);
    const activeDue = selectedOpt ? selectedOpt.inst : nd;

    return (
      <>
        <div className="page-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              className="btn sm secondary"
              onClick={() => {
                setSelectedLoan(null);
                setSelectedMonthDue('');
                setMonthSearch('');
                setMonthDropOpen(false);
              }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <FiArrowLeft size={13} /> {BACK_LABEL[frequency] || BACK_LABEL.daily}
            </button>
            <div>
              <h1 className="page-title" style={{ margin: 0 }}>
                {selectedLoan.customer_name}
                {selectedLoan.location && <span className="muted" style={{ fontSize: 14, fontWeight: 600 }}> ({townLabel(selectedLoan.location)})</span>}
                {' · '}
                <span className="badge PENDING">{selectedLoan.code}</span>
              </h1>
              <div className="muted" style={{ fontSize: 12 }}>
                Chit: {money(selectedLoan.principal_amount)} · <b>{monthlyEmiLabel}: {money(selectedLoan.installment_amount)}</b> · {t('col.total_collected', 'Total Collected')}: {money(selectedLoan.total_paid)} · {t('field.balance', 'Balance')}: {money(selectedLoan.outstanding)}
              </div>
            </div>
          </div>
          {can('collection.create') && nd && (
            <button
              className="btn sm"
              onClick={openCollectModal}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <FiZap size={13} /> {t('action.collect', 'Collect')}
            </button>
          )}
        </div>

        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-body" style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'center' }}>
              <div>
                <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>{monthlyEmiLabel}</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: '#2563eb' }}>{money(activeDue ? activeDue.payable_amount : selectedLoan.installment_amount)}</div>
              </div>
              {activeDue ? (
                <div>
                  <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>
                    {selectedOpt ? selectedOpt.label : t('col.current_due', 'Current Monthly Due')}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>
                    {formatDueLabel(String(activeDue.installment_no))} ({fmtDate(activeDue.due_date)}) · {t('pending.paid', 'Paid')} {money(activeDue.paid_amount)} / {money(activeDue.payable_amount)} · <span style={{ color: '#e11d48' }}>{t('field.balance', 'Balance')} {money(activeDue.balance_amount)}</span>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>{t('field.status', 'Status')}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#16a34a' }}>{t('status.completed', 'Completed')}</div>
                </div>
              )}
            </div>
            <button className="btn sm secondary" onClick={() => load()} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <FiRefreshCw size={12} /> Refresh
            </button>
          </div>
        </div>

        <div className="card" style={{ overflow: 'visible' }}>
          <div className="card-head" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>{t('col.entries', 'Collection Entries')} ({entries.length})</h2>
            {showMonthFilter && instOptions.length > 0 && (
              <div ref={monthDropRef} style={{ position: 'relative', minWidth: 260 }}>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    type="text"
                    placeholder="Select Month – தவணை…"
                    value={monthDropOpen ? monthSearch : (selectedOpt ? selectedOpt.label : '')}
                    onFocus={() => { setMonthSearch(''); setMonthDropOpen(true); }}
                    onChange={(e) => { setMonthSearch(e.target.value); setMonthDropOpen(true); }}
                    style={{ width: '100%', paddingRight: selectedMonthDue ? 48 : 28, cursor: 'pointer', fontSize: 13, padding: '6px 10px' }}
                    aria-label="Filter by Month and தவணை"
                  />
                  {selectedMonthDue && (
                    <button
                      type="button"
                      title="Clear Month – தவணை filter"
                      onClick={() => {
                        setSelectedMonthDue('');
                        setMonthSearch('');
                        setMonthDropOpen(false);
                      }}
                      style={{
                        position: 'absolute', right: 24, background: 'transparent', border: 'none',
                        cursor: 'pointer', color: '#64748b', display: 'flex', alignItems: 'center', padding: 2,
                      }}
                    >
                      <FiX size={14} />
                    </button>
                  )}
                  <FiChevronDown
                    size={14}
                    onClick={() => setMonthDropOpen((o) => !o)}
                    style={{ position: 'absolute', right: 8, color: '#64748b', cursor: 'pointer' }}
                  />
                </div>
                {monthDropOpen && (
                  <div style={{
                    position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 40,
                    background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: 8,
                    marginTop: 4, maxHeight: 260, overflowY: 'auto', boxShadow: '0 8px 20px rgba(0,0,0,0.12)',
                  }}>
                    <div
                      onClick={() => {
                        setSelectedMonthDue('');
                        setMonthSearch('');
                        setMonthDropOpen(false);
                      }}
                      style={{
                        padding: '8px 12px', cursor: 'pointer', fontSize: 13,
                        borderBottom: '1px solid #f1f5f9',
                        fontWeight: !selectedMonthDue ? 700 : 500,
                        background: !selectedMonthDue ? '#eff6ff' : '#ffffff',
                      }}
                    >
                      All Months – தவணை
                    </div>
                    {filteredInstOptions.length === 0 ? (
                      <div className="muted" style={{ padding: '10px 12px', fontSize: 12 }}>No matching month / தவணை</div>
                    ) : (
                      filteredInstOptions.map((opt) => (
                        <div
                          key={opt.value}
                          onClick={() => {
                            setSelectedMonthDue(opt.value);
                            setMonthSearch('');
                            setMonthDropOpen(false);
                          }}
                          style={{
                            padding: '8px 12px', cursor: 'pointer', fontSize: 13,
                            borderBottom: '1px solid #f1f5f9',
                            fontWeight: selectedMonthDue === opt.value ? 700 : 500,
                            background: selectedMonthDue === opt.value ? '#eff6ff' : '#ffffff',
                          }}
                        >
                          {opt.label}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          {entries.length === 0 ? (
            <div className="card-body">
              <EmptyState
                title={selectedOpt ? `No collections for ${selectedOpt.label}` : 'No collections recorded yet'}
                hint="Click Collect to record a payment toward this customer's monthly EMI."
              />
            </div>
          ) : (
            <div className="table-wrap">
              <table className="grid">
                <thead>
                  <tr>
                    <th className="nowrap">S.No</th>
                    <th className="nowrap">{dueColLabel}</th>
                    <th className="nowrap">Date</th>
                    <th className="nowrap">{billColLabel}</th>
                    <th className="nowrap">Mode</th>
                    <th className="nowrap">Notes</th>
                    <th className="right nowrap">Amount</th>
                    <th className="right nowrap">Total</th>
                    {canModify && <th className="right nowrap">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry, idx) => {
                    const isSplit = String(entry.payment_mode_code || '').toUpperCase() === 'SPLIT' || (Number(entry.cash_amount) > 0 && Number(entry.upi_amount) > 0);
                    return (
                    <tr key={entry.id}>
                      <td className="nowrap">{idx + 1}</td>
                      <td className="nowrap" style={{ fontWeight: 700 }}>{formatDueLabel(entry.due_nos)}</td>
                      <td className="nowrap">{fmtDate(entry.collection_date)}</td>
                      <td className="nowrap">{entry.bill_no || '—'}</td>
                      <td className="nowrap">
                        <span className="badge PENDING">{entry.payment_mode || '—'}</span>
                        {isSplit && (
                          <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>
                            Cash {money(entry.cash_amount || 0)} + UPI {money(entry.upi_amount || 0)}
                          </div>
                        )}
                      </td>
                      <td style={{ maxWidth: 180 }}>{entry.remarks || '—'}</td>
                      <td className="right nowrap" style={{ color: '#10b981', fontWeight: 700 }}>{money(entry.amount)}</td>
                      <td className="right nowrap" style={{ fontWeight: 700 }}>{money(entry.display_running_total)}</td>
                      {canModify && (
                        <td className="right nowrap">
                          <div style={{ display: 'inline-flex', gap: 6, justifyContent: 'flex-end' }}>
                            {can('collection.edit') && (
                              <button className="btn-icon" title="Edit Collection" onClick={() => setEditEntry(entry)}>
                                <FiEdit2 size={14} />
                              </button>
                            )}
                            {can('collection.delete') && (
                              <button className="btn-icon danger" title="Delete Collection" onClick={() => setDelEntry(entry)}>
                                <FiTrash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr style={{ background: '#f8fafc', fontWeight: 800 }}>
                    <td colSpan={6} className="right">{t('col.total_collected', 'Total Collected')}</td>
                    <td className="right" style={{ color: '#10b981' }}>{money(totalCollected)}</td>
                    <td className="right">{money(totalCollected)}</td>
                    {canModify && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>

        {collectOpen && (
          <Modal
            title={`${t('action.collect', 'Collect')} — ${selectedLoan.customer_name} (${selectedLoan.code})`}
            onClose={() => !collectBusy && setCollectOpen(false)}
            footer={
              <>
                <button type="button" className="btn secondary" onClick={() => setCollectOpen(false)} disabled={collectBusy}>{t('action.cancel', 'Cancel')}</button>
                <button type="submit" form="freq-collect-form" className="btn" disabled={collectBusy || !(effectiveCollectAmount > 0)}>
                  {collectBusy ? 'Saving…' : t('action.save', 'Save')}
                </button>
              </>
            }
          >
            <form id="freq-collect-form" onSubmit={submitCollect}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
                {monthlyEmiLabel}: <b>{money(selectedLoan.installment_amount)}</b>
                {nd && <> · {formatDueLabel(String(nd.installment_no))} {t('field.balance', 'Balance')}: <b>{money(nd.balance_amount)}</b></>}
              </div>
              <div className="form-grid">
                <Field label="Date *" error={collectErrors.collection_date}>
                  <input
                    type="date"
                    value={collectDate}
                    onChange={(e) => setCollectDate(e.target.value)}
                    required
                  />
                </Field>
                <Field label="Payment Mode">
                  <select
                    value={collectModeId}
                    onChange={(e) => {
                      const nextModeId = e.target.value;
                      setCollectModeId(nextModeId);
                      const m = modes.find((x) => String(x.id) === String(nextModeId));
                      const wantType = String(m?.code || '').toUpperCase() === 'CASH' ? 'cash' : 'bank';
                      const acc = accounts.find((a) => a.type === wantType) || accounts[0];
                      if (acc) setCollectAccountId(String(acc.id));
                    }}
                  >
                    {modes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </Field>
                {isSplitCollect ? (
                  <>
                    <Field label="Cash Amount (₹) *" error={collectErrors.cash_amount}>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={collectCashAmount}
                        onChange={(e) => setCollectCashAmount(e.target.value)}
                        placeholder="Cash portion"
                        autoFocus
                      />
                    </Field>
                    <Field label="UPI Amount (₹) *" error={collectErrors.upi_amount}>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={collectUpiAmount}
                        onChange={(e) => setCollectUpiAmount(e.target.value)}
                        placeholder="UPI portion"
                      />
                    </Field>
                  </>
                ) : (
                  <Field label="Amount (₹) *" error={collectErrors.amount}>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={collectAmount}
                      onChange={(e) => setCollectAmount(e.target.value)}
                      placeholder="Enter amount collected"
                      autoFocus
                      required
                    />
                  </Field>
                )}
                <Field label={`${billColLabel} (Optional)`} error={collectErrors.bill_no}>
                  <input
                    type="text"
                    value={collectBillNo}
                    onChange={(e) => setCollectBillNo(e.target.value)}
                    placeholder="Enter bill number"
                  />
                </Field>
              </div>
              <Field label="Notes (Optional)" error={collectErrors.remarks}>
                <input
                  type="text"
                  value={collectRemarks}
                  onChange={(e) => setCollectRemarks(e.target.value)}
                  placeholder="Enter note / remarks…"
                />
              </Field>
            </form>
          </Modal>
        )}

        {editEntry && (
          <CollectionEditModal
            collection={editEntry}
            onClose={() => setEditEntry(null)}
            onDone={() => { setEditEntry(null); load(); }}
          />
        )}

        {delEntry && (
          <Confirm
            title={`Delete collection of ${money(delEntry.amount)}?`}
            danger
            busy={delBusy}
            message={`This will remove the collection entry${delEntry.bill_no ? ` (Bill: ${delEntry.bill_no})` : ''} and recalculate installment allocations.`}
            confirmLabel={t('action.delete', 'Delete')}
            onConfirm={confirmDeleteEntry}
            onClose={() => setDelEntry(null)}
          />
        )}
      </>
    );
  }

  return (
    <>
      {!embedded && (
        <div className="page-header">
          <div>
            <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {frequency === 'daily' ? <FiCalendar /> : <FiCreditCard />}
              {pageHeading}
            </h1>
            <div className="muted" style={{ fontSize: 12 }}>
              Click any customer row to view their monthly EMI and record collections.
            </div>
          </div>
          <button className="btn sm secondary" onClick={() => load()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <FiRefreshCw size={13} /> Refresh
          </button>
        </div>
      )}

      <div className="toolbar">
        <input
          type="search"
          placeholder="Search customer name, code, mobile, chit code…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') load(); }}
        />
        <select
          value={townFilter}
          onChange={(e) => {
            const val = e.target.value;
            setTownFilter(val);
            load(null, val);
          }}
        >
          <option value="">All Towns</option>
          {TOWNS.map((tw) => <option key={tw} value={tw}>{townLabel(tw)}</option>)}
        </select>
        <button className="btn sm" onClick={() => load()}>{t('field.search', 'Search')}</button>
        {embedded && (
          <button className="btn sm secondary" onClick={() => load()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <FiRefreshCw size={13} /> Refresh
          </button>
        )}
      </div>

      {loading && <Spinner />}
      {error && <ErrorState error={error} onRetry={() => load()} />}
      {!loading && !error && loans.length === 0 && (
        <EmptyState
          title={`No active ${frequency} collection chits`}
          hint={`Chits with ${frequency} collection style will appear here.`}
        />
      )}

      {!loading && !error && loans.length > 0 && (
        <div className="card">
          <div className="table-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th className="nowrap">S.No</th>
                  <th>Customer</th>
                  <th className="nowrap">{t('field.chit_code', 'Chit Code')}</th>
                  <th className="right nowrap">{t('field.principal_amount', 'Chit Amount')}</th>
                  <th className="right nowrap">{monthlyEmiLabel}</th>
                  <th className="right nowrap">{t('pending.paid', 'Paid')}</th>
                  <th className="right nowrap">{t('field.balance', 'Balance')}</th>
                  <th className="right nowrap">Action</th>
                </tr>
              </thead>
              <tbody>
                {loans.map((l, idx) => (
                  <tr key={l.id} style={{ cursor: 'pointer' }} onClick={() => openCustomer(l)}>
                    <td className="nowrap">{idx + 1}</td>
                    <td>
                      <div style={{ fontWeight: 700 }}>
                        {l.customer_name}
                        {l.location && <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}> ({townLabel(l.location)})</span>}
                      </div>
                      <div className="muted" style={{ fontSize: 11 }}>{l.customer_code} · {l.mobile || '—'}</div>
                    </td>
                    <td className="nowrap"><span className="badge PENDING">{l.code}</span></td>
                    <td className="right nowrap">{money(l.principal_amount)}</td>
                    <td className="right nowrap" style={{ fontWeight: 700 }}>{money(l.installment_amount)}</td>
                    <td className="right nowrap" style={{ color: '#10b981', fontWeight: 700 }}>{money(l.total_paid)}</td>
                    <td className="right nowrap" style={{ color: '#e11d48', fontWeight: 700 }}>{money(l.outstanding)}</td>
                    <td className="right nowrap" onClick={(e) => e.stopPropagation()}>
                      <button className="btn sm" onClick={() => openCustomer(l)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <FiZap size={12} /> {t('action.collect', 'Collect')}
                      </button>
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
