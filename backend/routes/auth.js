import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db.js';
import { signAdminToken, signStaffToken } from '../middleware/auth.js';
import { loginLimiter } from '../middleware/rateLimit.js';

const router = Router();

// POST /api/auth/login — the single hardcoded admin (credentials in .env)
// takes priority; anything else is checked against the staff table (lead
// managers created from the admin dashboard).
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
    }

    const adminEmail = process.env.ADMIN_EMAIL || '';
    const adminPassword = process.env.ADMIN_PASSWORD || '';

    if (
      email.trim().toLowerCase() === adminEmail.trim().toLowerCase() &&
      password === adminPassword
    ) {
      const token = signAdminToken(adminEmail);
      return res.json({ ok: true, token, role: 'admin', name: 'Admin' });
    }

    const [rows] = await pool.query('SELECT * FROM staff WHERE email = ? LIMIT 1', [
      email.trim().toLowerCase(),
    ]);
    const staff = rows[0];

    if (!staff || !(await bcrypt.compare(password, staff.password_hash))) {
      return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
    }

    const token = signStaffToken(staff);
    res.json({
      ok: true,
      token,
      role: 'staff',
      name: `${staff.first_name} ${staff.last_name}`,
      category: staff.category,
      staffCode: staff.staff_code,
    });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ ok: false, error: 'Login failed. Please try again.' });
  }
});

export default router;
