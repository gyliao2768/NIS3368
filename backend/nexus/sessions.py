"""Django sessions with only SHA-256(session key) stored in SQLite."""
import hashlib
from django.contrib.sessions.backends.base import SessionBase, CreateError, UpdateError
from django.db import IntegrityError
from django.utils import timezone
from .models import SessionRecord


class SessionStore(SessionBase):
    @staticmethod
    def digest(key):
        return hashlib.sha256(key.encode()).hexdigest()

    def load(self):
        row = SessionRecord.objects.filter(digest=self.digest(self.session_key), expires_at__gt=timezone.now()).first()
        if row:
            return self.decode(row.data)
        self._session_key = None
        return {}

    def exists(self, session_key):
        return SessionRecord.objects.filter(digest=self.digest(session_key)).exists()

    def create(self):
        while True:
            self._session_key = self._get_new_session_key()
            try:
                self.save(must_create=True)
            except CreateError:
                continue
            self.modified = True
            return

    def save(self, must_create=False):
        if self.session_key is None:
            return self.create()
        data = self._get_session(no_load=must_create)
        values = {'data': self.encode(data), 'expires_at': self.get_expiry_date()}
        try:
            if must_create:
                SessionRecord.objects.create(digest=self.digest(self.session_key), **values)
            elif not SessionRecord.objects.filter(digest=self.digest(self.session_key)).update(**values):
                raise UpdateError
        except IntegrityError as exc:
            if must_create:
                raise CreateError from exc
            raise

    def delete(self, session_key=None):
        key = session_key or self.session_key
        if key:
            SessionRecord.objects.filter(digest=self.digest(key)).delete()

    @classmethod
    def clear_expired(cls):
        SessionRecord.objects.filter(expires_at__lte=timezone.now()).delete()
