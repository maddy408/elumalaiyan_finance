import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, money, fmtDate } from '../api/client';
import { Spinner, ErrorState, EmptyState, Modal, Field } from '../components/ui';
import { useList } from '../hooks/useList';
import { useAuth } from '../state/AuthContext';
import { useI18n, TOWNS } from '../state/I18nContext';
import { useToast } from '../state/ToastContext';
import {
  FiX, FiFileText, FiPhone, FiArrowRight, FiDownload,
  FiPlus, FiUsers, FiArrowLeft, FiEdit2, FiTrash2, FiZap, FiEye, FiUserPlus,
} from 'react-icons/fi';

const today = () => new Date().toISOString().slice(0, 10);

export default function Collection({ defaultSchedule = '', pageTitle = 'Collection' }) {
  const nav = useNavigate();
  const { can } = useAuth();
  const { townLabel } = useI18n();
  const toast = useToast();

  const [tab, setTab] = useState('entries'); // 'entries' | 'groups' | 'workload'

  // ---- 1. Date-based Daily Collection Entries ----
  const [entryDate, setEntryDate] = useState(today());
  const [entryTown, setEntryTown] = useState('');
  const [entryFreq, setEntryFreq] = useState('');
  const [entryQ, setEntryQ] = useState('');
  const [entriesData, setEntriesData] = useState(null);
  const [entriesLoading, setEntriesLoading] = useState(true);
  const [entriesError, setEntriesError] = useState(null);

  const loadEntries = (overrides = {}) => {
    const d = overrides.date !== undefined ? overrides.date : entryDate;
    const loc = overrides.town !== undefined ? overrides.town : entryTown;
    const freq = overrides.freq !== undefined ? overrides.freq : entryFreq;
    const q = overrides.q !== undefined ? overrides.q : entryQ;
    setEntriesLoading(true);
    setEntriesError(null);
    api.get('/api/collections', {
      params: {
        status: 'posted',
        date_from: d || undefined,
        date_to: d || undefined,
        location: loc || undefined,
        frequency: freq || undefined,
        q: q || undefined,
        order: 'asc',
        per_page: 200,
      },
    })
      .then((r) => setEntriesData(r))
      .catch(setEntriesError)
      .finally(() => setEntriesLoading(false));
  };

  useEffect(() => {
    if (tab === 'entries') loadEntries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // ---- 2. Chit Groups ----
  const [groups, setGroups] = useState([]);
  const [groupQ, setGroupQ] = useState('');
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [groupDetail, setGroupDetail] = useState(null);
  const [loadingMembers, setLoadingMembers] = useState(false);

  // Create / Edit / Add-Member Modal state
  const [groupModalMode, setGroupModalMode] = useState(null); // null | 'create' | 'edit' | 'add_members'
  const [editingGroupId, setEditingGroupId] = useState(null);
  const [groupName, setGroupName] = useState('');
  const [loanId, setLoanId] = useState('');
  const [chits, setChits] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [custSearch, setCustSearch] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState([]);
  const [existingMemberIds, setExistingMemberIds] = useState([]);
  const [groupBusy, setGroupBusy] = useState(false);

  const loadGroups = (qVal = groupQ) => {
    setLoadingGroups(true);
    api.get('/api/monthly-groups', { params: qVal ? { q: qVal } : undefined })
      .then((r) => setGroups(r.data || []))
      .catch(() => {})
      .finally(() => setLoadingGroups(false));
  };

  useEffect(() => {
    loadGroups('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openGroup = async (g) => {
    setSelectedGroup(g);
    setLoadingMembers(true);
    try {
      const r = await api.get(`/api/monthly-groups/${g.id}/members`);
      setGroupDetail(r.data);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoadingMembers(false);
    }
  };

  const openCreateGroupModal = async () => {
    setGroupModalMode('create');
    setEditingGroupId(null);
    setGroupName('');
    setLoanId('');
    setSelectedMemberIds([]);
    setExistingMemberIds([]);
    setCustSearch('');
    try {
      const [lr, cr] = await Promise.all([
        api.get('/api/loans', { params: { per_page: 200, status: 'active' } }),
        api.get('/api/customers', { params: { per_page: 500 } }),
      ]);
      setChits(lr.data || []);
      setCustomers(cr.data || []);
    } catch {}
  };

  const openEditGroupModal = async (g) => {
    setGroupModalMode('edit');
    setEditingGroupId(g.id);
    setGroupName(g.group_name || '');
    setLoanId(g.loan_id ? String(g.loan_id) : '');
    setCustSearch('');
    try {
      const [lr, cr, mr] = await Promise.all([
        api.get('/api/loans', { params: { per_page: 200, status: 'active' } }),
        api.get('/api/customers', { params: { per_page: 500 } }),
        api.get(`/api/monthly-groups/${g.id}/members`),
      ]);
      setChits(lr.data || []);
      setCustomers(cr.data || []);
      const ids = (mr.data?.members || []).map((m) => m.customer_id);
      setSelectedMemberIds(ids);
      setExistingMemberIds(ids);
    } catch {}
  };

  const openAddMembersModal = async () => {
    if (!selectedGroup) return;
    setGroupModalMode('add_members');
    setEditingGroupId(selectedGroup.id);
    setGroupName(groupDetail?.group?.group_name || selectedGroup.group_name || '');
    setLoanId((groupDetail?.group?.loan_id || selectedGroup.loan_id) ? String(groupDetail?.group?.loan_id || selectedGroup.loan_id) : '');
    const currentIds = (groupDetail?.members || []).map((m) => m.customer_id);
    setExistingMemberIds(currentIds);
    setSelectedMemberIds([]);
    setCustSearch('');
    try {
      const cr = await api.get('/api/customers', { params: { per_page: 500 } });
      setCustomers(cr.data || []);
    } catch {}
  };

  const toggleMember = (cid) => {
    setSelectedMemberIds((prev) =>
      prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]
    );
  };

  const saveGroup = async () => {
    if (groupModalMode === 'add_members') {
      if (selectedMemberIds.length === 0) return toast.error('Select at least one customer to add');
      setGroupBusy(true);
      try {
        const mergedIds = Array.from(new Set([...existingMemberIds, ...selectedMemberIds]));
        await api.put(`/api/monthly-groups/${editingGroupId}`, {
          group_name: groupName.trim(),
          loan_id: loanId ? Number(loanId) : null,
          member_ids: mergedIds,
        });
        toast.success(`Added ${selectedMemberIds.length} member(s) to "${groupName.trim()}"`);
        setGroupModalMode(null);
        openGroup(selectedGroup);
        loadGroups('');
      } catch (e) {
        toast.error(e.message);
      } finally {
        setGroupBusy(false);
      }
      return;
    }

    if (!groupName.trim()) return toast.error('Group name is required');
    if (selectedMemberIds.length === 0) return toast.error('Select at least one member');
    setGroupBusy(true);
    try {
      const payload = {
        group_name: groupName.trim(),
        loan_id: loanId ? Number(loanId) : null,
        member_ids: selectedMemberIds,
      };
      if (groupModalMode === 'edit' && editingGroupId) {
        await api.put(`/api/monthly-groups/${editingGroupId}`, payload);
        toast.success(`Group "${groupName.trim()}" updated`);
        if (selectedGroup?.id === editingGroupId) {
          openGroup({ ...selectedGroup, group_name: groupName.trim(), loan_id: payload.loan_id });
        }
      } else {
        await api.post('/api/monthly-groups', payload);
        toast.success(`Group "${groupName.trim()}" created with ${selectedMemberIds.length} members`);
        setTab('groups');
      }
      setGroupModalMode(null);
      loadGroups('');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setGroupBusy(false);
    }
  };

  const deleteGroup = async (g) => {
    if (!window.confirm(`Delete group "${g.group_name}"?`)) return;
    try {
      await api.del(`/api/monthly-groups/${g.id}`);
      toast.success('Group deleted');
      if (selectedGroup?.id === g.id) {
        setSelectedGroup(null);
        setGroupDetail(null);
      }
      loadGroups('');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const existingSet = new Set(existingMemberIds);
  const availableCustomers = customers.filter((c) => {
    if (groupModalMode === 'add_members' && existingSet.has(c.id)) {
      return false; // Hide members already in this group
    }
    const s = custSearch.trim().toLowerCase();
    if (!s) return true;
    return (c.name || '').toLowerCase().includes(s)
      || (c.customer_code || '').toLowerCase().includes(s)
      || (c.mobile || '').toLowerCase().includes(s)
      || (c.location || '').toLowerCase().includes(s);
  });

  // ---- 3. Existing Collection Workload ----
  const list = useList('/api/collection/workload', {
    initialPerPage: 25,
    filters: defaultSchedule ? { schedule_type: defaultSchedule } : {},
  });

  const loans = list.extra?.loans || [];
  const entries = entriesData?.data || [];
  const totalDayCollected = entriesData?.pagination?.summary?.total_amount ?? entries.reduce((s, r) => s + Number(r.amount || 0), 0);

  const formatGroup = (row) => {
    const freqLabel = row.frequency ? row.frequency.charAt(0).toUpperCase() + row.frequency.slice(1) : '—';
    return row.chit_group_name ? `${freqLabel} (${row.chit_group_name})` : freqLabel;
  };

  const groupModal = groupModalMode && (
    <Modal
      title={
        groupModalMode === 'add_members'
          ? `Add Members — ${groupName}`
          : groupModalMode === 'edit'
            ? 'Edit Chit Group'
            : 'Create Chit Group'
      }
      onClose={() => !groupBusy && setGroupModalMode(null)}
      footer={
        <>
          <button className="btn secondary" onClick={() => setGroupModalMode(null)} disabled={groupBusy}>Cancel</button>
          <button className="btn" onClick={saveGroup} disabled={groupBusy}>
            {groupBusy
              ? 'Saving…'
              : groupModalMode === 'add_members'
                ? `Add (${selectedMemberIds.length})`
                : `Save Group (${selectedMemberIds.length} Members)`}
          </button>
        </>
      }
    >
      {groupModalMode !== 'add_members' && (
        <>
          <Field label="Group Name *">
            <input value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="e.g. Group A" />
          </Field>
          <Field label="Select Chit (Optional)">
            <select value={loanId} onChange={(e) => setLoanId(e.target.value)}>
              <option value="">-- Any / Multiple Chits --</option>
              {chits.map((ch) => (
                <option key={ch.id} value={ch.id}>{ch.code} — {ch.customer_name} ({money(ch.principal_amount)})</option>
              ))}
            </select>
          </Field>
        </>
      )}
      <Field label={`${groupModalMode === 'add_members' ? 'Select Customers to Add' : 'Select Members'} (${selectedMemberIds.length} selected)`}>
        <input
          type="search"
          placeholder="Search customer name, code, mobile, town…"
          value={custSearch}
          onChange={(e) => setCustSearch(e.target.value)}
          style={{ marginBottom: 8 }}
          autoFocus={groupModalMode === 'add_members'}
        />
        <div style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid #cbd5e1', borderRadius: 8, padding: 8 }}>
          {availableCustomers.length === 0 ? (
            <div className="muted" style={{ padding: '10px 6px', fontSize: 12 }}>
              {groupModalMode === 'add_members'
                ? 'No available customers to add.'
                : 'No matching customers.'}
            </div>
          ) : (
            availableCustomers.map((c) => (
              <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 4px', cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={selectedMemberIds.includes(c.id)}
                  onChange={() => toggleMember(c.id)}
                />
                <span>
                  <b>{c.name}</b>
                  {c.location ? <span className="muted"> ({townLabel(c.location)})</span> : null}
                  {' '}
                  <span className="muted">({c.customer_code}) {c.mobile || ''}</span>
                </span>
              </label>
            ))
          )}
        </div>
      </Field>
    </Modal>
  );

  return (
    <>
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <h1 className="page-title">{pageTitle}</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {tab === 'entries' && (
            <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, padding: '6px 14px', fontSize: 13 }}>
              <span className="muted">Collected ({fmtDate(entryDate)}): </span>
              <b style={{ color: '#10b981', fontSize: 15 }}>{money(totalDayCollected)}</b>
            </div>
          )}
          {can('collection.create') && (
            <button className="btn sm" onClick={openCreateGroupModal} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FiPlus size={14} /> Create Group
            </button>
          )}
        </div>
      </div>

      <div className="sub-tab-bar" style={{ marginBottom: 16 }}>
        <button className={`sub-tab-btn ${tab === 'entries' ? 'active' : ''}`} onClick={() => setTab('entries')}>
          Daily Collection Entries
        </button>
        <button className={`sub-tab-btn ${tab === 'groups' ? 'active' : ''}`} onClick={() => { setTab('groups'); setSelectedGroup(null); setGroupDetail(null); loadGroups(''); }}>
          <FiUsers size={13} style={{ marginRight: 5, verticalAlign: -2 }} />Chit Groups ({groups.length})
        </button>
        <button className={`sub-tab-btn ${tab === 'workload' ? 'active' : ''}`} onClick={() => setTab('workload')}>
          Collection Workload
        </button>
      </div>

      {tab === 'entries' && (
        <>
          <div className="toolbar">
            <input
              type="date"
              value={entryDate}
              onChange={(e) => {
                const v = e.target.value;
                setEntryDate(v);
                loadEntries({ date: v });
              }}
            />
            <select
              value={entryTown}
              onChange={(e) => {
                const v = e.target.value;
                setEntryTown(v);
                loadEntries({ town: v });
              }}
            >
              <option value="">All Towns</option>
              {TOWNS.map((tw) => <option key={tw} value={tw}>{townLabel(tw)}</option>)}
            </select>
            <select
              value={entryFreq}
              onChange={(e) => {
                const v = e.target.value;
                setEntryFreq(v);
                loadEntries({ freq: v });
              }}
            >
              <option value="">All Groups (Daily / Weekly / Monthly)</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
            <input
              type="search"
              placeholder="Search customer, bill no, chit code…"
              value={entryQ}
              onChange={(e) => setEntryQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') loadEntries(); }}
            />
            <button className="btn sm" onClick={() => loadEntries()}>Search</button>
            <div style={{ flex: 1 }} />
            {(can('collection.export') || can('reports.export')) && (
              <button
                className="btn secondary"
                onClick={() =>
                  api.download('/api/export/collections', {
                    date_from: entryDate || undefined,
                    date_to: entryDate || undefined,
                    location: entryTown || undefined,
                    frequency: entryFreq || undefined,
                    q: entryQ || undefined,
                    order: 'asc',
                  }).catch((e) => toast.error(e.message))
                }
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <FiDownload size={13} /> Export Excel
              </button>
            )}
          </div>

          {entriesLoading && <Spinner />}
          {entriesError && <ErrorState error={entriesError} onRetry={() => loadEntries()} />}
          {!entriesLoading && !entriesError && entries.length === 0 && (
            <EmptyState
              title={`No collections recorded on ${fmtDate(entryDate)}`}
              hint="Select another date or clear the town/group filters."
            />
          )}

          {!entriesLoading && !entriesError && entries.length > 0 && (
            <div className="card">
              <div className="table-wrap">
                <table className="grid">
                  <thead>
                    <tr>
                      <th className="nowrap">S.No</th>
                      <th>Customer Name</th>
                      <th className="nowrap">Bill No</th>
                      <th className="nowrap">Group</th>
                      <th className="nowrap">Mode</th>
                      <th className="nowrap">Notes</th>
                      <th className="right nowrap">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((row, idx) => {
                      const isSplit = String(row.payment_mode_code || '').toUpperCase() === 'SPLIT' || (Number(row.cash_amount) > 0 && Number(row.upi_amount) > 0);
                      return (
                      <tr key={row.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/collection/chit/${row.loan_id}`)}>
                        <td className="nowrap">{idx + 1}</td>
                        <td>
                          <div style={{ fontWeight: 700 }}>
                            {row.customer_name}
                            {row.location && <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}> ({townLabel(row.location)})</span>}
                          </div>
                          <div className="muted" style={{ fontSize: 11 }}>{row.customer_code} · {row.loan_code}</div>
                        </td>
                        <td className="nowrap">{row.bill_no || '—'}</td>
                        <td className="nowrap"><span className="badge PENDING">{formatGroup(row)}</span></td>
                        <td className="nowrap">
                          <span className="badge PENDING">{row.payment_mode || '—'}</span>
                          {isSplit && (
                            <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>
                              Cash {money(row.cash_amount || 0)} + UPI {money(row.upi_amount || 0)}
                            </div>
                          )}
                        </td>
                        <td style={{ maxWidth: 180 }}>{row.remarks || '—'}</td>
                        <td className="right nowrap" style={{ color: '#10b981', fontWeight: 700 }}>{money(row.amount)}</td>
                      </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr style={{ background: '#f8fafc', fontWeight: 800 }}>
                      <td colSpan={6} className="right">Total</td>
                      <td className="right" style={{ color: '#10b981' }}>{money(totalDayCollected)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'groups' && (
        selectedGroup ? (
          <>
            <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <button className="btn sm secondary" onClick={() => { setSelectedGroup(null); setGroupDetail(null); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <FiArrowLeft size={13} /> Back to Groups
                </button>
                <div>
                  <h2 style={{ margin: 0, fontSize: 17 }}>
                    {selectedGroup.group_name} ({(groupDetail?.members || []).length} Members)
                  </h2>
                  {selectedGroup.chit_code && (
                    <div className="muted" style={{ fontSize: 12 }}>
                      Chit: <span className="badge PENDING">{selectedGroup.chit_code}</span> · {money(selectedGroup.principal_amount)}
                    </div>
                  )}
                </div>
              </div>
              {can('collection.create') && (
                <button className="btn sm" onClick={openAddMembersModal} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <FiUserPlus size={13} /> Add Member
                </button>
              )}
            </div>

            {loadingMembers ? <Spinner /> : (groupDetail?.members || []).length === 0 ? (
              <EmptyState title="No members in this group" hint="Click Add Member to add customers to this group." />
            ) : (
              <div className="card">
                <div className="table-wrap">
                  <table className="grid">
                    <thead>
                      <tr>
                        <th className="nowrap">S.No</th>
                        <th>Customer Name</th>
                        <th className="nowrap">Chit Code</th>
                        <th className="right nowrap">Pending Due</th>
                        <th className="right nowrap">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(groupDetail?.members || []).map((m, idx) => (
                        <tr key={m.customer_id}>
                          <td className="nowrap">{idx + 1}</td>
                          <td>
                            <div style={{ fontWeight: 700 }}>
                              {m.customer_name}
                              {m.location && <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}> ({townLabel(m.location)})</span>}
                            </div>
                            <div className="muted" style={{ fontSize: 11 }}>{m.customer_code} · {m.mobile || '—'}</div>
                          </td>
                          <td className="nowrap">
                            {m.chit_code ? <span className="badge PENDING">{m.chit_code}</span> : '—'}
                          </td>
                          <td className="right nowrap" style={{ fontWeight: 700, color: Number(m.pending_due) > 0 ? '#e11d48' : '#10b981' }}>
                            {money(m.pending_due || 0)}
                          </td>
                          <td className="right nowrap">
                            <Link
                              className="btn sm secondary"
                              to={m.loan_id ? `/collection/chit/${m.loan_id}` : `/customers/${m.customer_id}`}
                              style={{ marginRight: 6, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              <FiEye size={12} /> View
                            </Link>
                            {can('collection.create') && m.loan_id && (
                              <Link
                                className="btn sm"
                                to={m.next_due_id ? `/collection/chit/${m.loan_id}?due=${m.next_due_id}` : `/collection/chit/${m.loan_id}`}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                              >
                                <FiZap size={12} /> Collect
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
        ) : (
          <div className="card">
            <div className="card-head">
              <h2>Chit Groups</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="search"
                  placeholder="Search group name…"
                  value={groupQ}
                  onChange={(e) => { setGroupQ(e.target.value); loadGroups(e.target.value); }}
                  style={{ minWidth: 260, padding: '8px 12px', fontSize: 13 }}
                />
              </div>
            </div>
            <div className="card-body">
              {loadingGroups ? <Spinner /> : groups.length === 0 ? (
                <div className="muted" style={{ fontSize: 13 }}>
                  No groups created yet. Click <b>+ Create Group</b> to create one.
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
                  {groups.map((g) => (
                    <div
                      key={g.id}
                      onClick={() => openGroup(g)}
                      style={{
                        border: '1.5px solid #cbd5e1', borderRadius: 10, padding: '12px 14px',
                        cursor: 'pointer', background: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 14, color: '#0f172a' }}>{g.group_name}</div>
                        <div className="muted" style={{ fontSize: 11.5 }}>
                          {g.members_count} Members {g.chit_code ? `· ${g.chit_code}` : ''} {g.principal_amount ? `· ${money(g.principal_amount)}` : ''}
                        </div>
                      </div>
                      {can('collection.create') && (
                        <div style={{ display: 'flex', gap: 6 }} onClick={(e) => e.stopPropagation()}>
                          <button className="btn sm secondary" onClick={() => openEditGroupModal(g)} title="Edit Group">
                            <FiEdit2 size={12} />
                          </button>
                          <button className="btn sm danger" onClick={() => deleteGroup(g)} title="Delete Group">
                            <FiTrash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      )}

      {tab === 'workload' && (
        <>
          <div className="toolbar">
            <input type="search" placeholder="Search customer, code, mobile, chit code… (Press Enter to open)"
              value={list.q} onChange={(e) => list.setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && loans.length > 0) {
                  e.preventDefault();
                  nav(`/collection/chit/${loans[0].id}`);
                }
              }} />
            <select value={list.filters.location || ''} onChange={(e) => list.setFilter('location', e.target.value)}>
              <option value="">All Towns</option>
              {TOWNS.map((tw) => <option key={tw} value={tw}>{townLabel(tw)}</option>)}
            </select>
            <select value={list.filters.status || ''} onChange={(e) => list.setFilter('status', e.target.value)}>
              <option value="">All Statuses</option>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="closed">Closed</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <select value={list.filters.only_due || ''} onChange={(e) => list.setFilter('only_due', e.target.value)}>
              <option value="">All chits</option>
              <option value="1">Only with outstanding</option>
            </select>
            {list.hasFilters && <button className="btn secondary" onClick={list.clear} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>Clear filters <FiX size={12} /></button>}
            <div style={{ flex: 1 }} />
            <button className="btn secondary" onClick={() => api.download('/api/reports/templates/collection').catch((e) => toast.error(e.message))}>
              <FiFileText size={13} style={{ marginRight: 5, verticalAlign: -2 }} />Sample Template
            </button>
          </div>

          {list.loading && <Spinner />}
          {list.error && <ErrorState error={list.error} onRetry={list.reload} />}
          {!list.loading && !list.error && loans.length === 0 && (
            <EmptyState title="No collection workload" hint="Chits assigned to you will appear here." />
          )}

          {!list.loading && !list.error && loans.length > 0 && (
            <div className="card">
              <div className="table-wrap">
                <table className="grid">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Chit</th>
                      <th className="right">Due to Pay</th>
                      <th className="right">Installment</th>
                      <th>Next Due</th>
                      <th className="right">Fine</th>
                      <th className="right">Chit Balance</th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {loans.map((loan) => {
                      const nd = loan.next_due;
                      const outstanding = Number(loan.summary?.outstanding_balance || 0);
                      const isDue = outstanding > 0;
                      const fine = nd ? Number((loan.installments || []).find((i) => i.id === nd.id)?.fine_accrued || 0) : 0;
                      const status = (loan.status || '').toLowerCase();
                      const isActive = status === 'active';
                      const statusBadge = status === 'closed' ? { cls: 'closed', label: 'CLOSED' }
                        : status === 'completed' ? { cls: 'COMPLETED', label: 'COMPLETED' }
                        : status === 'cancelled' ? { cls: 'cancelled', label: 'CANCELLED' }
                        : isDue ? { cls: 'OVERDUE', label: 'DUE' }
                        : { cls: 'active', label: 'ACTIVE' };
                      return (
                        <tr key={loan.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/collection/chit/${loan.id}`)}>
                          <td data-label="Customer">
                            <div style={{ fontWeight: 700 }}>
                              {loan.customer_name}
                              {loan.location_name && <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}> ({townLabel(loan.location_name)})</span>}
                            </div>
                            <div className="muted" style={{ fontSize: 11 }}>{loan.customer_code} · <FiPhone size={10} style={{ verticalAlign: -1 }} /> {loan.mobile || '—'}</div>
                          </td>
                          <td data-label="Chit">
                            <span className="badge PENDING" style={{ textTransform: 'none' }}>{loan.code}</span>
                            <div className="muted" style={{ fontSize: 10, marginTop: 2 }}>{money(loan.principal_amount)} chit</div>
                          </td>
                          <td className="right" data-label="Due to Pay" style={{ fontWeight: 800, color: 'var(--rose)', fontSize: 13.5 }}>
                            {money(nd ? nd.balance_amount : loan.installment_amount)}
                          </td>
                          <td className="right" data-label="Installment">{money(loan.installment_amount)}</td>
                          <td data-label="Next Due">
                            {nd ? <>{fmtDate(nd.due_date)} <span className="muted">(#{nd.installment_no})</span></> : '—'}
                          </td>
                          <td className="right" data-label="Fine">{fine > 0 ? money(fine) : '—'}</td>
                          <td data-label="Chit Balance" className="right">
                            <span className="muted" style={{ fontWeight: 600, fontSize: 12 }}>{money(outstanding)}</span>
                          </td>
                          <td data-label="Status">
                            <span className={`badge ${statusBadge.cls}`}>{statusBadge.label}</span>
                          </td>
                          <td className="right" data-label="">
                            <Link className="btn sm" to={`/collection/chit/${loan.id}`} onClick={(e) => e.stopPropagation()}>
                              {isActive ? 'Collect' : 'View'}
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {!list.loading && loans.length > 0 && (
            <div className="pagination" style={{ marginTop: 24 }}>
              <span>{list.pagination.total} chit{list.pagination.total === 1 ? '' : 's'}</span>
              <button className="btn sm secondary" disabled={list.page <= 1} onClick={() => list.setPage(list.page - 1)}>Prev</button>
              <span>Page {list.page} of {Math.max(1, list.pagination.total_pages)}</span>
              <button className="btn sm secondary" disabled={list.page >= list.pagination.total_pages} onClick={() => list.setPage(list.page + 1)}>Next</button>
            </div>
          )}

          <p className="muted" style={{ fontSize: 13, marginTop: 16 }}>
            <Link to="/loans" style={{ fontWeight: 600 }}>Open full chit list <FiArrowRight size={12} style={{ verticalAlign: -2 }} /></Link>
          </p>
        </>
      )}

      {groupModal}
    </>
  );
}
