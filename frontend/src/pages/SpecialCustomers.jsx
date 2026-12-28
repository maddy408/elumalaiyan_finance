import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../api/client';
import { Spinner, ErrorState, EmptyState, Modal, Field } from '../components/ui';
import { useAuth } from '../state/AuthContext';
import { useToast } from '../state/ToastContext';
import { FiUsers, FiRefreshCw, FiChevronRight, FiChevronDown, FiUserPlus, FiTrash2, FiSearch } from 'react-icons/fi';

export default function SpecialCustomers() {
  const { can } = useAuth();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState({});
  const [linkedMap, setLinkedMap] = useState({});
  const [addModal, setAddModal] = useState(null); // parent customer object
  const [allCustomers, setAllCustomers] = useState([]);
  const [selectedChildId, setSelectedChildId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newCust, setNewCust] = useState({ name: '', mobile: '', location: '', address_line1: '' });
  const [busy, setBusy] = useState(false);

  const load = () => {
    setLoading(true);
    setError(null);
    api.get('/api/special-customers', { params: q ? { q } : undefined })
      .then((r) => setData(r.data))
      .catch(setError)
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const toggleExpand = async (custId) => {
    const next = !expanded[custId];
    setExpanded((e) => ({ ...e, [custId]: next }));
    if (next && !linkedMap[custId]) {
      try {
        const r = await api.get(`/api/special-customers/${custId}/linked`);
        setLinkedMap((m) => ({ ...m, [custId]: r.data || [] }));
      } catch (e) {
        toast.error(e.message);
      }
    }
  };

  const refreshLinked = async (custId) => {
    const r = await api.get(`/api/special-customers/${custId}/linked`);
    setLinkedMap((m) => ({ ...m, [custId]: r.data || [] }));
    load();
  };

  const openLinkModal = async (parent) => {
    setAddModal(parent);
    setSelectedChildId('');
    try {
      const r = await api.get('/api/customers', { params: { per_page: 500 } });
      setAllCustomers((r.data || []).filter((c) => c.id !== parent.id));
    } catch {}
  };

  const submitLink = async () => {
    if (!selectedChildId) return toast.error('Select a customer to link');
    setBusy(true);
    try {
      await api.post(`/api/special-customers/${addModal.id}/link`, { customer_id: Number(selectedChildId) });
      toast.success('Customer linked under ' + addModal.name);
      const pid = addModal.id;
      setAddModal(null);
      await refreshLinked(pid);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const unlinkChild = async (parentId, child) => {
    if (!window.confirm(`Remove ${child.name} from this group?`)) return;
    try {
      await api.del(`/api/special-customers/${parentId}/link/${child.id}`);
      toast.success('Customer unlinked');
      await refreshLinked(parentId);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const submitCreate = async () => {
    if (!newCust.name.trim()) return toast.error('Customer name is required');
    setBusy(true);
    try {
      await api.post('/api/customers', newCust);
      toast.success('Special customer created');
      setCreateOpen(false);
      setNewCust({ name: '', mobile: '', location: '', address_line1: '' });
      load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const customers = data?.customers || [];

  return (
    <>
      <div className="page-header">
        <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FiUsers /> Customers &amp; Nominees Directory
        </h1>
        <div style={{ display: 'flex', gap: 8 }}>
          {can('customers.create') && (
            <button className="btn sm" onClick={() => setCreateOpen(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FiUserPlus size={13} /> Create Special Customer
            </button>
          )}
          <button className="btn sm secondary" onClick={load} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <FiRefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <div className="stat accent">
          <div className="label">TOTAL CUSTOMERS</div>
          <div className="value">{data?.total_customers ?? '—'}</div>
        </div>
        <div className="stat emerald">
          <div className="label">TOTAL LINKED CUSTOMERS</div>
          <div className="value">{data?.total_linked ?? '—'}</div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 6 }}><FiUsers size={15} /> Customers List</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="search"
              placeholder="Search by name, mobile, or code..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') load(); }}
              style={{ minWidth: 240 }}
            />
            <button className="btn sm" onClick={load}><FiSearch size={13} /></button>
          </div>
        </div>

        {loading && <Spinner />}
        {error && <ErrorState error={error} onRetry={load} />}
        {!loading && !error && customers.length === 0 && (
          <EmptyState title="No customers found" hint="Create customers in the Customers page first." />
        )}

        {!loading && !error && customers.length > 0 && (
          <div className="table-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th>S.NO</th>
                  <th>CUSTOMER NAME</th>
                  <th>MOBILE NUMBER</th>
                  <th>LINKED CUSTOMERS COUNT</th>
                  <th className="right">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c, idx) => {
                  const isOpen = !!expanded[c.id];
                  const linked = linkedMap[c.id] || [];
                  return (
                    <>
                      <tr key={c.id}>
                        <td>{idx + 1}</td>
                        <td>
                          <Link to={`/customers/${c.id}`} style={{ fontWeight: 700 }}>{c.name}</Link>{' '}
                          <span className="badge PENDING">{c.customer_code}</span>
                        </td>
                        <td>{c.mobile || '—'}</td>
                        <td><b>{c.linked_count} CUSTOMERS</b></td>
                        <td className="right">
                          <button className="btn sm secondary" onClick={() => toggleExpand(c.id)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            {isOpen ? <><FiChevronDown size={13} /> Hide Customers</> : <><FiChevronRight size={13} /> View Customers</>}
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr key={`${c.id}-sub`}>
                          <td colSpan={5} style={{ background: '#f8fafc', padding: 14 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                              <div>
                                <b style={{ fontSize: 14 }}>{c.name}</b> <span className="badge PENDING">{c.customer_code}</span>
                                <div className="muted" style={{ fontSize: 12 }}>
                                  Linked customers under this person | Mobile: {c.mobile || '—'}
                                </div>
                              </div>
                              {can('customers.edit') && (
                                <button className="btn sm" onClick={() => openLinkModal(c)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                  <FiUserPlus size={13} /> Add Customer Under This Person
                                </button>
                              )}
                            </div>

                            {linked.length === 0 ? (
                              <div className="muted" style={{ fontSize: 12, padding: 8 }}>No linked customers under this person yet.</div>
                            ) : (
                              <table className="grid" style={{ background: '#ffffff' }}>
                                <thead>
                                  <tr>
                                    <th>S.NO</th>
                                    <th>CUSTOMER CODE</th>
                                    <th>FULL NAME</th>
                                    <th>MOBILE NUMBER</th>
                                    <th>AADHAAR</th>
                                    <th>CHITS</th>
                                    <th className="right">ACTIONS</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {linked.map((ch, i2) => (
                                    <tr key={ch.id}>
                                      <td>{i2 + 1}</td>
                                      <td><span className="badge PENDING">{ch.customer_code}</span></td>
                                      <td><Link to={`/customers/${ch.id}`} style={{ fontWeight: 700 }}>{ch.name}</Link></td>
                                      <td>{ch.mobile || '—'}</td>
                                      <td>{ch.aadhar_number || '—'}</td>
                                      <td>
                                        <span style={{ fontWeight: 700 }}>{ch.active_loans} CHIT</span>
                                        <div style={{ color: '#10b981', fontSize: 11, fontWeight: 700 }}>{money(ch.loans_amount)}</div>
                                      </td>
                                      <td className="right">
                                        {can('customers.edit') && (
                                          <button className="btn sm danger" onClick={() => unlinkChild(c.id, ch)} title="Unlink">
                                            <FiTrash2 size={12} />
                                          </button>
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {addModal && (
        <Modal
          title={`Link Customer Under ${addModal.name}`}
          onClose={() => setAddModal(null)}
          footer={
            <>
              <button className="btn secondary" onClick={() => setAddModal(null)} disabled={busy}>Cancel</button>
              <button className="btn" onClick={submitLink} disabled={busy}>{busy ? 'Linking…' : 'Link Customer'}</button>
            </>
          }
        >
          <Field label="Select Existing Customer">
            <select value={selectedChildId} onChange={(e) => setSelectedChildId(e.target.value)}>
              <option value="">-- Choose Customer --</option>
              {allCustomers.map((cust) => (
                <option key={cust.id} value={cust.id}>
                  {cust.name} ({cust.customer_code}) {cust.mobile ? `· ${cust.mobile}` : ''}
                </option>
              ))}
            </select>
          </Field>
        </Modal>
      )}
      {createOpen && (
        <Modal
          title="Create Special Customer / Group Head"
          onClose={() => setCreateOpen(false)}
          footer={
            <>
              <button className="btn secondary" onClick={() => setCreateOpen(false)} disabled={busy}>Cancel</button>
              <button className="btn" onClick={submitCreate} disabled={busy}>{busy ? 'Creating…' : 'Create'}</button>
            </>
          }
        >
          <Field label="Full Name *">
            <input value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} placeholder="Customer / Group Head Name" />
          </Field>
          <Field label="Mobile Number">
            <input value={newCust.mobile} onChange={(e) => setNewCust({ ...newCust, mobile: e.target.value })} placeholder="10-digit mobile" />
          </Field>
          <Field label="Location">
            <input value={newCust.location} onChange={(e) => setNewCust({ ...newCust, location: e.target.value })} placeholder="Area / City" />
          </Field>
          <Field label="Address">
            <input value={newCust.address_line1} onChange={(e) => setNewCust({ ...newCust, address_line1: e.target.value })} placeholder="Street / Door no" />
          </Field>
        </Modal>
      )}
    </>
  );
}
