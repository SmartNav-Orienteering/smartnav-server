// Parsing event links from QR codes, deep links and typed URLs.
//
// The paper map's QR code holds smartnav://join?server=<url>&event=<id>.
// People may also type or paste a results-page URL such as
// https://club.example.org/events/<id>, which we accept too.

export interface EventLink {
  server: string;
  eventId: string;
}

function cleanServer(s: string): string | null {
  const t = s.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+/i.test(t)) return null;
  return t;
}

function getParam(query: string, name: string): string | null {
  for (const part of query.split('&')) {
    const i = part.indexOf('=');
    const k = i < 0 ? part : part.slice(0, i);
    if (decodeURIComponent(k) === name) {
      return i < 0 ? '' : decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' '));
    }
  }
  return null;
}

export function parseEventLink(text: string): EventLink | null {
  const raw = (text || '').trim();
  if (!raw) return null;

  // smartnav://join?server=...&event=...  (also tolerate smartnav:///join and extra slashes)
  const m = raw.match(/^smartnav:\/*join\/?\?(.*)$/i);
  if (m) {
    const server = cleanServer(getParam(m[1], 'server') || '');
    const eventId = (getParam(m[1], 'event') || '').trim();
    return server && eventId ? { server, eventId } : null;
  }

  // https://host[:port][/prefix]/events/<id>[/...]   or   .../v1/events/<id>/package
  const w = raw.match(/^(https?:\/\/[^?#]+?)\/(?:v1\/)?events\/([^/?#]+)/i);
  if (w) {
    const server = cleanServer(w[1]);
    const eventId = decodeURIComponent(w[2]);
    return server && eventId ? { server, eventId } : null;
  }
  return null;
}

/**
 * A club's "add this server" link: smartnav://server?url=<address>.
 * Returns the server address, or null.
 */
export function parseServerLink(text: string): string | null {
  const m = (text || '').trim().match(/^smartnav:\/*server\/?\?(.*)$/i);
  if (!m) return null;
  return cleanServer(getParam(m[1], 'url') || '');
}

/** Normalise a server address typed by a person: add https:// and drop trailing slashes. */
export function normaliseServer(text: string): string | null {
  let t = (text || '').trim();
  if (!t) return null;
  if (!/^https?:\/\//i.test(t)) t = 'https://' + t;
  return cleanServer(t);
}
