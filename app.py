"""
Maxmod Panel - Flask Application Entry Point
Professional Node.js Hosting Panel (Python edition)
Listens on port 8080 (Railway default).
"""
import os
import secrets
import random
from flask import Flask, request, jsonify, render_template, redirect, url_for, make_response, g
from db import db, init_db, User, Package, App, SystemStat, Domain
from db import hash_password, verify_password, create_session, get_user_from_session, destroy_session
from i18n import get_translations, t as translate

# ============================================================
# Flask app configuration
# ============================================================
app = Flask(__name__, template_folder='templates', static_folder='static')
app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY', secrets.token_hex(32))
app.config['JSON_SORT_KEYS'] = False

# Initialize database (auto-creates tables + seeds data)
init_db(app)


# ============================================================
# Helpers
# ============================================================
def get_locale():
    # 1. Cookie
    locale = request.cookies.get('locale')
    if locale in ('ar', 'en'):
        return locale
    # 2. Header
    accept = request.headers.get('Accept-Language', '')
    if accept.lower().startswith('ar'):
        return 'ar'
    return 'en'


def get_current_user():
    token = request.cookies.get('session')
    if not token:
        # Also accept Authorization header (for API clients)
        auth = request.headers.get('Authorization', '')
        if auth.startswith('Bearer '):
            token = auth[7:]
    return get_user_from_session(token)


def require_auth():
    """Returns the current user or raises 401."""
    user = get_current_user()
    if not user:
        return None
    return user


def require_owner():
    user = get_current_user()
    if not user or user.role != 'OWNER':
        return None
    return user


@app.before_request
def inject_globals():
    g.locale = get_locale()
    g.translations = get_translations(g.locale)
    g.user = get_current_user()


@app.context_processor
def inject_user_json():
    """Make user_json + user_package_json available in all templates."""
    import json
    user = getattr(g, 'user', None)
    package_json = 'null'
    if user and user.package:
        package_json = json.dumps(serialize_package(user.package))
    return {
        'user_json': json.dumps(serialize_user(user) if user else None),
        'user_package_json': package_json,
    }


def tt(key):
    """Translate helper for templates."""
    return translate(g.locale, key)


def format_size(mb):
    """Format MB as human-readable string."""
    if mb is None or mb == 999999:
        return '∞'
    if mb >= 1024:
        return f"{mb / 1024:.1f} GB"
    return f"{mb} MB"


# Add template globals
app.jinja_env.globals.update(
    get_translations=get_translations,
    format_size=format_size,
)


# ============================================================
# Page routes (HTML)
# ============================================================
@app.route('/')
def index():
    if not g.user:
        return render_template('login.html')
    return render_template('dashboard.html', active_view='overview')


@app.route('/dashboard')
@app.route('/dashboard/<view>')
def dashboard_view(view='overview'):
    if not g.user:
        return redirect('/')
    valid_views = ['overview', 'users', 'packages', 'apps', 'domains', 'stats', 'settings']
    if view not in valid_views:
        view = 'overview'
    return render_template('dashboard.html', active_view=view)


# ============================================================
# API: AUTH
# ============================================================
@app.route('/api/auth', methods=['POST'])
def api_login():
    try:
        data = request.get_json(force=True)
        username = (data.get('username') or '').strip()
        password = data.get('password') or ''

        if not username or not password:
            return jsonify({'error': 'username_and_password_required'}), 400

        user = User.query.filter_by(username=username).first()
        if not user or not verify_password(password, user.password):
            return jsonify({'error': 'invalid_credentials'}), 401

        if user.status == 'SUSPENDED':
            return jsonify({'error': 'account_suspended'}), 403

        token = create_session(user.id)
        resp = make_response(jsonify({
            'user': serialize_user(user)
        }))
        resp.set_cookie('session', token, httponly=True, secure=False, samesite='Lax', max_age=60*60*24*7)
        return resp
    except Exception as e:
        print(f'[login error] {e}')
        return jsonify({'error': 'server_error', 'message': str(e)}), 500


@app.route('/api/auth', methods=['GET'])
def api_me():
    try:
        user = get_current_user()
        if not user:
            return jsonify({'user': None})
        return jsonify({'user': serialize_user(user)})
    except Exception as e:
        print(f'[me error] {e}')
        return jsonify({'user': None})


@app.route('/api/logout', methods=['POST'])
def api_logout():
    token = request.cookies.get('session')
    if token:
        destroy_session(token)
    resp = make_response(jsonify({'ok': True}))
    resp.delete_cookie('session')
    return resp


@app.route('/api/locale', methods=['POST'])
def api_set_locale():
    data = request.get_json(force=True) or {}
    locale = data.get('locale')
    if locale not in ('ar', 'en'):
        return jsonify({'error': 'invalid_locale'}), 400
    resp = make_response(jsonify({'ok': True, 'locale': locale}))
    resp.set_cookie('locale', locale, max_age=60*60*24*365, samesite='Lax')
    return resp


# ============================================================
# API: USERS (owner only)
# ============================================================
@app.route('/api/users', methods=['GET'])
def api_list_users():
    user = require_owner()
    if not user:
        return jsonify({'error': 'forbidden'}), 403
    users = User.query.order_by(User.created_at.desc()).all()
    return jsonify({'users': [serialize_user(u) for u in users]})


@app.route('/api/users', methods=['POST'])
def api_create_user():
    owner = require_owner()
    if not owner:
        return jsonify({'error': 'forbidden'}), 403
    try:
        data = request.get_json(force=True)
        username = (data.get('username') or '').strip()
        password = data.get('password') or ''
        package_name = data.get('package') or 'FREE'
        role = data.get('role') or 'USER'

        if not username or not password:
            return jsonify({'error': 'username_and_password_required'}), 400

        if User.query.filter_by(username=username).first():
            return jsonify({'error': 'username_exists'}), 409

        pkg = Package.query.filter_by(name=package_name).first()
        if not pkg:
            return jsonify({'error': 'invalid_package'}), 400

        new_user = User(
            id=secrets.token_hex(12),
            username=username,
            password=hash_password(password),
            role=role,
            package_id=pkg.id,
            status='ACTIVE',
        )
        db.session.add(new_user)
        db.session.commit()
        return jsonify({'user': serialize_user(new_user)}), 201
    except Exception as e:
        print(f'[create user error] {e}')
        return jsonify({'error': 'server_error', 'message': str(e)}), 500


@app.route('/api/users/<user_id>', methods=['PATCH'])
def api_update_user(user_id):
    owner = require_owner()
    if not owner:
        return jsonify({'error': 'forbidden'}), 403
    try:
        target = User.query.get(user_id)
        if not target:
            return jsonify({'error': 'not_found'}), 404
        data = request.get_json(force=True)

        if 'password' in data and data['password']:
            target.password = hash_password(data['password'])
        if 'package' in data:
            pkg = Package.query.filter_by(name=data['package']).first()
            if pkg:
                target.package_id = pkg.id
        if 'role' in data:
            target.role = data['role']
        if 'status' in data:
            target.status = data['status']
        if 'username' in data:
            new_username = data['username'].strip()
            if new_username and new_username != target.username:
                if User.query.filter_by(username=new_username).first():
                    return jsonify({'error': 'username_exists'}), 409
                target.username = new_username

        db.session.commit()
        return jsonify({'user': serialize_user(target)})
    except Exception as e:
        print(f'[update user error] {e}')
        return jsonify({'error': 'server_error', 'message': str(e)}), 500


@app.route('/api/users/<user_id>', methods=['DELETE'])
def api_delete_user(user_id):
    owner = require_owner()
    if not owner:
        return jsonify({'error': 'forbidden'}), 403
    try:
        target = User.query.get(user_id)
        if not target:
            return jsonify({'error': 'not_found'}), 404
        if target.role == 'OWNER':
            return jsonify({'error': 'cannot_delete_owner'}), 400
        db.session.delete(target)
        db.session.commit()
        return jsonify({'ok': True})
    except Exception as e:
        print(f'[delete user error] {e}')
        return jsonify({'error': 'server_error', 'message': str(e)}), 500


# ============================================================
# API: PACKAGES
# ============================================================
@app.route('/api/packages', methods=['GET'])
def api_list_packages():
    pkgs = Package.query.order_by(Package.price.asc()).all()
    return jsonify({'packages': [serialize_package(p) for p in pkgs]})


# ============================================================
# API: APPS
# ============================================================
@app.route('/api/apps', methods=['GET'])
def api_list_apps():
    user = require_auth()
    if not user:
        return jsonify({'error': 'unauthorized'}), 401

    if user.role == 'OWNER':
        apps = App.query.order_by(App.created_at.desc()).all()
    else:
        apps = App.query.filter_by(user_id=user.id).order_by(App.created_at.desc()).all()

    return jsonify({'apps': [serialize_app(a) for a in apps]})


@app.route('/api/apps', methods=['POST'])
def api_create_app():
    user = require_auth()
    if not user:
        return jsonify({'error': 'unauthorized'}), 401
    try:
        data = request.get_json(force=True)
        name = (data.get('name') or '').strip()
        node_version = data.get('nodeVersion') or '22.x'
        repo_url = data.get('repoUrl')

        if not name:
            return jsonify({'error': 'name_required'}), 400

        # Enforce package limits
        if not user.package:
            return jsonify({'error': 'no_package'}), 400
        pkg = user.package

        if not pkg.is_unlimited:
            user_apps_count = App.query.filter_by(user_id=user.id).count()
            if user_apps_count >= pkg.app_limit:
                return jsonify({'error': 'app_limit_reached'}), 403

        # Assign a random port between 3000-3999
        port = random.randint(3000, 3999)

        new_app = App(
            id=secrets.token_hex(12),
            name=name,
            user_id=user.id,
            package_id=pkg.id,
            status='STOPPED',
            port=port,
            node_version=node_version,
            repo_url=repo_url,
        )
        db.session.add(new_app)
        db.session.commit()
        return jsonify({'app': serialize_app(new_app)}), 201
    except Exception as e:
        print(f'[create app error] {e}')
        return jsonify({'error': 'server_error', 'message': str(e)}), 500


@app.route('/api/apps/<app_id>', methods=['PATCH'])
def api_update_app(app_id):
    user = require_auth()
    if not user:
        return jsonify({'error': 'unauthorized'}), 401
    try:
        app_obj = App.query.get(app_id)
        if not app_obj:
            return jsonify({'error': 'not_found'}), 404
        if app_obj.user_id != user.id and user.role != 'OWNER':
            return jsonify({'error': 'forbidden'}), 403

        data = request.get_json(force=True)
        action = data.get('action')

        if action == 'start':
            app_obj.status = 'RUNNING'
            app_obj.ram_used = random.randint(50, 200)
            app_obj.disk_used = random.randint(50, 500)
            app_obj.cpu_used = round(random.uniform(1.0, 15.0), 1)
        elif action == 'stop':
            app_obj.status = 'STOPPED'
            app_obj.ram_used = 0
            app_obj.cpu_used = 0
        elif action == 'restart':
            app_obj.status = 'RUNNING'
            app_obj.ram_used = random.randint(50, 200)
            app_obj.cpu_used = round(random.uniform(1.0, 15.0), 1)
        elif 'name' in data:
            app_obj.name = data['name'].strip()
        elif 'nodeVersion' in data:
            app_obj.node_version = data['nodeVersion']

        db.session.commit()
        return jsonify({'app': serialize_app(app_obj)})
    except Exception as e:
        print(f'[update app error] {e}')
        return jsonify({'error': 'server_error', 'message': str(e)}), 500


@app.route('/api/apps/<app_id>', methods=['DELETE'])
def api_delete_app(app_id):
    user = require_auth()
    if not user:
        return jsonify({'error': 'unauthorized'}), 401
    try:
        app_obj = App.query.get(app_id)
        if not app_obj:
            return jsonify({'error': 'not_found'}), 404
        if app_obj.user_id != user.id and user.role != 'OWNER':
            return jsonify({'error': 'forbidden'}), 403
        db.session.delete(app_obj)
        db.session.commit()
        return jsonify({'ok': True})
    except Exception as e:
        print(f'[delete app error] {e}')
        return jsonify({'error': 'server_error', 'message': str(e)}), 500


# ============================================================
# API: DOMAINS
# ============================================================
@app.route('/api/domains', methods=['GET'])
def api_list_domains():
    user = require_auth()
    if not user:
        return jsonify({'error': 'unauthorized'}), 401

    if user.role == 'OWNER':
        domains = Domain.query.order_by(Domain.created_at.desc()).all()
    else:
        # User sees domains linked to their apps + main panel domains
        user_app_ids = [a.id for a in App.query.filter_by(user_id=user.id).all()]
        domains = Domain.query.filter(
            (Domain.app_id.in_(user_app_ids)) | (Domain.app_id.is_(None))
        ).order_by(Domain.created_at.desc()).all()

    return jsonify({'domains': [serialize_domain(d) for d in domains]})


@app.route('/api/domains', methods=['POST'])
def api_create_domain():
    user = require_auth()
    if not user:
        return jsonify({'error': 'unauthorized'}), 401
    try:
        data = request.get_json(force=True)
        dtype = data.get('type') or 'RAILWAY'
        hostname = (data.get('hostname') or '').strip().lower()
        app_id = data.get('appId')
        is_primary = bool(data.get('isPrimary'))

        if dtype == 'RAAILWAY':
            dtype = 'RAILWAY'

        if dtype == 'RAILWAY':
            # Auto-generate *.up.railway.app style hostname from app name
            app_obj = App.query.get(app_id) if app_id else None
            base = (app_obj.name if app_obj else 'maxmod').lower()
            base = ''.join(c if c.isalnum() else '-' for c in base).strip('-') or 'app'
            suffix = secrets.token_hex(3)
            hostname = f"{base}-{suffix}.up.railway.app"
        elif not hostname:
            return jsonify({'error': 'hostname_required'}), 400

        if Domain.query.filter_by(hostname=hostname).first():
            return jsonify({'error': 'hostname_exists'}), 409

        # Verify app ownership if app_id provided
        if app_id:
            app_obj = App.query.get(app_id)
            if not app_obj:
                return jsonify({'error': 'app_not_found'}), 404
            if app_obj.user_id != user.id and user.role != 'OWNER':
                return jsonify({'error': 'forbidden'}), 403

        # If marking as primary, unset previous primary
        if is_primary:
            Domain.query.filter_by(is_primary=True).update({'is_primary': False})

        domain = Domain(
            id=secrets.token_hex(12),
            hostname=hostname,
            type=dtype,
            app_id=app_id,
            status='ACTIVE',
            ssl_status='ACTIVE',
            is_primary=is_primary,
        )
        db.session.add(domain)
        db.session.commit()
        return jsonify({'domain': serialize_domain(domain)}), 201
    except Exception as e:
        print(f'[create domain error] {e}')
        return jsonify({'error': 'server_error', 'message': str(e)}), 500


@app.route('/api/domains/<domain_id>', methods=['PATCH'])
def api_update_domain(domain_id):
    user = require_auth()
    if not user:
        return jsonify({'error': 'unauthorized'}), 401
    try:
        domain = Domain.query.get(domain_id)
        if not domain:
            return jsonify({'error': 'not_found'}), 404

        data = request.get_json(force=True)
        if data.get('isPrimary'):
            Domain.query.filter_by(is_primary=True).update({'is_primary': False})
            domain.is_primary = True
        if 'status' in data:
            domain.status = data['status']
        if 'sslStatus' in data:
            domain.ssl_status = data['sslStatus']

        db.session.commit()
        return jsonify({'domain': serialize_domain(domain)})
    except Exception as e:
        print(f'[update domain error] {e}')
        return jsonify({'error': 'server_error', 'message': str(e)}), 500


@app.route('/api/domains/<domain_id>', methods=['DELETE'])
def api_delete_domain(domain_id):
    user = require_auth()
    if not user:
        return jsonify({'error': 'unauthorized'}), 401
    try:
        domain = Domain.query.get(domain_id)
        if not domain:
            return jsonify({'error': 'not_found'}), 404
        db.session.delete(domain)
        db.session.commit()
        return jsonify({'ok': True})
    except Exception as e:
        print(f'[delete domain error] {e}')
        return jsonify({'error': 'server_error', 'message': str(e)}), 500


# ============================================================
# API: STATS
# ============================================================
@app.route('/api/stats', methods=['GET'])
def api_stats():
    user = require_auth()
    if not user:
        return jsonify({'error': 'unauthorized'}), 401

    stat = SystemStat.query.first()
    if not stat:
        stat = SystemStat(
            id=secrets.token_hex(12),
            total_ram=32768,
            total_disk=512000,
            used_ram=2048,
            used_disk=51200,
            cpu_usage=12.5,
        )
        db.session.add(stat)
        db.session.commit()

    if user.role == 'OWNER':
        # Aggregate platform usage
        total_users = User.query.count()
        total_apps = App.query.count()
        active_apps = App.query.filter_by(status='RUNNING').count()

        # Sum of all running apps' usage
        from sqlalchemy import func as sqlfunc
        used_ram = db.session.query(sqlfunc.coalesce(sqlfunc.sum(App.ram_used), 0)).filter(App.status == 'RUNNING').scalar() or 0
        used_disk = db.session.query(sqlfunc.coalesce(sqlfunc.sum(App.disk_used), 0)).scalar() or 0

        # Update system stats
        stat.used_ram = int(used_ram) + 2048  # base system usage
        stat.used_disk = int(used_disk) + 51200
        db.session.commit()

        # User's own usage
        my_apps = App.query.filter_by(user_id=user.id).all()
        my_ram = sum(a.ram_used for a in my_apps)
        my_disk = sum(a.disk_used for a in my_apps)

        return jsonify({
            'platform': {
                'totalUsers': total_users,
                'totalApps': total_apps,
                'activeApps': active_apps,
                'totalRam': stat.total_ram,
                'totalDisk': stat.total_disk,
                'usedRam': stat.used_ram,
                'usedDisk': stat.used_disk,
                'cpuUsage': stat.cpu_usage,
            },
            'user': {
                'ramUsed': my_ram,
                'diskUsed': my_disk,
                'appsCount': len(my_apps),
            }
        })
    else:
        # Regular user
        my_apps = App.query.filter_by(user_id=user.id).all()
        my_ram = sum(a.ram_used for a in my_apps)
        my_disk = sum(a.disk_used for a in my_apps)
        pkg = user.package

        return jsonify({
            'user': {
                'ramUsed': my_ram,
                'diskUsed': my_disk,
                'appsCount': len(my_apps),
                'ramLimit': pkg.ram_limit if not pkg.is_unlimited else None,
                'diskLimit': pkg.disk_limit if not pkg.is_unlimited else None,
                'cpuLimit': pkg.cpu_limit if not pkg.is_unlimited else None,
                'appLimit': pkg.app_limit if not pkg.is_unlimited else None,
                'isUnlimited': pkg.is_unlimited,
            }
        })


@app.route('/api/health', methods=['GET'])
def api_health():
    """Healthcheck endpoint for Railway."""
    return jsonify({
        'status': 'ok',
        'service': 'maxmod-panel',
        'language': 'python',
        'database': app.config.get('MAXMOD_DB_PATH', 'unknown'),
    })


# ============================================================
# Serializers
# ============================================================
def serialize_user(u):
    return {
        'id': u.id,
        'username': u.username,
        'role': u.role,
        'status': u.status,
        'package': serialize_package(u.package) if u.package else None,
        'createdAt': u.created_at.isoformat() if u.created_at else None,
    }


def serialize_package(p):
    return {
        'id': p.id,
        'name': p.name,
        'displayName': p.display_name,
        'ramLimit': p.ram_limit,
        'diskLimit': p.disk_limit,
        'cpuLimit': p.cpu_limit,
        'appLimit': p.app_limit,
        'isUnlimited': p.is_unlimited,
        'price': p.price,
        'color': p.color,
    }


def serialize_app(a):
    return {
        'id': a.id,
        'name': a.name,
        'status': a.status,
        'port': a.port,
        'ramUsed': a.ram_used,
        'diskUsed': a.disk_used,
        'cpuUsed': a.cpu_used,
        'nodeVersion': a.node_version,
        'repoUrl': a.repo_url,
        'userId': a.user_id,
        'userName': a.user.username if a.user else None,
        'package': serialize_package(a.package) if a.package else None,
        'createdAt': a.created_at.isoformat() if a.created_at else None,
    }


def serialize_domain(d):
    return {
        'id': d.id,
        'hostname': d.hostname,
        'type': d.type,
        'appId': d.app_id,
        'appName': d.app.name if d.app else None,
        'status': d.status,
        'sslStatus': d.ssl_status,
        'isPrimary': d.is_primary,
        'createdAt': d.created_at.isoformat() if d.created_at else None,
    }


# ============================================================
# Run server
# ============================================================
if __name__ == '__main__':
    port = int(os.environ.get('PORT', 8080))
    host = os.environ.get('HOSTNAME', '0.0.0.0')
    print(f"[maxmod] Starting on {host}:{port}")
    app.run(host=host, port=port, debug=False)
