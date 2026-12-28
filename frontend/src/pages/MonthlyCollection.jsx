import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../api/client';
import { Spinner, EmptyState, Modal, Field } from '../components/ui';
import Collection from './Collection';
import { useAuth } from '../state/AuthContext';
import { useToast } from '../state/ToastContext';
import { FiUsers, FiPlus, FiZap, FiEye, FiTrash2, FiArrowLeft, FiEdit2 } from 'react-icons/fi';

export default function MonthlyCollection() {
  const { can } = useAuth();
  const toast = useToast();

  const [tab, setTab] = useState('groups'); // 'groups' | 'all'
  const [groups, setGroups] = useState([]);
  const [groupQ, setGroupQ] = useState('');
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [groupDetail, setGroupDetail] = useState(null);
  const [loadingMembers, setLoadingMembers] = useState(false);

  // Create / Edit Group modal
  const [createOpen, setCreateOpen] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState(null);
  const [groupName, setGroupName] = useState('');
  const [loanId, setLoanId] = useState('');
  const [chits, setChits] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [custSearch, setCustSearch] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState([]);
  const [busy, setBusy] = useState(false);

  const loadGroups = (qVal = groupQ) => {
    setLoadingGroups(true);
    api.get('/api/monthly-groups', { params: qVal ? { q: qVal } : undefined })
      .then((r) => setGroups(r.data || []))
      .catch(() => {})
      .finally(() => setLoadingGroups(false));
  };

  useEffect(() => { loadGroups(''); }, []);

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

  const openCreateModal = async () => {
    setEditingGroupId(null);
    setCreateOpen(true);
    setGroupName('');
    setLoanId('');
    setSelectedMemberIds([]);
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

  const openEditModal = async (g) => {
    setEditingGroupId(g.id);
    setCreateOpen(true);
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
      setSelectedMemberIds((mr.data?.members || []).map((m) => m.customer_id));
    } catch {}
  };

  const toggleMember = (cid) => {
    setSelectedMemberIds((prev) =>
      prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]
    );
  };

  const saveGroup = async () => {
    if (!groupName.trim()) return toast.error('Group name is required');
    if (selectedMemberIds.length === 0) return toast.error('Select at least one member');
    setBusy(true);
    try {
      const payload = {
        group_name: groupName.trim(),
        loan_id: loanId ? Number(loanId) : null,
        member_ids: selectedMemberIds,
      };
      if (editingGroupId) {
        await api.put(`/api/monthly-groups/${editingGroupId}`, payload);
        toast.success(`Group "${groupName.trim()}" updated`);
        if (selectedGroup?.id === editingGroupId) {
          openGroup({ ...selectedGroup, group_name: groupName.trim(), loan_id: payload.loan_id });
        }
      } else {
        await api.post('/api/monthly-groups', payload);
        toast.success(`Group "${groupName.trim()}" created with ${selectedMemberIds.length} members`);
      }
      setCreateOpen(false);
      loadGroups('');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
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
      loadGroups();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const monthlyCustomerIds = new Set(
    chits
      .filter((ch) => String(ch.frequency || '').toLowerCase() === 'monthly')
      .map((ch) => ch.customer_id)
  );

  const filteredCustomers = customers.filter((c) => {
    if (!monthlyCustomerIds.has(c.id)) return false;
    const s = custSearch.trim().toLowerCase();
    if (!s) return true;
    return (c.name || '').toLowerCase().includes(s)
      || (c.customer_code || '').toLowerCase().includes(s)
      || (c.mobile || '').toLowerCase().includes(s);
  });

  const groupModal = createOpen && (
    <Modal
      title={editingGroupId ? 'Edit Monthly Chit Group' : 'Create Monthly Chit Group'}
      onClose={() => setCreateOpen(false)}
      footer={
        <>
          <button className="btn secondary" onClick={() => setCreateOpen(false)} disabled={busy}>Cancel</button>
          <button className="btn" onClick={saveGroup} disabled={busy}>
            {busy ? 'Saving…' : `Save Group (${selectedMemberIds.length} Members)`}
          </button>
        </>
      }
    >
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
      <Field label={`Select Members (${selectedMemberIds.length} selected)`}>
        <input
          type="search"
          placeholder="Search customer name, code, mobile…"
          value={custSearch}
          onChange={(e) => setCustSearch(e.target.value)}
          style={{ marginBottom: 8 }}
        />
        <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid #cbd5e1', borderRadius: 8, padding: 8 }}>
          {filteredCustomers.map((c) => (
            <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 4px', cursor: 'pointer', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={selectedMemberIds.includes(c.id)}
                onChange={() => toggleMember(c.id)}
              />
              <span><b>{c.name}</b> <span className="muted">({c.customer_code}) {c.mobile || ''}</span></span>
            </label>
          ))}
        </div>
      </Field>
    </Modal>
  );

  // Group Members View
  if (selectedGroup) {
    const members = groupDetail?.members || [];
    return (
      <>
        <div className="page-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="btn sm secondary" onClick={() => { setSelectedGroup(null); setGroupDetail(null); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <FiArrowLeft size={13} /> Back to Monthly
            </button>
            <div>
              <h1 className="page-title" style={{ margin: 0 }}>
                {selectedGroup.group_name} ({members.length} Members)
              </h1>
              {selectedGroup.chit_code && (
                <div className="muted" style={{ fontSize: 12 }}>
                  Chit: <span className="badge PENDING">{selectedGroup.chit_code}</span> · {money(selectedGroup.principal_amount)}
                </div>
              )}
            </div>
          </div>
          {can('collection.create') && (
            <button className="btn sm" onClick={() => openEditModal(selectedGroup)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <FiPlus size={13} /> Add / Edit Customers
            </button>
          )}
        </div>

        {loadingMembers ? <Spinner /> : members.length === 0 ? (
          <EmptyState title="No members in this group" hint="Delete and recreate or add members." />
        ) : (
          <div className="card">
            <div className="table-wrap">
              <table className="grid">
                <thead>
                  <tr>
                    <th className="nowrap">S.No</th>
                    <th>Customer</th>
                    <th className="nowrap">Chit Code</th>
                    <th className="right nowrap">Pending Due</th>
                    <th className="right nowrap">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m, idx) => (
                    <tr key={m.customer_id}>
                      <td className="nowrap">{idx + 1}</td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{m.customer_name}</div>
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
        {groupModal}
      </>
    );
  }

  return (
    <>
      <div className="page-header">
        <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FiUsers /> Monthly Collection &amp; Groups
        </h1>
        {can('collection.create') && (
          <button className="btn sm" onClick={openCreateModal} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <FiPlus size={14} /> Create Group
          </button>
        )}
      </div>

      <div className="sub-tab-bar" style={{ marginBottom: 16 }}>
        <button className={`sub-tab ${tab === 'groups' ? 'active' : ''}`} onClick={() => setTab('groups')}>
          Chit Groups ({groups.length})
        </button>
        <button className={`sub-tab ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>
          All Monthly Chits
        </button>
      </div>

      {/* Group Search & Cards */}
      {tab === 'groups' && (
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="card-head">
          <h2>Chit Groups</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="search"
              placeholder="Search group name (e.g. Group A)…"
              value={groupQ}
              onChange={(e) => { setGroupQ(e.target.value); loadGroups(e.target.value); }}
              style={{ minWidth: 320, padding: '8px 12px', fontSize: 13 }}
            />
          </div>
        </div>
        <div className="card-body">
          {loadingGroups ? <Spinner /> : groups.length === 0 ? (
            <div className="muted" style={{ fontSize: 13 }}>
              No groups created yet. Click <b>+ Create Group</b> to map members into Group A / Group B.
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
                      <button className="btn sm secondary" onClick={() => openEditModal(g)} title="Edit Group">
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
      )}

      {/* Normal Monthly Workload */}
      {tab === 'all' && <Collection key="monthly" defaultSchedule="MONTHLY_DAILY" pageTitle="All Monthly Chits" />}

      {groupModal}
    </>
  );
}
