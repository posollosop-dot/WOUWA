// Владимир Яковлев — единый API-обработчик для Vercel (serverless + Neon).
// Маршруты — плоскими файлами в api/ (≤12 функций на Vercel Hobby):
//   api/site.js   — GET /api/site (публичные данные: настройки, отзывы, события)
//   api/leads.js  — POST /api/leads (заявка с сайта)
//   api/push.js   — /api/push/config|subscribe|unsubscribe (владелец)
//   api/admin.js  — /api/admin/* (всё под PIN: ?r=session|leads|reviews|events|settings|stats)
// Состояние: таблица vy_state(id=1, data jsonb) в Neon (DATABASE_URL).
// Без DATABASE_URL — память (демо, сбрасывается при cold start).
import { neon } from '@neondatabase/serverless';
import webPush from 'web-push';

export const config = { api: { bodyParser: false } };

const ADMIN_PIN = () => process.env.ADMIN_PIN || null;
const LEAD_STATUSES = ['new', 'contacted', 'done', 'archived'];
const CONTACT_METHODS = ['telegram', 'whatsapp', 'phone', 'email'];
const DIRECTIONS = ['consult', 'hypnosis', 'regression', 'group', 'discuss'];
const REVIEW_FORMATS = ['individual', 'group'];

const DEFAULT_SETTINGS = {
  name: 'Владимир Яковлев',
  role: 'Психолог · гипнотерапевт · регрессолог',
  phone: '',
  whatsapp: '',
  telegram: '',
  email: '',
  publicUrl: 'https://vladimir-yakovlev.vercel.app',
  hoursNote: 'Онлайн, по предварительной договорённости',
  education: [],
  analyticsId: '',
};
const REVIEW_TEXTS = ["Я с твоими практиками\nПерестала бояться себя!\nВо внешнем мире много\nраздражителей было, не\nпонимание...до практик\nПогружение - это как настроить\nвнутренюю лизну восприятия.\nПрактики и твоё сопровождение - как\nспециальная музыка...\nМир не может вышибить тебя, если ты\nв себе❤️", "Я создаю свою реальность через выбор.\n\nКем я стал за эти 15 дней?\n\nЯ магом стала, у меня магия происходит. Ну то что люди магией называют. Хотя слово не важно, важно понимание.\n\nЯ научилась многому, Как полную реквалификацию прошла. от работы с собой и своим подсознанием, понимание мира туда же и управление реальностью, т е программирование ситуаций, получила много подарков от вселенной. Многие извинились, многие изменились, два человека пропали, (но все живы 😅) просто испарились сами по себе. Выяснились невыясненные отношения(с малой). Освоила несколько пк приложений-сервисов, кот не получалось освоить за 2 года. Финский изучается легко, как родной. Я управляю своей жизнью ❤️", "Вова скинь мне сегодняшнее погружение пожалуйста запись. Голова совсем прошла ❤️, я несколько раз за день пыталась купировать но таблетки и массажи не помогали, а на медитации отпустило. Ты супер спасибо тебе.", "Я никогда не забуду опыт про птиц, которые играли. И я была одной из этих птиц. Это было погружение с тобой. И если мне кто-то скажет, что это мол твоя фантазия.... Да нууууу, блять, моя фантазия на ТАКОЕ не способна", "Блин я хоть есть начала, и вчера и сегодня. Я практически 2 недели есть не могла. Прям не знаю как не померла от такого мизерного количества еды. Запихивала себе прям насильно. А вчера прям с кайфом 40 пельменей слопала 🤣🤣🤣", "Добрый день ! Хочу сказать Вове спасибо за упражнения которые нам были даны для ежедневной практики .На своем опыте , скажу ,что упражнения дают бодрость и легкость и 100% прокачивают энергетические застои в теле . наполняют энергией . Приятное увлечение 😊, приятные ощущения )Продолжаю заниматься ...", "Я не знаю про КПТ, но я работала с тобой и знаю, что ты по красоте всё делаешь, за что бы не взялся. А поскольку давно это изучаешь, то и понимаю, что уже профи", "Доброй ночи, спасибо за практику 🙏", "очень-очень интересно !) увидела себя в разных воплощениях и даже в других реальностях ) и маленькой , и старенькой , и мужчиной ..На мои вопросы открылись ответы . Вот , сижу и перебираю в голове всё от начала до конца ))).Очень круто получилось !!! Я впервые была на таком сеансе . Пробуйте обязательно !", "Попробовал первый раз в своей жизни такой опыт. Очень необычные переживания! Ощутил что-то невероятное – особенно в руках. Погружение в прошлые жизни тоже удивило, будто это происходило здесь и сейчас. После сеанса появилось ощущение гармонии и понимания многих вещей. Сижу собираю весь полученный опыт и состояние внутреннего покоя. Огромная благодарность специалисту за профессионализм и внимательный подход!"];
function seedReviews() {
  const base = [
    // [файл, автор, формат]
    ['r01.jpg', 'Потанцуем)', 'group'],
    ['r02.jpg', 'Svetlana Sarazhyna', 'individual'],
    ['r03.jpg', 'Svetlana Sarazhyna', 'individual'],
    ['r04.jpg', 'Alena Kely', 'individual'],
    ['r05.jpg', '', 'group'],
    ['r06.jpg', '回力镖', 'group'],
    ['r07.jpg', 'Alena Kely', 'individual'],
    ['r08.jpg', 'Александр', 'individual'],
    ['r09.jpg', "L'I", 'individual'],
    ['r10.jpg', 'Ampelsin007', 'individual'],
  ];
  return base.map((b, i) => ({
    id: 'r' + (i + 1), image: 'assets/reviews/' + b[0], author: b[1], format: b[2],
    published: true, sort: i + 1, text: REVIEW_TEXTS[i] || '', created_at: '2026-12-26',
  }));
}
function seedState() {
  return { settings: { ...DEFAULT_SETTINGS }, leads: [], reviews: seedReviews(), events: [], pushSubs: [], seq: 100 };
}

// ---------- хранение ----------
const hasDb = () => !!process.env.DATABASE_URL;
let memoryState = null;
let inited = false;
function sql() { return neon(process.env.DATABASE_URL); }
async function initDb() {
  if (inited || !hasDb()) return;
  await sql()`CREATE TABLE IF NOT EXISTS vy_state (id int PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`;
  inited = true;
}
async function loadState() {
  if (!hasDb()) { if (!memoryState) memoryState = seedState(); return memoryState; }
  await initDb();
  const rows = await sql()`SELECT data FROM vy_state WHERE id = 1`;
  if (!rows.length) { const s = seedState(); await saveState(s); return s; }
  return rows[0].data;
}
async function saveState(state) {
  if (!hasDb()) { memoryState = state; return; }
  await sql()`INSERT INTO vy_state (id, data) VALUES (1, ${JSON.stringify(state)}::jsonb)
              ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
}

// ---------- хелперы ----------
function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  return res.end(JSON.stringify(obj));
}
async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) return {};
  try { return JSON.parse(text); } catch { return {}; }
}
const digits = (s) => String(s || '').replace(/\D/g, '');
const nowStr = () => new Date().toISOString();
function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || (req.socket && req.socket.remoteAddress) || 'unknown';
}
// антиспам: не более 5 заявок с одного IP за 10 минут (best effort)
const leadHits = new Map();
function leadRateOk(ip) {
  const now = Date.now(), arr = (leadHits.get(ip) || []).filter(t => now - t < 600000);
  if (arr.length >= 5) return false;
  arr.push(now); leadHits.set(ip, arr); return true;
}

// ---------- Telegram ----------
const telegramConfigured = () => !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
async function telegramNotify(text) {
  if (!telegramConfigured()) return { configured: false };
  try {
    const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
    });
    return { configured: true, ok: r.ok };
  } catch (e) { return { configured: true, ok: false, error: String(e && e.message || e).slice(0, 120) }; }
}

// ---------- Push (безопасный: subject чиним сами, ошибки не ломают заявку) ----------
function pushConfigured() { return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY); }
let _vapidDone = false;
function vapidSubject() {
  const s = String(process.env.VAPID_SUBJECT || '').trim();
  if (!s) return 'mailto:zakaz@vladimir-yakovlev.ru';
  if (/^(mailto:|https?:\/\/)/i.test(s)) return s;
  return 'mailto:' + s;
}
function configurePush() {
  if (_vapidDone || !pushConfigured()) return;
  try { webPush.setVapidDetails(vapidSubject(), process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY); }
  catch (e) { /* кривой subject/ключи не должны ломать заявку */ }
  _vapidDone = true;
}
async function sendPushToOwners(state, bodyText) {
  try {
    const subs = (state.pushSubs || []).filter(s => s.role === 'owner');
    if (!subs.length || !pushConfigured()) return { configured: pushConfigured(), sent: 0 };
    configurePush();
    const payload = JSON.stringify({ title: 'Владимир Яковлев — новая заявка', body: bodyText, icon: '/assets/icon-192.png', badge: '/assets/icon-192.png', tag: 'vy-owner-new-lead', url: '/#admin' });
    let sent = 0; const dead = new Set();
    for (const s of subs) {
      try { await webPush.sendNotification(s.subscription, payload, { TTL: 86400, urgency: 'high' }); sent++; }
      catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) dead.add(s.endpoint); }
    }
    if (dead.size) state.pushSubs = state.pushSubs.filter(s => !dead.has(s.endpoint));
    return { configured: true, sent };
  } catch (e) { return { configured: pushConfigured(), sent: 0 }; }
}

// ---------- публичные представления ----------
function publicSettings(st) {
  return {
    name: st.name || DEFAULT_SETTINGS.name, role: st.role || DEFAULT_SETTINGS.role,
    phone: st.phone || '', whatsapp: st.whatsapp || '', telegram: st.telegram || '', email: st.email || '',
    publicUrl: st.publicUrl || '', hoursNote: st.hoursNote || '', education: Array.isArray(st.education) ? st.education : [],
  };
}
const reviewView = (r) => ({ id: r.id, image: r.image, text: r.text || '', author: r.author || '', format: REVIEW_FORMATS.includes(r.format) ? r.format : 'individual', sort: r.sort || 999 });
const eventView = (e) => ({ id: e.id, title: e.title || '', desc: e.desc || '', date: e.date || '', time: e.time || '', format: e.format || '', places: e.places || '', url: e.url || '' });
const leadView = (l) => ({ ...l });

// ---------- валидация ----------
function validContact(method, contact) {
  const c = String(contact || '').trim();
  if (c.length < 3 || c.length > 200) return false;
  if (method === 'phone' || method === 'whatsapp') return digits(c).length >= 10;
  if (method === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c);
  return true; // telegram: @ник или ссылка
}
function cleanReviewImage(v) {
  const s = String(v || '');
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length <= 3500000) return s;
  if (/^assets\/reviews\/[\w.-]+$/.test(s)) return s;
  return '';
}

// ---------- обработчик ----------
export default async function handler(req, res) {
  const url = new URL(req.url || '/', 'http://local');
  let path = url.pathname;
  const method = req.method || 'GET';
  try {
    // Плоские функции + rewrites: /api/admin?r=..., /api/push?r=...
    const rParam = url.searchParams.get('r');
    if ((path === '/api/admin' || path === '/api/push') && rParam) path = path + '/' + rParam;

    if (path === '/api/site' && method === 'GET') {
      const state = await loadState();
      return send(res, 200, {
        settings: publicSettings(state.settings),
        reviews: [...state.reviews].filter(r => r.published !== false).sort((a, b) => (a.sort || 999) - (b.sort || 999)).map(reviewView),
        events: [...state.events].filter(e => e.published !== false).sort((a, b) => (a.sort || 999) - (b.sort || 999)).map(eventView),
        storage: hasDb() ? 'neon' : 'memory',
      });
    }

    if (path === '/api/leads' && method === 'POST') {
      const b = await readBody(req);
      if (String(b.website || '').trim()) return send(res, 200, { ok: true }); // honeypot: молча «успех» боту
      const name = String(b.name || '').trim().slice(0, 120);
      const contactMethod = CONTACT_METHODS.includes(b.contactMethod) ? b.contactMethod : 'telegram';
      const contact = String(b.contact || '').trim().slice(0, 200);
      const direction = DIRECTIONS.includes(b.direction) ? b.direction : 'discuss';
      const preferredTime = String(b.preferredTime || '').trim().slice(0, 80);
      const message = String(b.message || '').trim().slice(0, 1500);
      const clientToken = String(b.clientToken || '').slice(0, 64);
      if (name.length < 2) return send(res, 400, { error: 'Укажите, пожалуйста, ваше имя' });
      if (!validContact(contactMethod, contact)) return send(res, 400, { error: 'Проверьте контакт: для телефона нужен полный номер, для почты — корректный адрес' });
      if (b.consent !== true) return send(res, 400, { error: 'Нужно согласие на обработку персональных данных' });
      const state = await loadState();
      if (clientToken) {
        const dup = state.leads.find(l => l.clientToken === clientToken);
        if (dup) return send(res, 200, { ok: true, id: dup.id, duplicate: true });
      }
      if (!leadRateOk(clientIp(req))) return send(res, 429, { error: 'Слишком много обращений подряд. Попробуйте чуть позже.' });
      const id = ++state.seq;
      const lead = {
        id, name, contactMethod, contact, direction, preferredTime, message,
        status: 'new', consent: true, clientToken: clientToken || '',
        source: String(b.source || 'home').slice(0, 40),
        utm: String(b.utm || '').slice(0, 300),
        created_at: nowStr(),
      };
      state.leads.push(lead);
      await saveState(state);
      const dirLabel = { consult: 'Индивидуальная консультация', hypnosis: 'Вопрос о гипнозе', regression: 'Вопрос о регрессионных практиках', group: 'Групповая практика', discuss: 'Пока не знаю, хочу обсудить' }[direction];
      await telegramNotify(`Новая заявка на сайте\n${name}\n${contactMethod}: ${contact}\nНаправление: ${dirLabel}${preferredTime ? '\nВремя связи: ' + preferredTime : ''}${message ? '\nСообщение: ' + message : ''}`);
      await sendPushToOwners(state, `${name} · ${dirLabel}`);
      await saveState(state);
      return send(res, 200, { ok: true, id });
    }

    if (path === '/api/push/config' && method === 'GET')
      return send(res, 200, { enabled: pushConfigured(), publicKey: process.env.VAPID_PUBLIC_KEY || '' });
    if (path === '/api/push/subscribe' && method === 'POST') {
      const b = await readBody(req);
      const sub = b.subscription || {};
      if (!String(sub.endpoint || '').startsWith('https://') || !(sub.keys || {}).p256dh) return send(res, 400, { error: 'Некорректная подписка' });
      const state = await loadState();
      state.pushSubs = state.pushSubs || [];
      state.pushSubs = state.pushSubs.filter(s => s.endpoint !== sub.endpoint);
      state.pushSubs.push({ endpoint: sub.endpoint, subscription: sub, role: 'owner', created_at: nowStr() });
      await saveState(state);
      return send(res, 200, { ok: true, role: 'owner' });
    }
    if (path === '/api/push/unsubscribe' && method === 'POST') {
      const b = await readBody(req);
      const state = await loadState();
      state.pushSubs = (state.pushSubs || []).filter(s => s.endpoint !== b.endpoint);
      await saveState(state);
      return send(res, 200, { ok: true });
    }

    if (path.startsWith('/api/admin/')) {
      const pin = ADMIN_PIN(); if (!pin) return send(res, 503, { error: 'admin disabled: set ADMIN_PIN' }); if (req.headers['x-admin-pin'] !== pin) return send(res, 401, { error: 'admin pin required' });
      const state = await loadState();

      if (path === '/api/admin/session') return send(res, 200, { ok: true, telegram: telegramConfigured(), push: pushConfigured() });

      if (path === '/api/admin/leads' && method === 'GET')
        return send(res, 200, { leads: [...state.leads].sort((a, b) => b.id - a.id).map(leadView) });

      let m = path.match(/^\/api\/admin\/leads\/(\d+)\/status$/);
      if (m && method === 'POST') {
        const b = await readBody(req);
        const lead = state.leads.find(l => l.id === parseInt(m[1], 10));
        if (!lead) return send(res, 404, { error: 'lead not found' });
        if (!LEAD_STATUSES.includes(b.status)) return send(res, 400, { error: 'bad status' });
        lead.status = b.status;
        await saveState(state);
        return send(res, 200, { lead: leadView(lead) });
      }
      m = path.match(/^\/api\/admin\/leads\/(\d+)$/);
      if (m && method === 'DELETE') {
        state.leads = state.leads.filter(l => l.id !== parseInt(m[1], 10));
        await saveState(state);
        return send(res, 200, { ok: true });
      }

      if (path === '/api/admin/reviews' && method === 'GET')
        return send(res, 200, { reviews: [...state.reviews].sort((a, b) => (a.sort || 999) - (b.sort || 999)) });
      if (path === '/api/admin/reviews' && method === 'POST') {
        const b = await readBody(req);
        const image = cleanReviewImage(b.image);
        if (!image) return send(res, 400, { error: 'Нужно изображение отзыва (jpg/png/webp до ~2,5 МБ)' });
        const review = {
          id: 'r' + (++state.seq), image,
          author: String(b.author || '').trim().slice(0, 80),
          text: String(b.text || '').trim().slice(0, 2500),
          format: REVIEW_FORMATS.includes(b.format) ? b.format : 'individual',
          published: b.published !== false,
          sort: parseInt(b.sort, 10) || 999,
          created_at: nowStr(),
        };
        state.reviews.push(review);
        await saveState(state);
        return send(res, 200, { review });
      }
      m = path.match(/^\/api\/admin\/reviews\/([\w-]+)$/);
      if (m && ['POST', 'PUT'].includes(method)) {
        const b = await readBody(req);
        const review = state.reviews.find(r => r.id === m[1]);
        if (!review) return send(res, 404, { error: 'review not found' });
        if ('author' in b) review.author = String(b.author || '').trim().slice(0, 80);
        if ('format' in b && REVIEW_FORMATS.includes(b.format)) review.format = b.format;
        if ('published' in b) review.published = !!b.published;
        if ('sort' in b) review.sort = parseInt(b.sort, 10) || 999;
        if ('image' in b && b.image) { const im = cleanReviewImage(b.image); if (im) review.image = im; }
        await saveState(state);
        return send(res, 200, { review });
      }
      if (m && method === 'DELETE') {
        state.reviews = state.reviews.filter(r => r.id !== m[1]);
        await saveState(state);
        return send(res, 200, { ok: true });
      }

      if (path === '/api/admin/events' && method === 'GET')
        return send(res, 200, { events: [...state.events].sort((a, b) => (a.sort || 999) - (b.sort || 999)) });
      if (path === '/api/admin/events' && method === 'POST') {
        const b = await readBody(req);
        const title = String(b.title || '').trim().slice(0, 120);
        if (title.length < 3) return send(res, 400, { error: 'Укажите название мероприятия' });
        const ev = {
          id: 'e' + (++state.seq), title,
          desc: String(b.desc || '').trim().slice(0, 1000),
          date: String(b.date || '').trim().slice(0, 20),
          time: String(b.time || '').trim().slice(0, 60),
          format: String(b.format || '').trim().slice(0, 200),
          places: String(b.places || '').trim().slice(0, 80),
          url: String(b.url || '').trim().slice(0, 500),
          published: b.published !== false,
          sort: parseInt(b.sort, 10) || 999,
          created_at: nowStr(),
        };
        state.events.push(ev);
        await saveState(state);
        return send(res, 200, { event: ev });
      }
      m = path.match(/^\/api\/admin\/events\/([\w-]+)$/);
      if (m && ['POST', 'PUT'].includes(method)) {
        const b = await readBody(req);
        const ev = state.events.find(e => e.id === m[1]);
        if (!ev) return send(res, 404, { error: 'event not found' });
        for (const k of ['title', 'desc', 'date', 'time', 'format', 'places', 'url'])
          if (k in b) ev[k] = String(b[k] || '').trim().slice(0, k === 'desc' ? 1000 : k === 'url' ? 500 : 200);
        if ('published' in b) ev.published = !!b.published;
        if ('sort' in b) ev.sort = parseInt(b.sort, 10) || 999;
        await saveState(state);
        return send(res, 200, { event: ev });
      }
      if (m && method === 'DELETE') {
        state.events = state.events.filter(e => e.id !== m[1]);
        await saveState(state);
        return send(res, 200, { ok: true });
      }

      if (path === '/api/admin/settings' && method === 'GET')
        return send(res, 200, { settings: state.settings, telegram: telegramConfigured(), push: pushConfigured() });
      if (path === '/api/admin/settings' && ['POST', 'PUT'].includes(method)) {
        const b = await readBody(req);
        for (const k of ['name', 'role', 'phone', 'whatsapp', 'telegram', 'email', 'publicUrl', 'hoursNote', 'analyticsId'])
          if (k in b) state.settings[k] = String(b[k] || '').trim().slice(0, 500);
        if ('education' in b && Array.isArray(b.education))
          state.settings.education = b.education.map(x => String(x || '').trim().slice(0, 300)).filter(Boolean).slice(0, 12);
        await saveState(state);
        return send(res, 200, { settings: state.settings });
      }

      if (path === '/api/admin/stats' && method === 'GET') {
        return send(res, 200, {
          leadsTotal: state.leads.length,
          leadsNew: state.leads.filter(l => l.status === 'new').length,
          reviewsTotal: state.reviews.length,
          reviewsPublished: state.reviews.filter(r => r.published !== false).length,
          eventsTotal: state.events.length,
          storage: hasDb() ? 'neon' : 'memory',
        });
      }

      return send(res, 404, { error: 'not found' });
    }

    return send(res, 404, { error: 'not found' });
  } catch (e) {
    return send(res, 500, { error: String(e && e.message || e).slice(0, 300) });
  }
}
