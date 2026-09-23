import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  throw new Error(
    'JWT_SECRET is not set in .env — refusing to start with an insecure default secret.'
  );
}

export function signAdminToken(email) {
  return jwt.sign({ email, role: 'admin' }, JWT_SECRET, { expiresIn: '12h' });
}

// Lead-manager token — scoped to a single service category, so
// requireAdmin's category filtering (in routes/admin.js) can trust it.
export function signStaffToken(staff) {
  return jwt.sign(
    {
      role: 'staff',
      staffId: staff.id,
      staffCode: staff.staff_code,
      email: staff.email,
      name: `${staff.first_name} ${staff.last_name}`,
      category: staff.category,
    },
    JWT_SECRET,
    { expiresIn: '12h' }
  );
}

// Protects any logged-in route (admin or staff). Expects
// "Authorization: Bearer <token>".
export function requireAdmin(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ ok: false, error: 'Missing token.' });
  }

  try {
    req.admin = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ ok: false, error: 'Invalid or expired session.' });
  }
}

// Stricter guard for admin-only actions (creating/listing staff) — must
// follow requireAdmin in the middleware chain.
export function requireAdminRole(req, res, next) {
  if (req.admin?.role !== 'admin') {
    return res.status(403).json({ ok: false, error: 'Admin access required.' });
  }
  next();
}
