import { useState, useEffect, useCallback } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { Icon } from './Icons.jsx';
import { getAdminToken, getAdminSession, clearAdminToken } from '../utils/adminAuth.js';

const LEAD_CATEGORIES = ['Citizenship', 'Residency', 'Real Estate', 'Permanent Residency (PR)', 'Other Service'];

const CATEGORY_BADGE_CLASS = {
  Citizenship: 'cat-citizenship',
  Residency: 'cat-residency',
  'Real Estate': 'cat-realestate',
  'Permanent Residency (PR)': 'cat-pr',
  'Other Service': 'cat-other',
};

// /admin/leads — admin-only. A lead manager landing here (e.g. an old
// bookmark) is bounced to their own /leads dashboard instead.
export default function AdminLeadsPage() {
  const token = getAdminToken();
  if (!token) return <Navigate to="/login" replace />;
  const session = getAdminSession();
  if (session?.role === 'staff') return <Navigate to="/leads" replace />;
  return <LeadManagersDashboard />;
}

function LeadManagersDashboard() {
  const navigate = useNavigate();
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateLead, setShowCreateLead] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);
  const [deletingStaff, setDeletingStaff] = useState(null);

  const logout = useCallback(() => {
    clearAdminToken();
    navigate('/login', { replace: true });
  }, [navigate]);

  const loadStaff = useCallback(async () => {
    const token = getAdminToken();
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/staff', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        logout();
        return;
      }
      const json = await res.json();
      if (json.ok) setStaffList(json.staff);
    } finally {
      setLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    window.scrollTo(0, 0);
    loadStaff();
  }, [loadStaff]);

  return (
    <div className="admin-page">
      <div className="container">
        <div className="admin-header">
          <div className="admin-header-title">
            <div className="admin-header-icon">
              <Icon name="people" size={22} />
            </div>
            <div>
              <p className="admin-eyebrow">ADMIN DASHBOARD</p>
              <h1>Lead Managers</h1>
              <p className="admin-header-sub">Create and review staff accounts scoped to one service category each.</p>
            </div>
          </div>
          <div className="admin-header-actions">
            <button className="admin-logout-btn" onClick={() => navigate('/admin')}>
              <Icon name="chevron-left" size={14} /> Back to Dashboard
            </button>
            <button className="admin-create-lead-btn" onClick={() => setShowCreateLead(true)}>
              <Icon name="plus" size={14} /> Create Lead
            </button>
            <button className="admin-logout-btn" onClick={logout}>
              <Icon name="lock" size={14} /> Log Out
            </button>
          </div>
        </div>

        <div className="admin-card admin-leads-card">
          <div className="admin-leads-head">
            <h3>All Lead Managers</h3>
            <span className="admin-leads-count">{staffList.length} account{staffList.length === 1 ? '' : 's'}</span>
          </div>
          {loading ? (
            <p className="admin-empty" style={{ padding: '18px 4px' }}>Loading…</p>
          ) : staffList.length === 0 ? (
            <p className="admin-empty" style={{ padding: '18px 4px' }}>No lead managers created yet.</p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table admin-leads-table">
                <thead>
                  <tr>
                    <th>S.No</th>
                    <th>ID</th>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Phone</th>
                    <th>Category</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {staffList.map((s, i) => (
                    <tr
                      key={s.staff_code}
                      className="admin-leads-row"
                      onClick={() => navigate(`/admin/leads/${s.staff_code}`)}
                    >
                      <td>{i + 1}</td>
                      <td>{s.staff_code}</td>
                      <td>{s.first_name} {s.last_name}</td>
                      <td>{s.email}</td>
                      <td>{s.phone}</td>
                      <td><span className={`admin-cat-badge ${CATEGORY_BADGE_CLASS[s.category]}`}>{s.category}</span></td>
                      <td>
                        <div className="admin-leads-actions">
                          <button
                            type="button"
                            className="admin-action-btn"
                            aria-label="Edit"
                            onClick={(e) => { e.stopPropagation(); setEditingStaff(s); }}
                          >
                            <Icon name="edit" size={14} />
                          </button>
                          <button
                            type="button"
                            className="admin-action-btn admin-action-danger"
                            aria-label="Delete"
                            onClick={(e) => { e.stopPropagation(); setDeletingStaff(s); }}
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {showCreateLead && (
        <CreateLeadModal
          onClose={() => setShowCreateLead(false)}
          onCreated={() => {
            setShowCreateLead(false);
            loadStaff();
          }}
        />
      )}

      {editingStaff && (
        <EditLeadModal
          staff={editingStaff}
          onClose={() => setEditingStaff(null)}
          onSaved={() => {
            setEditingStaff(null);
            loadStaff();
          }}
        />
      )}

      {deletingStaff && (
        <DeleteLeadModal
          staff={deletingStaff}
          onClose={() => setDeletingStaff(null)}
          onDeleted={() => {
            setDeletingStaff(null);
            loadStaff();
          }}
        />
      )}
    </div>
  );
}

function CreateLeadModal({ onClose, onCreated }) {
  const [form, setForm] = useState({
    firstName: '', lastName: '', email: '', password: '', confirmPassword: '',
    phone: '', gender: '', category: '',
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState(null);

  const update = (e) => {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (form.password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const token = getAdminToken();
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (json.ok) {
        setCreated(json.staff);
      } else {
        setError(json.error || 'Failed to create lead manager.');
      }
    } catch {
      setError('Network error — please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">×</button>

        {created ? (
          <div className="admin-success-view">
            <div className="admin-success-icon">
              <Icon name="check" size={28} />
            </div>
            <p className="admin-success-tag">SUCCESS</p>
            <div className="modal-title-row"><h3>Lead Manager Created</h3></div>
            <p className="modal-sub">
              Share these details with {created.firstName} — they can sign in from the same login page.
            </p>
            <div className="admin-created-summary">
              <div><span>Login ID</span><strong>{created.staffCode}</strong></div>
              <div><span>Email</span><strong>{created.email}</strong></div>
              <div><span>Category</span><strong>{created.category}</strong></div>
            </div>
            <button type="button" className="btn btn-primary" style={{ width: '100%', marginTop: 18 }} onClick={onCreated}>
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="modal-title-row"><h3>Create Lead Manager</h3></div>
            <p className="modal-sub">
              They'll be able to log in and see only enquiries for their assigned category.
            </p>
            <form className="contact-form modal-form admin-lead-form" onSubmit={handleSubmit} noValidate>
              <div className="form-row-2">
                <div className="form-group">
                  <label className="field-label">First name*</label>
                  <input type="text" name="firstName" placeholder="e.g. Rajesh" value={form.firstName} onChange={update} required />
                </div>
                <div className="form-group">
                  <label className="field-label">Last name*</label>
                  <input type="text" name="lastName" placeholder="e.g. Kumar" value={form.lastName} onChange={update} required />
                </div>
              </div>

              <div className="form-group">
                <label className="field-label">Email*</label>
                <input type="email" name="email" placeholder="name@dreamcountryvisas.com" value={form.email} onChange={update} required />
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label className="field-label">Password*</label>
                  <input type="password" name="password" placeholder="Minimum 8 characters" value={form.password} onChange={update} required minLength={8} />
                </div>
                <div className="form-group">
                  <label className="field-label">Confirm password*</label>
                  <input type="password" name="confirmPassword" placeholder="Re-enter password" value={form.confirmPassword} onChange={update} required minLength={8} />
                </div>
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label className="field-label">Phone number*</label>
                  <input type="tel" name="phone" placeholder="e.g. 9876543210" value={form.phone} onChange={update} required />
                </div>
                <div className="form-group">
                  <label className="field-label">Gender*</label>
                  <select name="gender" value={form.gender} onChange={update} required>
                    <option value="" disabled>Select</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label className="field-label">Select Leads*</label>
                <select name="category" value={form.category} onChange={update} required>
                  <option value="" disabled>Select service category</option>
                  {LEAD_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              {error && <p className="login-error">{error}</p>}

              <button type="submit" className="btn btn-primary login-submit" disabled={submitting}>
                {submitting ? 'Creating…' : 'Create Lead Manager'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

function EditLeadModal({ staff, onClose, onSaved }) {
  const [form, setForm] = useState({
    firstName: staff.first_name,
    lastName: staff.last_name,
    email: staff.email,
    password: '',
    phone: staff.phone,
    gender: staff.gender,
    category: staff.category,
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);

  const update = (e) => {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (form.password && form.password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/admin/staff/${staff.staff_code}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (json.ok) {
        setSaved(true);
      } else {
        setError(json.error || 'Failed to update lead manager.');
      }
    } catch {
      setError('Network error — please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">×</button>

        {saved ? (
          <div className="admin-success-view">
            <div className="admin-success-icon">
              <Icon name="check" size={28} />
            </div>
            <p className="admin-success-tag">SUCCESS</p>
            <div className="modal-title-row"><h3>Lead Manager Updated</h3></div>
            <p className="modal-sub">{staff.staff_code} has been updated.</p>
            <button type="button" className="btn btn-primary" style={{ width: '100%', marginTop: 18 }} onClick={onSaved}>
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="modal-title-row"><h3>Edit Lead Manager</h3></div>
            <p className="modal-sub">{staff.staff_code} — leave password blank to keep it unchanged.</p>
            <form className="contact-form modal-form admin-lead-form" onSubmit={handleSubmit} noValidate>
              <div className="form-row-2">
                <div className="form-group">
                  <label className="field-label">First name*</label>
                  <input type="text" name="firstName" value={form.firstName} onChange={update} required />
                </div>
                <div className="form-group">
                  <label className="field-label">Last name*</label>
                  <input type="text" name="lastName" value={form.lastName} onChange={update} required />
                </div>
              </div>

              <div className="form-group">
                <label className="field-label">Email*</label>
                <input type="email" name="email" value={form.email} onChange={update} required />
              </div>

              <div className="form-group">
                <label className="field-label">New password (optional)</label>
                <input type="password" name="password" placeholder="Leave blank to keep current password" value={form.password} onChange={update} minLength={8} />
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label className="field-label">Phone number*</label>
                  <input type="tel" name="phone" value={form.phone} onChange={update} required />
                </div>
                <div className="form-group">
                  <label className="field-label">Gender*</label>
                  <select name="gender" value={form.gender} onChange={update} required>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label className="field-label">Select Leads*</label>
                <select name="category" value={form.category} onChange={update} required>
                  {LEAD_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              {error && <p className="login-error">{error}</p>}

              <button type="submit" className="btn btn-primary login-submit" disabled={submitting}>
                {submitting ? 'Saving…' : 'Save Changes'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

function DeleteLeadModal({ staff, onClose, onDeleted }) {
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleDelete = async () => {
    setSubmitting(true);
    setError('');
    try {
      const token = getAdminToken();
      const res = await fetch(`/api/admin/staff/${staff.staff_code}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (json.ok) {
        onDeleted();
      } else {
        setError(json.error || 'Failed to delete lead manager.');
        setSubmitting(false);
      }
    } catch {
      setError('Network error — please try again.');
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box admin-delete-modal" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
        <div className="admin-danger-icon">
          <Icon name="trash" size={26} />
        </div>
        <div className="modal-title-row" style={{ textAlign: 'center' }}>
          <h3>Delete Lead Manager?</h3>
        </div>
        <p className="modal-sub" style={{ textAlign: 'center' }}>
          <strong>{staff.first_name} {staff.last_name}</strong> ({staff.staff_code}) will lose access immediately.
          This cannot be undone.
        </p>

        {error && <p className="login-error">{error}</p>}

        <div className="admin-delete-actions">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="button" className="admin-delete-confirm-btn" onClick={handleDelete} disabled={submitting}>
            {submitting ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}
