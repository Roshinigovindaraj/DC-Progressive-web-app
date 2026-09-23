import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useParams, Navigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Icon } from './Icons.jsx';
import { getAdminToken, getAdminSession, clearAdminToken } from '../utils/adminAuth.js';
import { CONTACT } from '../data.js';

const RANGES = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'year', label: 'This Year' },
  { key: 'custom', label: 'Custom' },
];

const CATEGORY_BADGE_CLASS = {
  Citizenship: 'cat-citizenship',
  Residency: 'cat-residency',
  'Real Estate': 'cat-realestate',
  'Permanent Residency (PR)': 'cat-pr',
  'Other Service': 'cat-other',
};

// Mirrors src/components/AdminPanel.jsx's deriveCategory.
function deriveCategory(program) {
  if (!program) return 'Other Service';
  if (program.startsWith('Citizenship of ')) return 'Citizenship';
  if (program.startsWith('Residence in ')) return 'Residency';
  if (program.startsWith('Real Estate Investment')) return 'Real Estate';
  if (program.endsWith(' PR')) return 'Permanent Residency (PR)';
  return 'Other Service';
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

// /admin/leads/:staffCode — a dedicated page (not the main dashboard) showing
// one lead manager's own info plus only the clients/submissions that match
// their assigned category. Admin-only.
export default function AdminLeadDetailPage() {
  const token = getAdminToken();
  if (!token) return <Navigate to="/login" replace />;
  const session = getAdminSession();
  if (session?.role === 'staff') return <Navigate to="/leads" replace />;
  return <LeadDetailDashboard />;
}

function LeadDetailDashboard() {
  const navigate = useNavigate();
  const { staffCode } = useParams();

  const [staff, setStaff] = useState(null);
  const [staffNotFound, setStaffNotFound] = useState(false);
  const [range, setRange] = useState('year');
  const [customFrom, setCustomFrom] = useState(todayISO());
  const [customTo, setCustomTo] = useState(todayISO());
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const logout = useCallback(() => {
    clearAdminToken();
    navigate('/login', { replace: true });
  }, [navigate]);

  const loadStaff = useCallback(async () => {
    const token = getAdminToken();
    const res = await fetch('/api/admin/staff', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      logout();
      return;
    }
    const json = await res.json();
    if (json.ok) {
      const match = json.staff.find((s) => s.staff_code === staffCode);
      if (match) setStaff(match);
      else setStaffNotFound(true);
    }
  }, [staffCode, logout]);

  const load = useCallback(async () => {
    const token = getAdminToken();
    if (!token) {
      navigate('/login', { replace: true });
      return;
    }

    setLoading(true);
    setError('');

    const params = new URLSearchParams({ range });
    if (range === 'custom') {
      params.set('from', customFrom);
      params.set('to', customTo);
    }

    try {
      const res = await fetch(`/api/admin/submissions?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        logout();
        return;
      }
      const json = await res.json();
      if (json.ok) {
        setRows(json.submissions);
      } else {
        setError(json.error || 'Failed to load submissions.');
      }
    } catch {
      setError('Network error — please try again.');
    } finally {
      setLoading(false);
    }
  }, [range, customFrom, customTo, navigate, logout]);

  useEffect(() => {
    window.scrollTo(0, 0);
    loadStaff();
    load();
  }, [loadStaff, load]);

  // Only this lead manager's category, further narrowed by search.
  const visibleRows = useMemo(() => {
    if (!staff) return [];
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (deriveCategory(r.program) !== staff.category) return false;
      if (!q) return true;
      const haystack = [
        r.salutation, r.first_name, r.last_name, r.email, r.phone, r.phone_code,
        r.program, r.english_level, r.nationality, r.residence,
        r.source === 'chatbot' ? 'chatbot' : 'website',
      ].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [rows, search, staff]);

  const exportRows = () => visibleRows.map((r) => {
    const created = new Date(r.created_at);
    return {
      Date: created.toLocaleDateString(),
      Time: created.toLocaleTimeString(),
      Name: [r.salutation, r.first_name, r.last_name].filter(Boolean).join(' '),
      Phone: [r.phone_code, r.phone].filter(Boolean).join(' '),
      Email: r.email || '',
      Source: r.source === 'chatbot' ? 'Chatbot' : 'Website',
      Program: r.program || '',
      'English Level': r.english_level || '',
      Nationality: r.nationality || '',
      Residence: r.residence || '',
    };
  });

  const exportFileName = (ext) => {
    const stamp = todayISO();
    const scope = range === 'custom' ? `${customFrom}_to_${customTo}` : range;
    return `dc-visas-${staffCode}-${scope}-${stamp}.${ext}`;
  };

  const downloadExcel = () => {
    const data = exportRows();
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = Object.keys(data[0] || {}).map(() => ({ wch: 18 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Submissions');
    XLSX.writeFile(wb, exportFileName('xlsx'));
  };

  const loadImageAsPngDataUrl = (src, maxDim = 300) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.round(img.naturalWidth * scale);
        const h = Math.round(img.naturalHeight * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve({ dataUrl: canvas.toDataURL('image/png'), w, h });
      };
      img.onerror = reject;
      img.src = src;
    });

  const downloadPDF = async () => {
    const data = exportRows();
    const rangeLabel = RANGES.find((r) => r.key === range)?.label || range;
    const scopeLabel = range === 'custom' ? `${customFrom} to ${customTo}` : rangeLabel;
    const generatedAt = new Date().toLocaleString();

    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const NAVY = [27, 42, 107];
    const NAVY_DARK = [20, 32, 90];
    const GOLD = [245, 179, 1];
    const MUTED = [107, 112, 128];
    const HEADER_H = 96;

    doc.setFillColor(245, 247, 252);
    doc.rect(0, 0, pageWidth, HEADER_H, 'F');

    try {
      const logo = await loadImageAsPngDataUrl('/landing-img/DC-log.webp');
      const logoH = 42;
      const logoW = (logo.w / logo.h) * logoH;
      doc.addImage(logo.dataUrl, 'PNG', 28, (HEADER_H - logoH) / 2 - 6, logoW, logoH);
    } catch {
      // Logo failed to load — header still prints fine without it.
    }

    doc.setFont('times', 'bold');
    doc.setTextColor(...NAVY);
    doc.setFontSize(20);
    doc.text(`${staff?.category || 'Lead'} Submissions`, pageWidth - 28, 40, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...MUTED);
    doc.text(
      `${staff ? `${staff.first_name} ${staff.last_name} (${staff.staff_code})` : ''}  ·  ${scopeLabel}  ·  ${data.length} submission${data.length === 1 ? '' : 's'}  ·  Generated ${generatedAt}`,
      pageWidth - 28, 58, { align: 'right' }
    );

    doc.setDrawColor(...GOLD);
    doc.setLineWidth(1.6);
    doc.line(28, HEADER_H - 14, pageWidth - 28, HEADER_H - 14);

    autoTable(doc, {
      startY: HEADER_H + 16,
      margin: { left: 28, right: 28 },
      head: [Object.keys(data[0] || { Date: '', Time: '', Name: '', Phone: '', Email: '', Source: '', Program: '', 'English Level': '', Nationality: '', Residence: '' })],
      body: data.map((row) => Object.values(row)),
      styles: { fontSize: 8.5, cellPadding: 6, textColor: [35, 38, 47], lineColor: [228, 231, 240], lineWidth: 0.5 },
      headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
      alternateRowStyles: { fillColor: [248, 249, 253] },
      didDrawPage: () => {
        const h = doc.internal.pageSize.getHeight();
        doc.setDrawColor(...NAVY_DARK);
        doc.setLineWidth(0.75);
        doc.line(28, h - 46, pageWidth - 28, h - 46);

        doc.setFont('times', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...NAVY);
        doc.text('Dream Country Visas', 28, h - 30);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...MUTED);
        doc.text(
          `Contact: ${CONTACT.phone}   ·   Email: ${CONTACT.email}   ·   dreamcountryvisas.com`,
          28, h - 17
        );
        doc.setFontSize(8);
        doc.setTextColor(...MUTED);
        doc.text(`Page ${doc.internal.getCurrentPageInfo().pageNumber} of ${doc.internal.getNumberOfPages()}`, pageWidth - 28, h - 30, { align: 'right' });
      },
    });

    doc.save(exportFileName('pdf'));
  };

  if (staffNotFound) {
    return (
      <div className="admin-page">
        <div className="container">
          <p className="admin-empty" style={{ padding: '40px 4px' }}>Lead manager not found.</p>
          <button className="admin-logout-btn" onClick={() => navigate('/admin/leads')}>
            <Icon name="chevron-left" size={14} /> Back to Lead Managers
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <div className="container">
        <div className="admin-header">
          <div className="admin-header-title">
            <div className="admin-header-icon">
              <Icon name="people" size={22} />
            </div>
            <div>
              <p className="admin-eyebrow">LEAD MANAGER PROFILE</p>
              <h1>{staff ? `${staff.first_name} ${staff.last_name}` : 'Loading…'}</h1>
              <p className="admin-header-sub">
                {staff ? `${staff.staff_code} · ${staff.email} · ${staff.phone}` : ''}
              </p>
            </div>
          </div>
          <div className="admin-header-actions">
            <button className="admin-logout-btn" onClick={() => navigate('/admin/leads')}>
              <Icon name="chevron-left" size={14} /> Back to Lead Managers
            </button>
            <button className="admin-logout-btn" onClick={logout}>
              <Icon name="lock" size={14} /> Log Out
            </button>
          </div>
        </div>

        {staff && (
          <div className="admin-stats-row">
            <div className="admin-stat-card admin-stat-total">
              <span className="admin-stat-value">{visibleRows.length}</span>
              <span className="admin-stat-label">{staff.category} clients in range</span>
            </div>
            <div className={`admin-stat-card ${CATEGORY_BADGE_CLASS[staff.category]}`}>
              <span className="admin-stat-value" style={{ fontSize: '1.05rem' }}>{staff.category}</span>
              <span className="admin-stat-label">Assigned category</span>
            </div>
          </div>
        )}

        <div className="admin-card">
          <div className="admin-filters">
            {RANGES.map((r) => (
              <button
                key={r.key}
                className={`admin-filter-btn ${range === r.key ? 'active' : ''}`}
                onClick={() => setRange(r.key)}
              >
                {r.label}
              </button>
            ))}

            {range === 'custom' && (
              <div className="admin-custom-range">
                <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
                <span>to</span>
                <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
                <button className="btn btn-primary admin-apply-btn" onClick={load}>Apply</button>
              </div>
            )}
          </div>

          <div className="admin-toolbar">
            <div className="admin-search-wrap">
              <Icon name="search" size={14} />
              <input
                type="text"
                placeholder="Search by name, email, phone, program…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="admin-search-input"
              />
            </div>

            <button
              type="button"
              className="admin-export-btn"
              onClick={downloadExcel}
              disabled={visibleRows.length === 0}
            >
              <Icon name="download" size={14} /> Download Excel
            </button>
            <button
              type="button"
              className="admin-export-btn"
              onClick={downloadPDF}
              disabled={visibleRows.length === 0}
            >
              <Icon name="download" size={14} /> Download PDF
            </button>
          </div>

          <p className="admin-count">
            {loading ? 'Loading…' : `${visibleRows.length} submission${visibleRows.length === 1 ? '' : 's'}`}
          </p>

          {error && <p className="login-error">{error}</p>}

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>S.No</th>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Email</th>
                  <th>Source</th>
                  <th>Program</th>
                  <th>English Level</th>
                  <th>Nationality</th>
                  <th>Residence</th>
                </tr>
              </thead>
              <tbody>
                {!loading && visibleRows.length === 0 && (
                  <tr>
                    <td colSpan={11} className="admin-empty">No submissions match.</td>
                  </tr>
                )}
                {visibleRows.map((r, i) => {
                  const created = new Date(r.created_at);
                  const isChatbot = r.source === 'chatbot';
                  return (
                    <tr key={r.id}>
                      <td>{i + 1}</td>
                      <td>{created.toLocaleDateString()}</td>
                      <td>{created.toLocaleTimeString()}</td>
                      <td>{[r.salutation, r.first_name, r.last_name].filter(Boolean).join(' ')}</td>
                      <td>{[r.phone_code, r.phone].filter(Boolean).join(' ')}</td>
                      <td>{r.email}</td>
                      <td>
                        <span className={`admin-source-badge ${isChatbot ? 'src-chatbot' : 'src-website'}`}>
                          {isChatbot ? '🤖 Chatbot' : '🌐 Website'}
                        </span>
                      </td>
                      <td>{r.program || <span className="admin-na">N/A</span>}</td>
                      <td>{r.english_level || <span className="admin-na">N/A</span>}</td>
                      <td>{r.nationality || <span className="admin-na">N/A</span>}</td>
                      <td>{r.residence || <span className="admin-na">N/A</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
