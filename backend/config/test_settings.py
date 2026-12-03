from .settings import *
ALLOWED_HOSTS = ['testserver', 'localhost', '127.0.0.1']
SECURE_SSL_REDIRECT = False
SESSION_COOKIE_SECURE = False
DATABASES['default']['NAME'] = ':memory:'
PASSWORD_HASHERS = ['django.contrib.auth.hashers.MD5PasswordHasher']
