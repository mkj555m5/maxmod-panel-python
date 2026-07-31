"""
Maxmod Panel - Database Models (SQLAlchemy + SQLite)
Auto-creates tables and seeds initial data on first run.
"""
import os
import hashlib
import secrets
from datetime import datetime, timedelta
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import func

db = SQLAlchemy()

# ============================================================
# Auto-detect a writable SQLite path (NO VOLUME REQUIRED)
# Tries in order: /data (Railway volume), /tmp/maxmod, ./instance
# ============================================================
def get_database_path():
    if os.environ.get('DATABASE_URL'):
        url = os.environ['DATABASE_URL']
        # Strip sqlite: prefix (SQLAlchemy format)
        if url.startswith('sqlite:///'):
            return url[len('sqlite:///'):]
        if url.startswith('sqlite://'):
            return url[len('sqlite://'):]
        # Strip file: prefix (Prisma format)
        if url.startswith('file:'):
            return url[len('file:'):]
        # Already a plain path
        return url

    candidates = ['/data', '/tmp/maxmod', 'instance', '.']
    for path in candidates:
        try:
            os.makedirs(path, exist_ok=True)
            test_file = os.path.join(path, '.write_test')
            with open(test_file, 'w') as f:
                f.write('test')
            os.remove(test_file)
            return os.path.join(path, 'maxmod.db')
        except (OSError, IOError):
            continue
    return 'maxmod.db'


def init_db(app):
    """Initialize database connection + create tables + seed data."""
    db_path = get_database_path()
    # Make sure parent directory exists
    parent = os.path.dirname(os.path.abspath(db_path))
    try:
        os.makedirs(parent, exist_ok=True)
    except OSError:
        pass
    db_url = f"sqlite:///{db_path}"
    app.config['SQLALCHEMY_DATABASE_URI'] = db_url
    app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
    app.config['MAXMOD_DB_PATH'] = db_path

    db.init_app(app)

    with app.app_context():
        db.create_all()
        seed_data()
        print(f"[maxmod] Database ready at: {db_path}")


def hash_password(password: str) -> str:
    return hashlib.sha256((password + '_maxmod_salt_2025').encode()).hexdigest()


def verify_password(password: str, hashed: str) -> bool:
    return hash_password(password) == hashed


# ============================================================
# Models
# ============================================================
class User(db.Model):
    __tablename__ = 'users'
    id = db.Column(db.String, primary_key=True)
    username = db.Column(db.String, unique=True, nullable=False, index=True)
    password = db.Column(db.String, nullable=False)
    role = db.Column(db.String, default='USER')  # OWNER | USER
    package_id = db.Column(db.String, db.ForeignKey('packages.id'), nullable=True)
    status = db.Column(db.String, default='ACTIVE')  # ACTIVE | SUSPENDED
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    package = db.relationship('Package', back_populates='users')
    apps = db.relationship('App', back_populates='user', cascade='all, delete-orphan')


class Package(db.Model):
    __tablename__ = 'packages'
    id = db.Column(db.String, primary_key=True)
    name = db.Column(db.String, unique=True, nullable=False)
    display_name = db.Column(db.String, nullable=False)
    ram_limit = db.Column(db.Integer, nullable=False)  # MB
    disk_limit = db.Column(db.Integer, nullable=False)  # MB
    cpu_limit = db.Column(db.Integer, nullable=False)  # percentage 1-100
    app_limit = db.Column(db.Integer, nullable=False)
    is_unlimited = db.Column(db.Boolean, default=False)
    price = db.Column(db.Float, default=0.0)
    color = db.Column(db.String, default='emerald')
    created_at = db.Column(db.DateTime, default=datetime.utcnow)

    users = db.relationship('User', back_populates='package')
    apps = db.relationship('App', back_populates='package')


class App(db.Model):
    __tablename__ = 'apps'
    id = db.Column(db.String, primary_key=True)
    name = db.Column(db.String, nullable=False)
    user_id = db.Column(db.String, db.ForeignKey('users.id'), nullable=False)
    package_id = db.Column(db.String, db.ForeignKey('packages.id'), nullable=True)
    status = db.Column(db.String, default='STOPPED')  # RUNNING | STOPPED | DEPLOYING
    port = db.Column(db.Integer, nullable=False)
    ram_used = db.Column(db.Integer, default=0)
    disk_used = db.Column(db.Integer, default=0)
    cpu_used = db.Column(db.Float, default=0.0)
    node_version = db.Column(db.String, default='22.x')
    repo_url = db.Column(db.String, nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    user = db.relationship('User', back_populates='apps')
    package = db.relationship('Package', back_populates='apps')
    domains = db.relationship('Domain', back_populates='app', cascade='all, delete-orphan')


class SystemStat(db.Model):
    __tablename__ = 'system_stats'
    id = db.Column(db.String, primary_key=True)
    total_ram = db.Column(db.Integer, nullable=False)
    total_disk = db.Column(db.Integer, nullable=False)
    used_ram = db.Column(db.Integer, default=0)
    used_disk = db.Column(db.Integer, default=0)
    cpu_usage = db.Column(db.Float, default=0.0)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class Domain(db.Model):
    __tablename__ = 'domains'
    id = db.Column(db.String, primary_key=True)
    hostname = db.Column(db.String, unique=True, nullable=False, index=True)
    type = db.Column(db.String, default='RAILWAY')  # RAILWAY | CUSTOM
    app_id = db.Column(db.String, db.ForeignKey('apps.id'), nullable=True)
    status = db.Column(db.String, default='ACTIVE')
    ssl_status = db.Column(db.String, default='ACTIVE')
    is_primary = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    app = db.relationship('App', back_populates='domains')


# ============================================================
# Session tokens (in-memory; survives across requests in the same process)
# ============================================================
_sessions = {}
SESSION_DURATION = timedelta(days=7)


def create_session(user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    _sessions[token] = {'user_id': user_id, 'expires': datetime.utcnow() + SESSION_DURATION}
    return token


def get_user_from_session(token: str):
    if not token:
        return None
    session = _sessions.get(token)
    if not session:
        return None
    if datetime.utcnow() > session['expires']:
        _sessions.pop(token, None)
        return None
    return User.query.get(session['user_id'])


def destroy_session(token: str):
    _sessions.pop(token, None)


# ============================================================
# Seed initial data (idempotent — only runs if DB is empty)
# ============================================================
def _gen_id():
    return secrets.token_hex(12)


def seed_data():
    """Create default packages, owner account, and system stats if missing."""
    if User.query.filter_by(role='OWNER').first():
        return  # already seeded

    packages_data = [
        ('FREE', 'Free Package', 512, 1024, 25, 2, False, 0.0, 'slate'),
        ('PRO', 'Pro Package', 2048, 5120, 50, 10, False, 9.99, 'emerald'),
        ('BUSINESS', 'Business Package', 8192, 20480, 75, 50, False, 29.99, 'amber'),
        ('GOD', 'GOD Package', 999999, 999999, 100, 999999, True, 99.99, 'fuchsia'),
    ]

    package_ids = {}
    for name, display, ram, disk, cpu, app_limit, unl, price, color in packages_data:
        pkg = Package(
            id=_gen_id(),
            name=name,
            display_name=display,
            ram_limit=ram,
            disk_limit=disk,
            cpu_limit=cpu,
            app_limit=app_limit,
            is_unlimited=unl,
            price=price,
            color=color,
        )
        db.session.add(pkg)
        package_ids[name] = pkg.id

    # Owner account
    owner = User(
        id=_gen_id(),
        username='mkj555m',
        password=hash_password('@ROblox2011'),
        role='OWNER',
        package_id=package_ids['GOD'],
        status='ACTIVE',
    )
    db.session.add(owner)

    # System stats (assume 32GB RAM, 500GB disk)
    stat = SystemStat(
        id=_gen_id(),
        total_ram=32768,
        total_disk=512000,
        used_ram=2048,
        used_disk=51200,
        cpu_usage=12.5,
    )
    db.session.add(stat)
    db.session.commit()
    print('[maxmod] Seeded initial data (owner: mkj555m, 4 packages, system stats)')
