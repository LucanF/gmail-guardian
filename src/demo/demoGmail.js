// In-memory stand-in for the Gmail client (see lib/gmail.js), used by demo mode (?demo).
// It serves a fixed, made-up mailbox so the whole UI can be tried without a Google
// account. Nothing here touches the network; every change lives only in this tab.

const DAY = 86400000;

// [name, email, emails, unread share, category, unsubscribe type, subjects]
// Unsubscribe types: one-click | mailto | link | both | none
const SENDERS = [
  ['The Daily Brew', 'hello@dailybrew.example', 64, 0.92, 'PROMOTIONS', 'one-click', ['Your Monday roast is here', '20% off single-origin beans', 'Last call: holiday blends']],
  ['ShopNest Deals', 'deals@shopnest.example', 58, 0.97, 'PROMOTIONS', 'both', ['Flash sale ends tonight', 'Picked for you: 12 new arrivals', 'Free shipping weekend']],
  ['Connectly', 'notifications@connectly.example', 52, 0.8, 'SOCIAL', 'one-click', ['You appeared in 9 searches this week', 'Maria endorsed you for React', '3 new connection requests']],
  ['TravelPeak', 'offers@travelpeak.example', 41, 0.88, 'PROMOTIONS', 'mailto', ['City breaks from €49', 'Your saved trip dropped in price', 'Summer early-bird offers']],
  ['Pixel Weekly', 'newsletter@pixelweekly.example', 37, 0.6, 'UPDATES', 'one-click', ['Issue #212: design systems at scale', 'Issue #211: colour contrast', 'Issue #210: motion basics']],
  ['FitTrack', 'no-reply@fittrack.example', 33, 0.95, 'PROMOTIONS', 'link', ['Your weekly activity report', 'Go Premium for 50% off', 'New challenge: 10k steps']],
  ['Urban Eats', 'promo@urbaneats.example', 31, 0.99, 'PROMOTIONS', 'none', ['Hungry? 2 for 1 burgers today', 'Your favourites are back', 'Free delivery all week']],
  ['Snapgram', 'no-reply@snapgram.example', 29, 0.9, 'SOCIAL', 'mailto', ['See what you missed', 'Alex posted a new photo', 'You have 14 notifications']],
  ['Gadget Hub', 'news@gadgethub.example', 27, 0.85, 'PROMOTIONS', 'both', ['The best headphones of the year', 'Pre-order now open', 'Trade in your old phone']],
  ['Dev Digest', 'digest@devdigest.example', 26, 0.35, 'UPDATES', 'one-click', ['This week in JavaScript', 'Vite tips you missed', 'The state of CSS']],
  ['Bookworm Club', 'club@bookworm.example', 22, 0.73, 'PROMOTIONS', 'link', ['Books picked for you', 'Member-only sale', 'Your reading list']],
  ['Bank of Nowhere', 'alerts@bankofnowhere.example', 18, 0.05, 'UPDATES', 'none', ['Your monthly statement is ready', 'Card payment confirmed', 'Security notice']],
  ['Webinar Pro', 'events@webinarpro.example', 15, 0.93, 'PROMOTIONS', 'mailto', ['Starting in 1 hour: growth webinar', 'Replay available', 'Register for next week']],
  ['CloudBox', 'billing@cloudbox.example', 12, 0.1, 'UPDATES', 'none', ['Your invoice for this month', 'Storage almost full', 'Plan renewed']],
  ['Alex Morgan', 'alex.morgan@example.com', 9, 0, 'PERSONAL', 'none', ['Lunch on Friday?', 'Photos from the trip', 'Re: project notes']],
];
const SPAM = [
  ['Prize Center', 'winner@prize-center.example', 23, ['You have WON a gift card!!!', 'Claim your reward now']],
  ['Crypto Gains', 'info@crypto-gains.example', 14, ['Double your money in 7 days', 'Exclusive invite']],
];
const TRASHED = [['Old Store', 'shop@oldstore.example', 19, ['Thanks for your order', 'We miss you']]];

const SYSTEM_LABELS = ['INBOX', 'SPAM', 'TRASH', 'UNREAD', 'STARRED', 'CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES', 'CATEGORY_PERSONAL'];

/** Small deterministic PRNG so the demo mailbox looks the same on every load. */
function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function unsubHeaders(type, email) {
  const slug = email.split('@')[1].split('.')[0];
  const http = `https://example.com/unsubscribe/${slug}`;
  const mailto = `mailto:unsubscribe@${email.split('@')[1]}?subject=unsubscribe`;
  switch (type) {
    case 'one-click':
      return { unsub: `<${http}>`, post: 'List-Unsubscribe=One-Click' };
    case 'both':
      return { unsub: `<${mailto}>, <${http}>`, post: 'List-Unsubscribe=One-Click' };
    case 'mailto':
      return { unsub: `<${mailto}>` };
    case 'link':
      return { unsub: `<${http}>` };
    default:
      return {};
  }
}

function buildMailbox() {
  const rand = rng(42);
  const now = Date.now();
  const messages = new Map();
  let n = 0;
  const add = (name, email, subjects, labels, age, extra = {}) => {
    const id = `demo${(++n).toString(16).padStart(6, '0')}`;
    messages.set(id, {
      id,
      from: `${name} <${email}>`,
      email,
      subject: subjects[n % subjects.length],
      labels: new Set(labels),
      date: now - age,
      size: rand() < 0.03 ? 12_000_000 : 40_000,
      ...extra,
    });
  };

  for (const [name, email, count, unread, category, type, subjects] of SENDERS) {
    const headers = unsubHeaders(type, email);
    for (let i = 0; i < count; i++) {
      const age = Math.floor((i / count) * 420 * DAY + rand() * 3 * DAY);
      const labels = [`CATEGORY_${category}`];
      if (age < 200 * DAY || rand() < 0.4) labels.push('INBOX');
      if (rand() < unread) labels.push('UNREAD');
      if (category === 'PERSONAL' && i === 0) labels.push('STARRED');
      add(name, email, subjects, labels, age, { headers, footer: type === 'none' && category !== 'PERSONAL' });
    }
  }
  for (const [name, email, count, subjects] of SPAM) {
    for (let i = 0; i < count; i++) add(name, email, subjects, ['SPAM', 'UNREAD'], Math.floor(rand() * 25 * DAY));
  }
  for (const [name, email, count, subjects] of TRASHED) {
    for (let i = 0; i < count; i++) add(name, email, subjects, ['TRASH'], Math.floor(rand() * 20 * DAY));
  }
  return messages;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const toBase64Url = (s) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function parseAge(v) {
  const m = /^(\d+)([dmy])$/.exec(v);
  if (!m) return 0;
  return Number(m[1]) * { d: 1, m: 30, y: 365 }[m[2]] * DAY;
}

function parseSize(v) {
  const m = /^(\d+)([km]?)$/i.exec(v);
  if (!m) return 0;
  return Number(m[1]) * ({ k: 1024, m: 1024 * 1024 }[m[2].toLowerCase()] || 1);
}

/** Supports the subset of Gmail search syntax the app uses. Unknown terms match everything. */
function compileQuery(q, labelsById) {
  const terms = (q || '').match(/-?[\w]+:\([^)]*\)|-?\S+/g) || [];
  const tests = terms.map((raw) => {
    const negate = raw.startsWith('-');
    const term = negate ? raw.slice(1) : raw;
    const [key, ...rest] = term.split(':');
    const value = rest.join(':').replace(/^\(|\)$/g, '').toLowerCase();
    let test;
    switch (rest.length ? key.toLowerCase() : '') {
      case 'in':
        test = (m) => m.labels.has(value.toUpperCase());
        break;
      case 'category':
        test = (m) => m.labels.has(`CATEGORY_${value.toUpperCase()}`);
        break;
      case 'is':
        test = value === 'read' ? (m) => !m.labels.has('UNREAD') : (m) => m.labels.has(value.toUpperCase());
        break;
      case 'label':
        test = (m) => [...m.labels].some((id) => labelsById.get(id)?.name.toLowerCase().replace(/[\s/]+/g, '-') === value);
        break;
      case 'from':
        test = (m) => m.email.includes(value);
        break;
      case 'older_than':
        test = (m) => m.date < Date.now() - parseAge(value);
        break;
      case 'newer_than':
        test = (m) => m.date >= Date.now() - parseAge(value);
        break;
      case 'after':
        test = (m) => m.date >= Number(value) * 1000;
        break;
      case 'larger':
        test = (m) => m.size > parseSize(value);
        break;
      case 'smaller':
        test = (m) => m.size < parseSize(value);
        break;
      case '':
        test = (m) => `${m.from} ${m.subject}`.toLowerCase().includes(term.toLowerCase());
        break;
      default:
        test = () => true;
    }
    return negate ? (m) => !test(m) : test;
  });
  return (m) => tests.every((t) => t(m));
}

export function createDemoGmail() {
  const messages = buildMailbox();
  const userLabels = new Map();
  const filters = new Map();
  let seq = 0;

  const countLabel = (id) => {
    let total = 0;
    let unread = 0;
    for (const m of messages.values()) {
      const hidden = id !== 'SPAM' && id !== 'TRASH' && (m.labels.has('SPAM') || m.labels.has('TRASH'));
      if (!m.labels.has(id) || hidden) continue;
      total++;
      if (m.labels.has('UNREAD')) unread++;
    }
    // Every demo email is its own conversation, so thread and message counts agree.
    return { messagesTotal: total, messagesUnread: unread, threadsTotal: total, threadsUnread: unread };
  };

  const headersOf = (m) => {
    const h = [
      { name: 'From', value: m.from },
      { name: 'Subject', value: m.subject },
    ];
    if (m.headers?.unsub) h.push({ name: 'List-Unsubscribe', value: m.headers.unsub });
    if (m.headers?.post) h.push({ name: 'List-Unsubscribe-Post', value: m.headers.post });
    return h;
  };

  return {
    demo: true,

    async getProfile() {
      await wait(150);
      return { emailAddress: 'demo@example.com', messagesTotal: messages.size, threadsTotal: messages.size };
    },

    async getLabel(id) {
      await wait(80);
      const user = userLabels.get(id);
      if (!user && !SYSTEM_LABELS.includes(id)) throw new Error('Gmail API error (404): Label not found');
      return { id, name: user?.name || id, type: user ? 'user' : 'system', color: user?.color, ...countLabel(id) };
    },

    async listLabels() {
      await wait(80);
      return [...SYSTEM_LABELS.map((id) => ({ id, name: id, type: 'system' })), ...userLabels.values()];
    },

    async createLabel(name, color) {
      await wait(200);
      const label = { id: `Label_${++seq}`, name, type: 'user', color: color ? { backgroundColor: color, textColor: '#ffffff' } : undefined };
      userLabels.set(label.id, label);
      return label;
    },

    async listFilters() {
      return [...filters.values()];
    },
    async createFilter(criteria, action) {
      await wait(200);
      const f = { id: `filter_${++seq}`, criteria, action };
      filters.set(f.id, f);
      return f;
    },
    async deleteFilter(id) {
      await wait(150);
      filters.delete(id);
    },

    /** Same contract as the real client: exact matches up to `cap` (each email is one conversation). */
    async count(q, { cap = 5000, includeSpamTrash = false } = {}) {
      await wait(120);
      const match = compileQuery(q, userLabels);
      const wantsSpamTrash = includeSpamTrash || /\bin:(spam|trash)\b/i.test(q || '');
      let n = 0;
      for (const m of messages.values()) {
        if ((wantsSpamTrash || !(m.labels.has('SPAM') || m.labels.has('TRASH'))) && match(m)) n++;
      }
      return { count: Math.min(n, cap), capped: n > cap };
    },

    /**
     * Overview counts as they might have looked on an earlier visit, so the demo can show
     * "since your last visit" changes. Made up from today's counts with fixed offsets.
     */
    previousVisitSnapshot() {
      const inboxOf = (cat) => compileQuery(`in:inbox category:${cat}`, userLabels);
      const now = {
        inbox: countLabel('INBOX').threadsTotal,
        unread: countLabel('UNREAD').threadsTotal,
        spam: countLabel('SPAM').threadsTotal,
        trash: countLabel('TRASH').threadsTotal,
      };
      for (const cat of ['promotions', 'social', 'updates']) {
        const match = inboxOf(cat);
        now[cat] = [...messages.values()].filter((m) => !m.labels.has('SPAM') && !m.labels.has('TRASH') && match(m)).length;
      }
      const offsets = { inbox: -38, unread: -21, promotions: -26, social: -9, updates: 4, spam: -11, trash: 7 };
      const values = {};
      for (const [id, d] of Object.entries(offsets)) values[id] = Math.max(0, now[id] + d);
      values.unsubs = 0;
      const old = compileQuery('older_than:30d -is:starred', userLabels);
      let reclaimable = countLabel('SPAM').messagesTotal + countLabel('TRASH').messagesTotal;
      for (const m of messages.values()) {
        const live = !m.labels.has('SPAM') && !m.labels.has('TRASH');
        if (live && (m.labels.has('CATEGORY_PROMOTIONS') || m.labels.has('CATEGORY_SOCIAL')) && old(m)) reclaimable++;
      }
      values.reclaimable = reclaimable - 64;
      return { at: Date.now() - 3 * DAY, values };
    },

    async listIds(q, { max = 500, includeSpamTrash = false, onPage } = {}) {
      await wait(250);
      const match = compileQuery(q, userLabels);
      const wantsSpamTrash = includeSpamTrash || /\bin:(spam|trash)\b/i.test(q || '');
      const ids = [...messages.values()]
        .filter((m) => (wantsSpamTrash || !(m.labels.has('SPAM') || m.labels.has('TRASH'))) && match(m))
        .sort((a, b) => b.date - a.date)
        .slice(0, max)
        .map((m) => m.id);
      onPage?.(ids.length);
      return ids;
    },

    async getMetadata(id) {
      await wait(4);
      const m = messages.get(id);
      if (!m) throw new Error('Gmail API error (404): Not found');
      return { id, labelIds: [...m.labels], internalDate: String(m.date), payload: { headers: headersOf(m) } };
    },

    async getFull(id) {
      await wait(300);
      const m = messages.get(id);
      if (!m) throw new Error('Gmail API error (404): Not found');
      const domain = m.email.split('@')[1].split('.')[0];
      const footer = m.footer
        ? `<p style="font-size:12px">Don't want these emails? <a href="https://example.com/${domain}/email-preferences">Unsubscribe</a> or <a href="https://example.com/${domain}/preferences">manage your email preferences</a>.</p>`
        : '';
      const html = `<html><body><h1>${m.subject}</h1><p>Hello! <a href="https://example.com/${domain}">Visit our site</a>.</p>${footer}</body></html>`;
      return { id, payload: { mimeType: 'text/html', headers: headersOf(m), body: { data: toBase64Url(html) } } };
    },

    async batchModify(ids, addLabelIds = [], removeLabelIds = [], onChunk) {
      for (let i = 0; i < ids.length; i += 1000) {
        await wait(250);
        for (const id of ids.slice(i, i + 1000)) {
          const m = messages.get(id);
          if (!m) continue;
          removeLabelIds.forEach((l) => m.labels.delete(l));
          addLabelIds.forEach((l) => m.labels.add(l));
        }
        onChunk?.(Math.min(i + 1000, ids.length));
      }
    },

    async batchDelete(ids, onChunk) {
      await wait(300);
      ids.forEach((id) => messages.delete(id));
      onChunk?.(ids.length);
    },

    async sendRaw() {
      await wait(250);
      return { id: `sent_${++seq}` };
    },

    /** One-click unsubscribe is a real POST to the sender; in the demo it is simulated. */
    async oneClickUnsubscribe() {
      await wait(300);
    },
  };
}
