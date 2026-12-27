#!/usr/bin/env python3
# Владимир Яковлев — локальный сервер (порт PORT, по умолчанию 8791; PIN админки — только из ADMIN_PIN; без него админка отключена (503)).
# Те же маршруты, что у Vercel-версии (lib/handler.js). Состояние: data/state.json.
import json
import os
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

try:
    from pywebpush import webpush, WebPushException
except Exception:
    webpush = None

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(ROOT, "data")
STATE_FILE = os.path.join(DATA_DIR, "state.json")
ADMIN_PIN = os.environ.get("ADMIN_PIN") or None
PORT = int(os.environ.get("PORT", "8791"))
LOCK = threading.Lock()

LEAD_STATUSES = ["new", "contacted", "done", "archived"]
CONTACT_METHODS = ["telegram", "whatsapp", "phone", "email"]
DIRECTIONS = ["consult", "hypnosis", "regression", "group", "discuss"]
REVIEW_FORMATS = ["individual", "group"]

DEFAULT_SETTINGS = {
    "name": "Владимир Яковлев",
    "role": "Психолог · гипнотерапевт · регрессолог",
    "phone": "", "whatsapp": "", "telegram": "", "email": "",
    "publicUrl": "https://vladimir-yakovlev.vercel.app",
    "hoursNote": "Онлайн, по предварительной договорённости",
    "education": [], "analyticsId": "",
}

REVIEW_TEXTS = ["Я с твоими практиками\nПерестала бояться себя!\nВо внешнем мире много\nраздражителей было, не\nпонимание...до практик\nПогружение - это как настроить\nвнутренюю лизну восприятия.\nПрактики и твоё сопровождение - как\nспециальная музыка...\nМир не может вышибить тебя, если ты\nв себе❤️", "Я создаю свою реальность через выбор.\n\nКем я стал за эти 15 дней?\n\nЯ магом стала, у меня магия происходит. Ну то что люди магией называют. Хотя слово не важно, важно понимание.\n\nЯ научилась многому, Как полную реквалификацию прошла. от работы с собой и своим подсознанием, понимание мира туда же и управление реальностью, т е программирование ситуаций, получила много подарков от вселенной. Многие извинились, многие изменились, два человека пропали, (но все живы 😅) просто испарились сами по себе. Выяснились невыясненные отношения(с малой). Освоила несколько пк приложений-сервисов, кот не получалось освоить за 2 года. Финский изучается легко, как родной. Я управляю своей жизнью ❤️", "Вова скинь мне сегодняшнее погружение пожалуйста запись. Голова совсем прошла ❤️, я несколько раз за день пыталась купировать но таблетки и массажи не помогали, а на медитации отпустило. Ты супер спасибо тебе.", "Я никогда не забуду опыт про птиц, которые играли. И я была одной из этих птиц. Это было погружение с тобой. И если мне кто-то скажет, что это мол твоя фантазия.... Да нууууу, блять, моя фантазия на ТАКОЕ не способна", "Блин я хоть есть начала, и вчера и сегодня. Я практически 2 недели есть не могла. Прям не знаю как не померла от такого мизерного количества еды. Запихивала себе прям насильно. А вчера прям с кайфом 40 пельменей слопала 🤣🤣🤣", "Добрый день ! Хочу сказать Вове спасибо за упражнения которые нам были даны для ежедневной практики .На своем опыте , скажу ,что упражнения дают бодрость и легкость и 100% прокачивают энергетические застои в теле . наполняют энергией . Приятное увлечение 😊, приятные ощущения )Продолжаю заниматься ...", "Я не знаю про КПТ, но я работала с тобой и знаю, что ты по красоте всё делаешь, за что бы не взялся. А поскольку давно это изучаешь, то и понимаю, что уже профи", "Доброй ночи, спасибо за практику 🙏", "очень-очень интересно !) увидела себя в разных воплощениях и даже в других реальностях ) и маленькой , и старенькой , и мужчиной ..На мои вопросы открылись ответы . Вот , сижу и перебираю в голове всё от начала до конца ))).Очень круто получилось !!! Я впервые была на таком сеансе . Пробуйте обязательно !", "Попробовал первый раз в своей жизни такой опыт. Очень необычные переживания! Ощутил что-то невероятное – особенно в руках. Погружение в прошлые жизни тоже удивило, будто это происходило здесь и сейчас. После сеанса появилось ощущение гармонии и понимания многих вещей. Сижу собираю весь полученный опыт и состояние внутреннего покоя. Огромная благодарность специалисту за профессионализм и внимательный подход!"]

def seed_reviews():
    base = [
        ("r01.jpg", "Потанцуем)", "group"), ("r02.jpg", "Svetlana Sarazhyna", "individual"),
        ("r03.jpg", "Svetlana Sarazhyna", "individual"), ("r04.jpg", "Alena Kely", "individual"),
        ("r05.jpg", "", "group"), ("r06.jpg", "回力镖", "group"),
        ("r07.jpg", "Alena Kely", "individual"), ("r08.jpg", "Александр", "individual"),
        ("r09.jpg", "L'I", "individual"), ("r10.jpg", "Ampelsin007", "individual"),
    ]
    return [{"id": f"r{i+1}", "image": "assets/reviews/" + b[0], "author": b[1], "format": b[2],
             "published": True, "sort": i + 1, "text": REVIEW_TEXTS[i], "created_at": "2026-12-26"} for i, b in enumerate(base)]

def seed_state():
    return {"settings": dict(DEFAULT_SETTINGS), "leads": [], "reviews": seed_reviews(),
            "events": [], "pushSubs": [], "seq": 100}

def load_state():
    with LOCK:
        if os.path.exists(STATE_FILE):
            with open(STATE_FILE, encoding="utf-8") as f:
                return json.load(f)
        st = seed_state()
        save_state(st)
        return st

def save_state(st):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = STATE_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False)
    os.replace(tmp, STATE_FILE)

def now_iso():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

def digits(s):
    return re.sub(r"\D", "", str(s or ""))

def valid_contact(method, contact):
    c = str(contact or "").strip()
    if len(c) < 3 or len(c) > 200:
        return False
    if method in ("phone", "whatsapp"):
        return len(digits(c)) >= 10
    if method == "email":
        return bool(re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$", c))
    return True

def clean_review_image(v):
    s = str(v or "")
    if re.match(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$", s) and len(s) <= 3500000:
        return s
    if re.match(r"^assets/reviews/[\w.-]+$", s):
        return s
    return ""

def public_settings(st):
    out = {}
    for k in ("name", "role", "phone", "whatsapp", "telegram", "email", "publicUrl", "hoursNote", "education"):
        v = st.get(k, DEFAULT_SETTINGS.get(k))
        out[k] = v if v is not None else ""
    return out

def telegram_configured():
    return bool(os.environ.get("TELEGRAM_BOT_TOKEN") and os.environ.get("TELEGRAM_CHAT_ID"))

def telegram_notify(text):
    if not telegram_configured():
        return {"configured": False}
    try:
        import urllib.request
        req = urllib.request.Request(
            f"https://api.telegram.org/bot{os.environ['TELEGRAM_BOT_TOKEN']}/sendMessage",
            data=json.dumps({"chat_id": os.environ["TELEGRAM_CHAT_ID"], "text": text,
                             "disable_web_page_preview": True}).encode(),
            headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=10) as r:
            return {"configured": True, "ok": r.status == 200}
    except Exception as e:
        return {"configured": True, "ok": False, "error": str(e)[:120]}

def push_configured():
    return bool(os.environ.get("VAPID_PUBLIC_KEY") and os.environ.get("VAPID_PRIVATE_KEY") and webpush is not None)

def vapid_subject():
    s = (os.environ.get("VAPID_SUBJECT") or "").strip()
    if not s:
        return "mailto:zakaz@vladimir-yakovlev.ru"
    if s.lower().startswith("mailto:") or s.lower().startswith("http"):
        return s
    return "mailto:" + s

def send_push_owners(st, text):
    try:
        subs = [s for s in st.get("pushSubs", []) if s.get("role") == "owner"]
        if not subs or not push_configured():
            return {"configured": push_configured(), "sent": 0}
        payload = json.dumps({"title": "Владимир Яковлев — новая заявка", "body": text,
                              "icon": "/assets/icon-192.png", "tag": "vy-owner-new-lead", "url": "/#admin"})
        sent, dead = 0, set()
        for s in subs:
            try:
                webpush(subscription_info=s["subscription"], data=payload,
                        vapid_private_key=os.environ["VAPID_PRIVATE_KEY"],
                        vapid_claims={"sub": vapid_subject()}, timeout=10)
                sent += 1
            except Exception as e:
                if getattr(e, "response", None) is not None and e.response.status_code in (404, 410):
                    dead.add(s["endpoint"])
        if dead:
            st["pushSubs"] = [s for s in st["pushSubs"] if s["endpoint"] not in dead]
        return {"configured": True, "sent": sent}
    except Exception:
        return {"configured": push_configured(), "sent": 0}

# антиспам заявок: 5 за 10 минут с IP
lead_hits = {}
def lead_rate_ok(ip):
    now = time.time()
    arr = [t for t in lead_hits.get(ip, []) if now - t < 600]
    if len(arr) >= 5:
        return False
    arr.append(now)
    lead_hits[ip] = arr
    return True

class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return {}

    def do_GET(self):
        self.handle_all("GET")

    def do_POST(self):
        self.handle_all("POST")

    def do_PUT(self):
        self.handle_all("PUT")

    def do_DELETE(self):
        self.handle_all("DELETE")

    def handle_all(self, method):
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        qs = parse_qs(parsed.query)
        r = (qs.get("r") or [""])[0]
        if path in ("/api/admin", "/api/push") and r:
            path = path + "/" + r
        try:
            self.route(method, path)
        except Exception as e:
            self.send_json(500, {"error": str(e)[:300]})

    def route(self, method, path):
        st = load_state()
        if path == "/api/site" and method == "GET":
            reviews = [r for r in sorted(st["reviews"], key=lambda x: x.get("sort", 999)) if r.get("published") is not False]
            events = [e for e in sorted(st["events"], key=lambda x: x.get("sort", 999)) if e.get("published") is not False]
            return self.send_json(200, {"settings": public_settings(st["settings"]),
                                        "reviews": reviews, "events": events, "storage": "file"})
        if path == "/api/leads" and method == "POST":
            b = self.read_body()
            if str(b.get("website") or "").strip():
                return self.send_json(200, {"ok": True})
            name = str(b.get("name") or "").strip()[:120]
            cm = b.get("contactMethod") if b.get("contactMethod") in CONTACT_METHODS else "telegram"
            contact = str(b.get("contact") or "").strip()[:200]
            direction = b.get("direction") if b.get("direction") in DIRECTIONS else "discuss"
            token = str(b.get("clientToken") or "")[:64]
            if len(name) < 2:
                return self.send_json(400, {"error": "Укажите, пожалуйста, ваше имя"})
            if not valid_contact(cm, contact):
                return self.send_json(400, {"error": "Проверьте контакт: для телефона нужен полный номер, для почты — корректный адрес"})
            if b.get("consent") is not True:
                return self.send_json(400, {"error": "Нужно согласие на обработку персональных данных"})
            if token:
                dup = next((l for l in st["leads"] if l.get("clientToken") == token), None)
                if dup:
                    return self.send_json(200, {"ok": True, "id": dup["id"], "duplicate": True})
            if not lead_rate_ok(self.client_address[0]):
                return self.send_json(429, {"error": "Слишком много обращений подряд. Попробуйте чуть позже."})
            st["seq"] += 1
            lead = {"id": st["seq"], "name": name, "contactMethod": cm, "contact": contact,
                    "direction": direction, "preferredTime": str(b.get("preferredTime") or "").strip()[:80],
                    "message": str(b.get("message") or "").strip()[:1500], "status": "new",
                    "consent": True, "clientToken": token,
                    "source": str(b.get("source") or "home")[:40], "utm": str(b.get("utm") or "")[:300],
                    "created_at": now_iso()}
            st["leads"].append(lead)
            save_state(st)
            labels = {"consult": "Индивидуальная консультация", "hypnosis": "Вопрос о гипнозе",
                      "regression": "Вопрос о регрессионных практиках", "group": "Групповая практика",
                      "discuss": "Пока не знаю, хочу обсудить"}
            telegram_notify(f"Новая заявка на сайте\n{name}\n{cm}: {contact}\nНаправление: {labels[direction]}")
            send_push_owners(st, f"{name} · {labels[direction]}")
            save_state(st)
            return self.send_json(200, {"ok": True, "id": lead["id"]})
        if path == "/api/push/config" and method == "GET":
            return self.send_json(200, {"enabled": push_configured(),
                                        "publicKey": os.environ.get("VAPID_PUBLIC_KEY", "") if webpush else ""})
        if path == "/api/push/subscribe" and method == "POST":
            b = self.read_body()
            sub = b.get("subscription") or {}
            if not str(sub.get("endpoint") or "").startswith("https://") or not (sub.get("keys") or {}).get("p256dh"):
                return self.send_json(400, {"error": "Некорректная подписка"})
            st["pushSubs"] = [s for s in st["pushSubs"] if s["endpoint"] != sub["endpoint"]]
            st["pushSubs"].append({"endpoint": sub["endpoint"], "subscription": sub, "role": "owner", "created_at": now_iso()})
            save_state(st)
            return self.send_json(200, {"ok": True, "role": "owner"})
        if path == "/api/push/unsubscribe" and method == "POST":
            b = self.read_body()
            st["pushSubs"] = [s for s in st.get("pushSubs", []) if s["endpoint"] != b.get("endpoint")]
            save_state(st)
            return self.send_json(200, {"ok": True})

        if path.startswith("/api/admin/"):
            if not ADMIN_PIN:
                return self.send_json(503, {"error": "admin disabled: set ADMIN_PIN"})
            if self.headers.get("X-Admin-Pin") != ADMIN_PIN:
                return self.send_json(401, {"error": "admin pin required"})
            if path == "/api/admin/session":
                return self.send_json(200, {"ok": True, "telegram": telegram_configured(), "push": push_configured()})
            if path == "/api/admin/leads" and method == "GET":
                return self.send_json(200, {"leads": sorted(st["leads"], key=lambda x: -x["id"])})
            m = re.match(r"^/api/admin/leads/(\d+)/status$", path)
            if m and method == "POST":
                b = self.read_body()
                lead = next((l for l in st["leads"] if l["id"] == int(m.group(1))), None)
                if not lead:
                    return self.send_json(404, {"error": "lead not found"})
                if b.get("status") not in LEAD_STATUSES:
                    return self.send_json(400, {"error": "bad status"})
                lead["status"] = b["status"]
                save_state(st)
                return self.send_json(200, {"lead": lead})
            m = re.match(r"^/api/admin/leads/(\d+)$", path)
            if m and method == "DELETE":
                st["leads"] = [l for l in st["leads"] if l["id"] != int(m.group(1))]
                save_state(st)
                return self.send_json(200, {"ok": True})
            if path == "/api/admin/reviews" and method == "GET":
                return self.send_json(200, {"reviews": sorted(st["reviews"], key=lambda x: x.get("sort", 999))})
            if path == "/api/admin/reviews" and method == "POST":
                b = self.read_body()
                image = clean_review_image(b.get("image"))
                if not image:
                    return self.send_json(400, {"error": "Нужно изображение отзыва (jpg/png/webp до ~2,5 МБ)"})
                st["seq"] += 1
                rev = {"id": f"r{st['seq']}", "image": image, "author": str(b.get("author") or "").strip()[:80], "text": str(b.get("text") or "").strip()[:2500],
                       "format": b.get("format") if b.get("format") in REVIEW_FORMATS else "individual",
                       "published": b.get("published") is not False,
                       "sort": int(b.get("sort") or 999), "created_at": now_iso()}
                st["reviews"].append(rev)
                save_state(st)
                return self.send_json(200, {"review": rev})
            m = re.match(r"^/api/admin/reviews/([\w-]+)$", path)
            if m and method in ("POST", "PUT"):
                b = self.read_body()
                rev = next((x for x in st["reviews"] if x["id"] == m.group(1)), None)
                if not rev:
                    return self.send_json(404, {"error": "review not found"})
                if "author" in b: rev["author"] = str(b.get("author") or "").strip()[:80]
                if b.get("format") in REVIEW_FORMATS: rev["format"] = b["format"]
                if "published" in b: rev["published"] = bool(b["published"])
                if "sort" in b: rev["sort"] = int(b["sort"] or 999)
                if b.get("image"):
                    im = clean_review_image(b["image"])
                    if im: rev["image"] = im
                save_state(st)
                return self.send_json(200, {"review": rev})
            if m and method == "DELETE":
                st["reviews"] = [x for x in st["reviews"] if x["id"] != m.group(1)]
                save_state(st)
                return self.send_json(200, {"ok": True})
            if path == "/api/admin/events" and method == "GET":
                return self.send_json(200, {"events": sorted(st["events"], key=lambda x: x.get("sort", 999))})
            if path == "/api/admin/events" and method == "POST":
                b = self.read_body()
                title = str(b.get("title") or "").strip()[:120]
                if len(title) < 3:
                    return self.send_json(400, {"error": "Укажите название мероприятия"})
                st["seq"] += 1
                ev = {"id": f"e{st['seq']}", "title": title, "desc": str(b.get("desc") or "").strip()[:1000],
                      "date": str(b.get("date") or "").strip()[:20], "time": str(b.get("time") or "").strip()[:60],
                      "format": str(b.get("format") or "").strip()[:200], "places": str(b.get("places") or "").strip()[:80],
                      "url": str(b.get("url") or "").strip()[:500], "published": b.get("published") is not False,
                      "sort": int(b.get("sort") or 999), "created_at": now_iso()}
                st["events"].append(ev)
                save_state(st)
                return self.send_json(200, {"event": ev})
            m = re.match(r"^/api/admin/events/([\w-]+)$", path)
            if m and method in ("POST", "PUT"):
                b = self.read_body()
                ev = next((x for x in st["events"] if x["id"] == m.group(1)), None)
                if not ev:
                    return self.send_json(404, {"error": "event not found"})
                for k in ("title", "desc", "date", "time", "format", "places", "url"):
                    if k in b: ev[k] = str(b.get(k) or "").strip()[:1000]
                if "published" in b: ev["published"] = bool(b["published"])
                if "sort" in b: ev["sort"] = int(b["sort"] or 999)
                save_state(st)
                return self.send_json(200, {"event": ev})
            if m and method == "DELETE":
                st["events"] = [x for x in st["events"] if x["id"] != m.group(1)]
                save_state(st)
                return self.send_json(200, {"ok": True})
            if path == "/api/admin/settings" and method == "GET":
                return self.send_json(200, {"settings": st["settings"], "telegram": telegram_configured(),
                                            "push": push_configured()})
            if path == "/api/admin/settings" and method in ("POST", "PUT"):
                b = self.read_body()
                for k in ("name", "role", "phone", "whatsapp", "telegram", "email", "publicUrl", "hoursNote", "analyticsId"):
                    if k in b: st["settings"][k] = str(b.get(k) or "").strip()[:500]
                if isinstance(b.get("education"), list):
                    st["settings"]["education"] = [str(x).strip()[:300] for x in b["education"] if str(x).strip()][:12]
                save_state(st)
                return self.send_json(200, {"settings": st["settings"]})
            if path == "/api/admin/stats" and method == "GET":
                return self.send_json(200, {"leadsTotal": len(st["leads"]),
                                            "leadsNew": sum(1 for l in st["leads"] if l["status"] == "new"),
                                            "reviewsTotal": len(st["reviews"]),
                                            "reviewsPublished": sum(1 for r in st["reviews"] if r.get("published") is not False),
                                            "eventsTotal": len(st["events"]), "storage": "file"})
            return self.send_json(404, {"error": "not found"})
        if path == "/reviews" and method == "GET":
            path = "/index.html"
        if path == "/index.html" or path == "/":
            fp = os.path.join(ROOT, "index.html")
            if os.path.exists(fp):
                data = open(fp, "rb").read()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            return self.send_json(404, {"error": "index not found"})
        # статика из корня проекта (assets и т.п.), без выхода за корень
        rel = path.lstrip("/")
        fp = os.path.normpath(os.path.join(ROOT, rel))
        if fp.startswith(ROOT) and os.path.isfile(fp):
            ext = os.path.splitext(fp)[1].lower()
            ctype = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml",
                     ".webp": "image/webp", ".js": "text/javascript", ".css": "text/css",
                     ".webmanifest": "application/manifest+json", ".html": "text/html; charset=utf-8",
                     ".xml": "application/xml", ".txt": "text/plain; charset=utf-8"}.get(ext, "application/octet-stream")
            data = open(fp, "rb").read()
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "public, max-age=86400")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        return self.send_json(404, {"error": "not found"})

if __name__ == "__main__":
    print(f"Владимир Яковлев: http://localhost:{PORT}/  (админка /#admin, PIN из ADMIN_PIN)")
    ThreadingHTTPServer(("0.0.0.0", PORT), H).serve_forever()
