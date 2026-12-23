// What a person types into an address box, as a full web address: "github.com/x" or
// "localhost:3000" get their scheme. '' when it is no web address.
export function webAddress(text) {
  const t = String(text || '').trim();
  if (!t || /\s/.test(t)) return '';
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(t);
  if (/^[a-z][a-z\d+.-]*:/i.test(t) && !/^https?:\/\//i.test(t) && !/^[\w.-]+:\d+(\/|$)/.test(t)) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `${local ? 'http' : 'https'}://${t}`);
    return u.hostname.includes('.') || u.hostname === 'localhost' || u.hostname.startsWith('[') ? u.href : '';
  } catch {
    return '';
  }
}
