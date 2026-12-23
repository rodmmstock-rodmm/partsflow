import os
from pathlib import Path

import dj_database_url

BASE_DIR = Path(__file__).resolve().parent.parent

DEBUG = os.getenv("DEBUG", "1") == "1"
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", "dev-only-change-me")


def env_list(name):
    return [x.strip() for x in os.getenv(name, "").split(",") if x.strip()]


def env_int(name, default):
    try:
        return int(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


ALLOWED_HOSTS = env_list("ALLOWED_HOSTS")

railway_hostname = os.getenv("RAILWAY_PUBLIC_DOMAIN", "").strip()
if railway_hostname and railway_hostname not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(railway_hostname)

if DEBUG and not ALLOWED_HOSTS:
    ALLOWED_HOSTS = ["localhost", "127.0.0.1", ".app.github.dev"]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "core",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "DIRS": [BASE_DIR / "templates"],
    "APP_DIRS": True,
    "OPTIONS": {
        "context_processors": [
            "django.template.context_processors.request",
            "django.contrib.auth.context_processors.auth",
            "django.contrib.messages.context_processors.messages",
        ]
    },
}]
WSGI_APPLICATION = "config.wsgi.application"

# Reuse Django database connections briefly on the long-running Render API.
# Supabase is connected through the Session-mode pooler; setting this to 0
# remains available for serverless deployments or connection troubleshooting.
DB_CONN_MAX_AGE = max(0, env_int("DB_CONN_MAX_AGE", 60))

LOCAL_DB_PATH = os.getenv("PARTSFLOW_LOCAL_DB", "").strip()
if LOCAL_DB_PATH:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": LOCAL_DB_PATH,
        }
    }
else:
    DATABASES = {
        "default": dj_database_url.config(
            default=os.getenv("DATABASE_URL", "sqlite:///db.sqlite3"),
            conn_max_age=DB_CONN_MAX_AGE,
            conn_health_checks=True,
        )
    }

LANGUAGE_CODE = "en-us"
TIME_ZONE = "Asia/Bangkok"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage",
    }
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

CORS_ALLOWED_ORIGINS = env_list("CORS_ALLOWED_ORIGINS")
CSRF_TRUSTED_ORIGINS = env_list("CSRF_TRUSTED_ORIGINS")

# Vercel is the production frontend; Render serves the API only.
PRODUCTION_FRONTEND_ORIGINS = [
    "https://rodmmstock-rodmm-partsflow.vercel.app",
]
for origin in PRODUCTION_FRONTEND_ORIGINS:
    if origin not in CORS_ALLOWED_ORIGINS:
        CORS_ALLOWED_ORIGINS.append(origin)
    if origin not in CSRF_TRUSTED_ORIGINS:
        CSRF_TRUSTED_ORIGINS.append(origin)

# Permit Vercel Preview deployments for this project only, so PR previews can
# reach the Render API without opening CORS to arbitrary *.vercel.app hosts.
CORS_ALLOWED_ORIGIN_REGEXES = [
    r"^https://rodmmstock-rodmm-partsfl(?:o|ow)(?:-git-[a-z0-9-]+)?(?:-[a-z0-9]{6,})?-rodmmstock-rodmms-projects\.vercel\.app$",
    # Allow only this app's Cloudflare Workers preview/production hostname family.
    r"^https://(?:[a-z0-9-]+-)?partsflow\.rodmmstock\.workers\.dev$",
]

CORS_ALLOW_ALL_ORIGINS = DEBUG and not CORS_ALLOWED_ORIGINS

REST_FRAMEWORK = {
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticatedOrReadOnly"
    ],
    "DEFAULT_PAGINATION_CLASS": "core.pagination.StandardPageNumberPagination",
    "PAGE_SIZE": 50,
}

# A single Render instance uses the in-process cache without any extra cost.
# If REDIS_URL is configured later (for multi-instance deployments), Django
# automatically switches to the shared Redis cache.
REDIS_URL = os.getenv("REDIS_URL", "").strip()
if REDIS_URL:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": REDIS_URL,
            "TIMEOUT": 300,
        }
    }
else:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "partsflow-local-cache-v1",
            "TIMEOUT": 300,
        }
    }

OPTIONS_CACHE_TTL = max(60, env_int("OPTIONS_CACHE_TTL", 600))

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
USE_X_FORWARDED_HOST = True

SESSION_COOKIE_SECURE = not DEBUG
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_PATH = "/"
SESSION_COOKIE_DOMAIN = None
CSRF_COOKIE_SECURE = not DEBUG

if not DEBUG:
    SECURE_SSL_REDIRECT = True
    SECURE_HSTS_SECONDS = 3600
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_CONTENT_TYPE_NOSNIFF = True
    X_FRAME_OPTIONS = "DENY"
