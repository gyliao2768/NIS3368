"""Allowlisted, DNS-pinned HTTPS collection with redirect-by-redirect validation."""
import http.client
import ipaddress
import socket
import ssl
from html import unescape
from urllib.parse import urlsplit, urljoin, urlunsplit, parse_qsl, urlencode
import re
from django.conf import settings
from ..http import APIError
from ..schemas import safe_url


def normalize_url(value):
    safe_url(value)
    u = urlsplit(value)
    query = [(k, v) for k, v in parse_qsl(u.query, keep_blank_values=True) if not k.lower().startswith('utm_') and k.lower() not in ('fbclid', 'gclid')]
    host = u.hostname.lower()
    if ':' in host:
        host = '[' + host + ']'
    port = u.port
    netloc = host + (f':{port}' if port and port != (443 if u.scheme == 'https' else 80) else '')
    return urlunsplit((u.scheme.lower(), netloc, u.path or '/', urlencode(sorted(query)), ''))


def validate_target(url):
    try:
        safe_url(url, https_only=True)
        parsed = urlsplit(url)
        host = parsed.hostname.encode('idna').decode('ascii').lower()
        if host not in settings.SOURCE_ALLOWED_HOSTS or parsed.port not in (None, 443):
            raise ValueError('Host not allowed')
        addresses = {x[4][0] for x in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}
        if not addresses or any(not ipaddress.ip_address(x).is_global for x in addresses):
            raise ValueError('Non-public address')
    except (ValueError, OSError, UnicodeError):
        raise APIError(422, 'SOURCE_URL_REJECTED', '采集地址不符合 HTTPS、域名或公网地址策略') from None
    return host, sorted(addresses)[0]


class PinnedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, host, ip):
        super().__init__(host, port=443, timeout=settings.AI_TIMEOUT, context=ssl.create_default_context())
        self.pinned_ip = ip

    def connect(self):
        sock = socket.create_connection((self.pinned_ip, 443), self.timeout)
        self.sock = self._context.wrap_socket(sock, server_hostname=self.host)


def fetch_text(url):
    for _ in range(4):
        host, address = validate_target(url)
        parsed = urlsplit(url)
        connection = PinnedHTTPSConnection(host, address)
        try:
            connection.request('GET', urlunsplit(('', '', parsed.path or '/', parsed.query, '')), headers={'User-Agent': 'NexusCollector/1.0', 'Accept': 'text/html,text/plain'})
            response = connection.getresponse()
            if response.status in (301, 302, 303, 307, 308):
                location = response.getheader('Location')
                if not location:
                    raise APIError(502, 'UPSTREAM_ERROR', '来源重定向无效')
                url = urljoin(url, location)
                continue
            if response.status != 200 or response.getheader('Content-Encoding', 'identity') != 'identity':
                raise APIError(502, 'UPSTREAM_ERROR', '来源暂时无法读取')
            if not response.getheader('Content-Type', '').split(';')[0].strip() in ('text/html', 'text/plain', 'application/xhtml+xml'):
                raise APIError(422, 'SOURCE_URL_REJECTED', '只允许采集文本网页')
            data = response.read(262145)
            if len(data) > 262144:
                raise APIError(502, 'UPSTREAM_ERROR', '来源页面过大')
            text = data.decode('utf-8', errors='replace')
            text = re.sub(r'<(script|style|noscript)\b[^>]*>.*?</\1>', '', text, flags=re.I | re.S)
            text = unescape(re.sub(r'<[^>]+>', ' ', text))
            return normalize_url(url), re.sub(r'\s+', ' ', text).strip()[:12000]
        except (TimeoutError, socket.timeout):
            raise APIError(504, 'UPSTREAM_TIMEOUT', '来源读取超时') from None
        except (OSError, http.client.HTTPException):
            raise APIError(502, 'UPSTREAM_ERROR', '来源读取失败') from None
        finally:
            connection.close()
    raise APIError(422, 'SOURCE_URL_REJECTED', '来源重定向次数过多')
