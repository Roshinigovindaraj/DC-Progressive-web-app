// Admin/staff session — kept in memory only, never persisted to
// localStorage/sessionStorage. A hard reload or typing the /admin URL
// directly always wipes this and forces a fresh login; only navigating
// within the app (after a real login) carries it forward.
let token = null;
let session = null; // { role, name, category?, staffCode? }

export function getAdminToken() {
  return token;
}

export function getAdminSession() {
  return session;
}

export function setAdminToken(value, sessionInfo = null) {
  token = value;
  session = sessionInfo;
}

export function clearAdminToken() {
  token = null;
  session = null;
}
