import os
from decimal import Decimal
from pathlib import Path
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent
DEBUG = os.getenv('DJANGO_DEBUG', 'false').lower() == 'true'
SECRET_KEY = os.getenv('DJANGO_SECRET_KEY', '')
if not SECRET_KEY:
    raise ImproperlyConfigured('Set DJANGO_SECRET_KEY in the environment (including local development).')
ALLOWED_HOSTS = os.getenv('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1,[::1]').split(',')
INSTALLED_APPS = ['django.contrib.auth', 'django.contrib.contenttypes', 'django.contrib.sessions', 'nexus.apps.NexusConfig']
MIDDLEWARE = [
    'nexus.middleware.EnvelopeMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]
ROOT_URLCONF = 'config.urls'
WSGI_APPLICATION = 'config.wsgi.application'
ASGI_APPLICATION = 'config.asgi.application'
DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': (os.getenv('DATABASE_PATH') or str(BASE_DIR / 'db.sqlite3')), 'OPTIONS': {'timeout': 20, 'transaction_mode': 'IMMEDIATE'}}}
AUTH_USER_MODEL = 'nexus.User'
AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator', 'OPTIONS': {'min_length': 10}},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
USE_TZ = True
TIME_ZONE = 'UTC'
SESSION_ENGINE = 'nexus.sessions'
SESSION_COOKIE_NAME = 'nexus_session'
SESSION_COOKIE_AGE = 8 * 60 * 60
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SECURE = not DEBUG
SESSION_COOKIE_SAMESITE = 'Lax'
CSRF_USE_SESSIONS = True
CSRF_HEADER_NAME = 'HTTP_X_CSRF_TOKEN'
CSRF_COOKIE_SECURE = not DEBUG
CSRF_FAILURE_VIEW = 'nexus.http.csrf_failure'
DATA_UPLOAD_MAX_MEMORY_SIZE = 1024 * 1024
SECURE_SSL_REDIRECT = not DEBUG
SECURE_HSTS_SECONDS = 31536000 if not DEBUG else 0
SECURE_HSTS_INCLUDE_SUBDOMAINS = not DEBUG
SECURE_HSTS_PRELOAD = not DEBUG
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = 'same-origin'
X_FRAME_OPTIONS = 'DENY'
# Enable only behind a trusted reverse proxy that overwrites this header.
if os.getenv('TRUST_PROXY', 'false') == 'true':
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
AI_PROVIDER = os.getenv('AI_PROVIDER', 'disabled')
LLM_BASE_URL = os.getenv('LLM_BASE_URL', 'https://api.openai.com/v1').rstrip('/')
LLM_API_KEY = os.getenv('LLM_API_KEY', '')
LLM_MODEL = os.getenv('LLM_MODEL', 'gpt-4.1-mini')
AI_HTTP_PROXY = (os.getenv('HTTPS_PROXY') or os.getenv('https_proxy')) if os.getenv('AI_HTTP_PROXY') == 'environment' else (os.getenv('AI_HTTP_PROXY') or None)
SEARCH_API_KEY = os.getenv('SEARCH_API_KEY', '')
SOURCE_ALLOWED_HOSTS = tuple(x.strip().lower() for x in os.getenv('SOURCE_ALLOWED_HOSTS', 'en.wikipedia.org,www.nature.com,science.nasa.gov,www.energy.gov,www.iaea.org').split(',') if x.strip())
AI_TIMEOUT = int(os.getenv('AI_TIMEOUT', '30'))
AI_MAX_OUTPUT_TOKENS = int(os.getenv('AI_MAX_OUTPUT_TOKENS', '6000'))
AI_DAILY_CALLS = int(os.getenv('AI_DAILY_CALLS', '20'))
AI_GLOBAL_DAILY_BUDGET = Decimal(os.getenv('AI_GLOBAL_DAILY_BUDGET', '10'))
AI_CALL_RESERVATION = Decimal(os.getenv('AI_CALL_RESERVATION', '0.10'))
AI_MAX_CONCURRENT = int(os.getenv('AI_MAX_CONCURRENT', '2'))
JOB_WORKER_THREADS = int(os.getenv('JOB_WORKER_THREADS', '4'))
SEARCH_MAX_CONCURRENT = int(os.getenv('SEARCH_MAX_CONCURRENT', '4'))
LLM_MAX_CONCURRENT = int(os.getenv('LLM_MAX_CONCURRENT', '1'))
if min(SEARCH_MAX_CONCURRENT, LLM_MAX_CONCURRENT) < 1:
    raise ImproperlyConfigured('Search and LLM concurrency must be positive')
AI_REFRESH_TOPICS = tuple(os.getenv('AI_REFRESH_TOPICS', '可控核聚变,人工智能,量子计算,空间探索,机器人,新能源').split(','))[:12]
CATEGORIES = [{'id': 'science', 'label': '科学'}, {'id': 'technology', 'label': '科技'}, {'id': 'energy', 'label': '能源'}, {'id': 'space', 'label': '航天'}]
AUDIT_SIGNING_KEY = (os.getenv('AUDIT_SIGNING_KEY') or SECRET_KEY)
APP_RATE_LIMIT = int(os.getenv('APP_RATE_LIMIT', '120'))
LOGIN_RATE_LIMIT = int(os.getenv('LOGIN_RATE_LIMIT', '10'))
REGISTER_RATE_LIMIT = int(os.getenv('REGISTER_RATE_LIMIT', '5'))
MAX_PENDING_REGISTRATIONS = int(os.getenv('MAX_PENDING_REGISTRATIONS', '100'))
PUBLICATION_RATE_LIMIT = int(os.getenv('PUBLICATION_RATE_LIMIT', '5'))
SUBMISSION_RATE_LIMIT = int(os.getenv('SUBMISSION_RATE_LIMIT', str(PUBLICATION_RATE_LIMIT)))
MAX_SUBMISSIONS = int(os.getenv('MAX_SUBMISSIONS', '200'))
FORK_RATE_LIMIT = int(os.getenv('FORK_RATE_LIMIT', '10'))
MAX_PUBLICATION_REVISIONS = int(os.getenv('MAX_PUBLICATION_REVISIONS', '200'))
MAX_PRIVATE_GRAPHS = int(os.getenv('MAX_PRIVATE_GRAPHS', '200'))
JOB_TIMEOUT_SECONDS = int(os.getenv('JOB_TIMEOUT_SECONDS', '900'))
LOGGING = {'version': 1, 'disable_existing_loggers': False, 'handlers': {'console': {'class': 'logging.StreamHandler'}}, 'root': {'handlers': ['console'], 'level': 'WARNING'}}
