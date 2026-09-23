import { Link } from 'react-router-dom';
import { Icon } from './Icons.jsx';
import { getAdminSession } from '../utils/adminAuth.js';

// A separate, stripped-down navbar used only on /login, /admin and /leads —
// no mega menus, no topbar, no consultation CTA. Just brand + a way back.
export default function AdminNavbar() {
  const session = getAdminSession();
  const label = session?.role === 'staff' ? 'Leads Panel' : 'Admin Panel';

  return (
    <header className="admin-navbar">
      <div className="admin-navbar-inner">
        <div className="admin-navbar-brand">
          <Link to="/">
            <img src="/landing-img/DC-log.webp" alt="Dream Country Visas" />
          </Link>
          <span>{label}</span>
        </div>

        <Link to="/" className="admin-navbar-back">
          <Icon name="chevron-left" size={14} /> Back to Website
        </Link>
      </div>
    </header>
  );
}
