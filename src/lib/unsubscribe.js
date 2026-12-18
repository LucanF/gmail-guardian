// Unsubscribe helpers based on the List-Unsubscribe (RFC 2369) and
// List-Unsubscribe-Post (RFC 8058, "one-click") headers that bulk senders include.

export function parseListUnsubscribe(header, postHeader) {
  if (!header) return null;
  let parts = [...header.matchAll(/<([^>]+)>/g)].map((m) => m[1].trim());
  if (!parts.length) {
    // Some senders forget the angle brackets.
    parts = header.split(',').map((s) => s.trim()).filter(Boolean);
  }
  const mailto = parts.find((p) => /^mailto:/i.test(p)) || null;
  const http = parts.find((p) => /^https?:\/\//i.test(p)) || null;
  if (!mailto && !http) return null;
  const oneClick =
    Boolean(http) && /^https:/i.test(http) && /List-Unsubscribe=One-Click/i.test(postHeader || '');
  return { mailto, http, oneClick };
}

/** 'one-click' | 'email' | 'link' | 'none' — the best automatic method available. */
export function unsubscribeMethod(u) {
  if (!u) return 'none';
  if (u.oneClick) return 'one-click';
  if (u.mailto) return 'email';
  if (u.http) return 'link';
  return 'none';
}

export const METHOD_LABELS = {
  'one-click': '1-click',
  email: 'Email',
  link: 'Web page',
  none: 'None',
};

/**
 * RFC 8058 one-click unsubscribe. Browsers block reading the cross-origin
 * response, so we send it as a "simple" no-cors request: the sender receives
 * the POST, we just can't see the reply. A network failure still throws.
 */
export async function oneClickUnsubscribe(url) {
  await fetch(url, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'List-Unsubscribe=One-Click',
  });
}

const stripNewlines = (s) => String(s).replace(/[\r\n]+/g, ' ').trim();

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const toBase64Url = (b64) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function encodeHeaderValue(value) {
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${utf8ToBase64(value)}?=`;
}

/** Builds the base64url RFC 2822 message Gmail's messages.send expects. */
export function buildUnsubscribeEmail(mailto) {
  const url = new URL(mailto);
  const to = stripNewlines(decodeURIComponent(url.pathname));
  if (!/^[^\s@]+@[^\s@]+$/.test(to)) throw new Error(`Invalid unsubscribe address: ${to}`);
  const subject = stripNewlines(url.searchParams.get('subject') || 'unsubscribe');
  const body = url.searchParams.get('body') || 'Please unsubscribe me from this mailing list.';

  const message = [
    `To: ${to}`,
    `Subject: ${encodeHeaderValue(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    utf8ToBase64(body),
  ].join('\r\n');

  return toBase64Url(utf8ToBase64(message));
}

// ---------------------------------------------------------------------------
// Finding unsubscribe links inside the email body.
// Many senders (shops, banks, small newsletters) don't send a List-Unsubscribe
// header, or send one that's broken; the working link is in the email footer.

const UNSUB_WORDS =
  /unsubscri|unsub\b|stop receiving|no longer (wish|want) to receive|nu (mai )?(dori|vrei|vre[tţț]i)|opt[\s_-]?out|dezabon|renun[tţț]\w* la abonare|abonament|preferin[tţț]e|e-?mail preferences|subscription preferences|manage (your )?(email|subscription|notification)|abmeld|d[ée]sabonn|d[ée]sinscri|darse de baja|cancelar (la )?suscripci|disiscri|annulla iscrizione|uitschrijv|afmeld|wypisz|odhl[aá]s|leiratkoz|отписа/i;

function decodeBase64Url(data) {
  const bin = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/** Pulls the HTML and plain-text bodies out of a Gmail `format=full` message. */
export function extractBodies(message) {
  const out = { html: '', text: '' };
  const walk = (part) => {
    if (!part) return;
    const data = part.body?.data;
    if (data && part.mimeType === 'text/html') out.html += decodeBase64Url(data);
    else if (data && part.mimeType === 'text/plain') out.text += decodeBase64Url(data);
    (part.parts || []).forEach(walk);
  };
  walk(message?.payload);
  return out;
}

const cleanText = (s) => (s || '').replace(/\s+/g, ' ').trim();

/**
 * Returns the most likely unsubscribe links in an email, best first:
 * [{ url, label, host }]. Scores links by their visible text, their URL,
 * and the sentence around them.
 */
export function findBodyUnsubscribeLinks({ html, text }) {
  const found = new Map();
  const add = (url, label, score) => {
    let host;
    try {
      host = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return;
    }
    const prev = found.get(url);
    if (!prev || prev.score < score) found.set(url, { url, label: label || host, host, score });
  };

  if (html) {
    // DOMParser documents are inert: no scripts run and no images load.
    const doc = new DOMParser().parseFromString(html, 'text/html');
    for (const a of doc.querySelectorAll('a[href]')) {
      const href = (a.getAttribute('href') || '').trim();
      if (!/^https?:\/\//i.test(href)) continue;
      const label = cleanText(a.textContent).slice(0, 80);
      let score = 0;
      if (UNSUB_WORDS.test(label)) score += 4;
      if (UNSUB_WORDS.test(href)) score += 2;
      if (!score) {
        // Only look at a small surrounding block, not the whole email.
        const parent = a.parentElement;
        const context = parent && parent.tagName !== 'BODY' ? cleanText(parent.textContent) : '';
        if (context.length < 300 && UNSUB_WORDS.test(context)) score += 1;
      }
      if (score) add(href, label, score);
    }
  }

  if (text) {
    for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
      const url = m[0].replace(/[.,;]+$/, '');
      const before = text.slice(Math.max(0, m.index - 120), m.index);
      let score = 0;
      if (UNSUB_WORDS.test(url)) score += 2;
      if (UNSUB_WORDS.test(before)) score += 3;
      if (score) add(url, '', score);
    }
  }

  const ranked = [...found.values()].sort((a, b) => b.score - a.score);
  // When there's a clear match, drop the weak "nearby text" guesses.
  const best = ranked[0]?.score || 0;
  return ranked.filter((l) => best < 3 || l.score > 1).slice(0, 5);
}
