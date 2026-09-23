import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db.js';
import { requireAdmin, requireAdminRole } from '../middleware/auth.js';

const router = Router();

const CATEGORIES = ['Citizenship', 'Residency', 'Real Estate', 'Permanent Residency (PR)', 'Other Service'];

// Mirrors src/components/AdminPanel.jsx's deriveCategory — must stay in sync
// so a lead manager's category filter matches what the admin dashboard shows.
function deriveCategory(program) {
  if (!program) return 'Other Service';
  if (program.startsWith('Citizenship of ')) return 'Citizenship';
  if (program.startsWith('Residence in ')) return 'Residency';
  if (program.startsWith('Real Estate Investment')) return 'Real Estate';
  if (program.endsWith(' PR')) return 'Permanent Residency (PR)';
  return 'Other Service';
}

// Zero-padded, ever-increasing lead-manager code, e.g. DCVLDS0001.
async function nextStaffCode() {
  const [rows] = await pool.query(
    "SELECT staff_code FROM staff ORDER BY id DESC LIMIT 1"
  );
  const last = rows[0]?.staff_code;
  const lastNum = last ? parseInt(last.replace(/^DCVLDS/, ''), 10) || 0 : 0;
  return `DCVLDS${String(lastNum + 1).padStart(4, '0')}`;
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

// Resolves a { from, to } Date range for the requested filter.
function resolveRange(range, fromParam, toParam) {
  const now = new Date();

  if (range === 'today') {
    return { from: startOfDay(now), to: endOfDay(now) };
  }
  if (range === 'week') {
    // Current calendar week, Monday -> Sunday
    const day = now.getDay(); // 0 = Sunday
    const diffToMonday = (day === 0 ? 6 : day - 1);
    const monday = startOfDay(now);
    monday.setDate(monday.getDate() - diffToMonday);
    return { from: monday, to: endOfDay(now) };
  }
  if (range === 'month') {
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: startOfDay(first), to: endOfDay(now) };
  }
  if (range === 'year') {
    const first = new Date(now.getFullYear(), 0, 1);
    return { from: startOfDay(first), to: endOfDay(now) };
  }
  if (range === 'custom' && fromParam && toParam) {
    return { from: startOfDay(new Date(fromParam)), to: endOfDay(new Date(toParam)) };
  }
  // Fallback: all time
  return { from: new Date('2000-01-01'), to: endOfDay(now) };
}

// GET /api/admin/submissions?range=today|week|month|year|custom&from=YYYY-MM-DD&to=YYYY-MM-DD
router.get('/submissions', requireAdmin, async (req, res) => {
  try {
    const { range = 'today', from, to } = req.query;
    const { from: fromDate, to: toDate } = resolveRange(range, from, to);

    // Order by id as a tie-breaker — two submissions in the same second would
    // otherwise have no guaranteed order, and the newest could show up below
    // an older one.
    const [allRows] = await pool.query(
      `SELECT * FROM submissions WHERE created_at BETWEEN ? AND ? ORDER BY created_at DESC, id DESC`,
      [fromDate, toDate]
    );

    // A lead manager only ever sees submissions in their own category —
    // the admin (no category on their token) sees everything.
    const rows = req.admin.role === 'staff'
      ? allRows.filter((r) => deriveCategory(r.program) === req.admin.category)
      : allRows;

    res.json({ ok: true, count: rows.length, range, from: fromDate, to: toDate, submissions: rows });
  } catch (err) {
    console.error('Failed to fetch submissions:', err.message);
    res.status(500).json({ ok: false, error: 'Failed to fetch submissions.' });
  }
});

// POST /api/admin/staff — admin-only: create a lead-manager account scoped
// to one service category.
router.post('/staff', requireAdmin, requireAdminRole, async (req, res) => {
  try {
    const d = req.body || {};
    const firstName = (d.firstName || '').trim();
    const lastName = (d.lastName || '').trim();
    const email = (d.email || '').trim().toLowerCase();
    const password = d.password || '';
    const confirmPassword = d.confirmPassword || '';
    const phone = (d.phone || '').trim();
    const gender = (d.gender || '').trim();
    const category = (d.category || '').trim();

    if (!firstName || !lastName || !email || !password || !phone || !gender || !category) {
      return res.status(400).json({ ok: false, error: 'All fields are required.' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ ok: false, error: 'Passwords do not match.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ ok: false, error: 'Password must be at least 8 characters.' });
    }
    if (!CATEGORIES.includes(category)) {
      return res.status(400).json({ ok: false, error: 'Invalid service category.' });
    }

    const [existing] = await pool.query('SELECT id FROM staff WHERE email = ? LIMIT 1', [email]);
    if (existing.length > 0) {
      return res.status(409).json({ ok: false, error: 'An account with this email already exists.' });
    }

    const staffCode = await nextStaffCode();
    const passwordHash = await bcrypt.hash(password, 10);

    await pool.query(
      `INSERT INTO staff (staff_code, first_name, last_name, email, password_hash, phone, gender, category)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [staffCode, firstName, lastName, email, passwordHash, phone, gender, category]
    );

    res.json({
      ok: true,
      staff: { staffCode, firstName, lastName, email, phone, gender, category },
    });
  } catch (err) {
    console.error('Failed to create staff:', err.message);
    res.status(500).json({ ok: false, error: 'Failed to create lead manager.' });
  }
});

// GET /api/admin/staff — admin-only: list lead-manager accounts.
router.get('/staff', requireAdmin, requireAdminRole, async (_req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT staff_code, first_name, last_name, email, phone, gender, category, created_at
       FROM staff ORDER BY id DESC`
    );
    res.json({ ok: true, staff: rows });
  } catch (err) {
    console.error('Failed to fetch staff:', err.message);
    res.status(500).json({ ok: false, error: 'Failed to fetch lead managers.' });
  }
});

// PUT /api/admin/staff/:staffCode — admin-only: edit a lead manager.
// Password is optional here — omit it to leave the existing one unchanged.
router.put('/staff/:staffCode', requireAdmin, requireAdminRole, async (req, res) => {
  try {
    const { staffCode } = req.params;
    const d = req.body || {};
    const firstName = (d.firstName || '').trim();
    const lastName = (d.lastName || '').trim();
    const email = (d.email || '').trim().toLowerCase();
    const phone = (d.phone || '').trim();
    const gender = (d.gender || '').trim();
    const category = (d.category || '').trim();
    const password = d.password || '';

    if (!firstName || !lastName || !email || !phone || !gender || !category) {
      return res.status(400).json({ ok: false, error: 'All fields are required.' });
    }
    if (!CATEGORIES.includes(category)) {
      return res.status(400).json({ ok: false, error: 'Invalid service category.' });
    }
    if (password && password.length < 8) {
      return res.status(400).json({ ok: false, error: 'Password must be at least 8 characters.' });
    }

    const [existing] = await pool.query(
      'SELECT id FROM staff WHERE email = ? AND staff_code != ? LIMIT 1',
      [email, staffCode]
    );
    if (existing.length > 0) {
      return res.status(409).json({ ok: false, error: 'Another account already uses this email.' });
    }

    if (password) {
      const passwordHash = await bcrypt.hash(password, 10);
      await pool.query(
        `UPDATE staff SET first_name=?, last_name=?, email=?, phone=?, gender=?, category=?, password_hash=?
         WHERE staff_code=?`,
        [firstName, lastName, email, phone, gender, category, passwordHash, staffCode]
      );
    } else {
      await pool.query(
        `UPDATE staff SET first_name=?, last_name=?, email=?, phone=?, gender=?, category=?
         WHERE staff_code=?`,
        [firstName, lastName, email, phone, gender, category, staffCode]
      );
    }

    res.json({ ok: true, staff: { staffCode, firstName, lastName, email, phone, gender, category } });
  } catch (err) {
    console.error('Failed to update staff:', err.message);
    res.status(500).json({ ok: false, error: 'Failed to update lead manager.' });
  }
});

// DELETE /api/admin/staff/:staffCode — admin-only.
router.delete('/staff/:staffCode', requireAdmin, requireAdminRole, async (req, res) => {
  try {
    const [result] = await pool.query('DELETE FROM staff WHERE staff_code = ?', [req.params.staffCode]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ ok: false, error: 'Lead manager not found.' });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Failed to delete staff:', err.message);
    res.status(500).json({ ok: false, error: 'Failed to delete lead manager.' });
  }
});

export default router;
