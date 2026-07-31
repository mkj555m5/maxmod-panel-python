# Maxmod Panel (Python Edition)

منصة استضافة Node.js احترافية مبنية بـ **Python (Flask + SQLAlchemy + SQLite)**.
تعمل على بورت **8080** افتراضيًا، ويمكن نشرها على Railway بدون إعداد معقد.

## ✨ المميزات

- ✅ **Python خالص** — لا حاجة لـ Node.js أو Bun
- ✅ **SQLite** مدمج — لا حاجة لقاعدة بيانات خارجية
- ✅ **بدون Volume** — التطبيق يكتشف تلقائيًا مسارًا قابلًا للكتابة
- ✅ **حساب الأونر**: `mkj555m` / `@ROblox2011`
- ✅ **4 باقات**: FREE / PRO / BUSINESS / GOD (لا حدود)
- ✅ **إدارة المستخدمين** (CRUD كامل)
- ✅ **إدارة التطبيقات** (تشغيل/إيقاف/إعادة تشغيل)
- ✅ **إدارة النطاقات** (تلقائي Railway + مخصص)
- ✅ **مراقبة الموارد** (RAM / Disk / CPU)
- ✅ **ثنائي اللغة** (عربي RTL + إنجليزي LTR)
- ✅ **تصميم داكن مميز** مع تأثيرات Glassmorphism

## 🚀 التشغيل المحلي

```bash
cd maxmod-python
pip install -r requirements.txt
python app.py
```

ثم افتح: http://localhost:8080

## 🚢 النشر على Railway

1. ارفع المشروع إلى GitHub
2. اربط المستودع بـ Railway
3. Railway سيكتشف `railway.toml` ويستخدم Dockerfile تلقائيًا
4. لا حاجة لإعداد أي متغيرات بيئة (كلها اختيارية)

### متغيرات البيئة (اختيارية)

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `8080` | Port (auto-set by Railway) |
| `HOSTNAME` | `0.0.0.0` | Bind address |
| `DATABASE_URL` | auto-detect | SQLite path (e.g. `file:/data/custom.db`) |
| `SECRET_KEY` | random | Flask secret key for sessions |

## 📁 البنية

```
maxmod-python/
├── app.py              # Flask app + API routes
├── db.py               # SQLAlchemy models + auto-init
├── i18n.py             # Bilingual translations (AR/EN)
├── requirements.txt    # Python dependencies
├── Dockerfile          # Multi-stage Docker build
├── railway.toml        # Railway config (DOCKERFILE builder)
├── railway.json        # Railway config (JSON)
├── templates/
│   ├── base.html       # Base template
│   ├── login.html      # Login page
│   └── dashboard.html  # Dashboard layout
└── static/
    ├── css/styles.css  # Dark theme styling
    └── js/app.js       # SPA-like view rendering
```

## 🔐 الحساب الافتراضي

- **اسم المستخدم**: `mkj555m`
- **كلمة المرور**: `@ROblox2011`
- **الدور**: OWNER (مع باقة GOD)

## 🛠️ التقنيات

- **Backend**: Flask 3.0 + SQLAlchemy + SQLite (built-in)
- **Server**: Gunicorn (production)
- **Frontend**: Vanilla JS + Jinja2 templates
- **Styling**: Custom dark theme with CSS variables
- **i18n**: Custom Arabic/English translations
