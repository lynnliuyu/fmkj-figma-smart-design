"""Local pure-Python fixtures for Eevee 3D Home Assistant integration tests.

Strictly isolated from any live Home Assistant instance or external network.
"""

from __future__ import annotations

import json
import sys
from collections.abc import AsyncIterator
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

INTEGRATION_ROOT = Path(__file__).resolve().parent.parent
if str(INTEGRATION_ROOT) not in sys.path:
    sys.path.insert(0, str(INTEGRATION_ROOT))


def public_dns_resolver(ip: str = "93.184.216.34"):
    """Return a deterministic fake getaddrinfo resolver mapping any host to `ip`."""

    def _resolve(host: str, port: int) -> list[tuple[Any, ...]]:
        family = 30 if ":" in ip else 2
        return [(family, 1, 6, "", (ip, port))]

    return _resolve


def make_sample_snapshot(
    *,
    project_id: str = "proj_demo_110",
    project_name: str = "110㎡ 三室两厅精装",
    bindings: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Return a valid Lane 1 (#902 / #905) / Lane 2 (#903) version=1 sync snapshot."""
    return {
        "version": 1,
        "projectId": project_id,
        "projectName": project_name,
        "updatedAt": "2027-01-02T14:00:00Z",
        "floorplan": {
            "id": project_id,
            "name": project_name,
        },
        "bindings": bindings
        if bindings is not None
        else [
            {
                "pointId": "pt_living_main",
                "entityId": "light.living_main",
                "domain": "light",
                "room": "客厅",
                "label": "客厅主灯",
            },
            {
                "pointId": "pt_living_curtain",
                "entityId": "cover.living_curtain",
                "domain": "cover",
                "room": "客厅",
                "label": "客厅电动窗帘",
            },
            {
                "pointId": "pt_living_ac",
                "entityId": "climate.living_ac",
                "domain": "climate",
                "room": "客厅",
                "label": "客厅中央空调",
            },
        ],
        "cardConfig": {
            "type": "custom:eevee-3d-card",
            "title": "Eevee 3D 全屋",
            "demandRender": True,
        },
    }


class FakeStreamReader:
    """Emulates aiohttp.StreamReader.iter_chunked() and tracks chunk reads for anti-OOM testing."""

    def __init__(self, body: bytes | None = None, *, chunks: list[bytes] | None = None) -> None:
        self._body = body
        self._chunks = chunks
        self.chunks_consumed = 0

    async def iter_chunked(self, n: int) -> AsyncIterator[bytes]:
        if self._chunks is not None:
            for ch in self._chunks:
                self.chunks_consumed += 1
                yield ch
            return
        data = self._body or b""
        for i in range(0, len(data), n):
            self.chunks_consumed += 1
            yield data[i : i + n]


class FakeResponse:
    """Async context manager emulating aiohttp.ClientResponse with streaming `.content`."""

    def __init__(
        self,
        *,
        status: int = 200,
        body: bytes | dict[str, Any] = b"{}",
        chunks: list[bytes] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        self.status = status
        if chunks is not None:
            self._body = b""
            self.content = FakeStreamReader(chunks=chunks)
        elif isinstance(body, dict):
            self._body = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.content = FakeStreamReader(body=self._body)
        else:
            self._body = body
            self.content = FakeStreamReader(body=self._body)
        self.headers = dict(headers or {})
        self.closed = False

    def close(self) -> None:
        self.closed = True

    async def __aenter__(self) -> FakeResponse:
        return self

    async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        return None

    async def read(self) -> bytes:
        return self._body


class FakeSession:
    """Programmable fake HTTP session recording every request without touching the network."""

    def __init__(self, handler: Any) -> None:
        self._handler = handler
        self.calls: list[dict[str, Any]] = []

    def get(
        self,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        allow_redirects: bool = False,
        timeout: int | float | None = None,
    ) -> FakeResponse:
        record = {
            "url": url,
            "headers": dict(headers or {}),
            "allow_redirects": allow_redirects,
            "timeout": timeout,
        }
        self.calls.append(record)
        result = self._handler(url, dict(headers or {}))
        if isinstance(result, Exception):
            raise result
        return result


class FakeLovelaceResources:
    def __init__(self, initial: list[dict[str, Any]] | None = None) -> None:
        self._items: list[dict[str, Any]] = list(initial or [])
        self._next_id = len(self._items) + 1

    def async_items(self) -> list[dict[str, Any]]:
        return list(self._items)

    async def async_create_item(self, data: dict[str, Any]) -> dict[str, Any]:
        item = {"id": f"res_{self._next_id}", **data}
        self._next_id += 1
        self._items.append(item)
        return item

    async def async_update_item(self, item_id: str, data: dict[str, Any]) -> dict[str, Any]:
        for idx, item in enumerate(self._items):
            if item["id"] == item_id:
                updated = {**item, **data}
                self._items[idx] = updated
                return updated
        raise KeyError(item_id)


class FakeHttp:
    def __init__(self) -> None:
        self.static_paths: list[dict[str, Any]] = []
        self.views: list[Any] = []

    async def async_register_static_paths(self, configs: list[Any]) -> None:
        for cfg in configs:
            if isinstance(cfg, dict):
                self.static_paths.append(cfg)
            else:
                self.static_paths.append(
                    {
                        "url_path": getattr(cfg, "url_path", ""),
                        "path": getattr(cfg, "path", ""),
                        "cache_headers": getattr(cfg, "cache_headers", False),
                    }
                )

    def register_view(self, view: Any) -> None:
        self.views.append(view)


class FakeAuth:
    def __init__(self, users: dict[str, Any] | None = None) -> None:
        self._users = dict(users or {})

    async def async_get_user(self, user_id: str) -> Any:
        return self._users.get(user_id)


class FakeServices:
    def __init__(self) -> None:
        self.handlers: dict[tuple[str, str], Any] = {}

    def async_register(self, domain: str, service: str, handler: Any, schema: Any = None) -> None:
        self.handlers[(domain, service)] = handler

    def async_remove(self, domain: str, service: str) -> None:
        self.handlers.pop((domain, service), None)

    def has_service(self, domain: str, service: str) -> bool:
        return (domain, service) in self.handlers

    async def async_call(
        self,
        domain: str,
        service: str,
        data: dict[str, Any] | None = None,
        *,
        user_id: str | None = None,
    ) -> None:
        handler = self.handlers[(domain, service)]
        context = SimpleNamespace(user_id=user_id) if user_id is not None else SimpleNamespace(user_id=None)
        await handler(SimpleNamespace(data=data or {}, context=context))


class FakePanelCustomModule:
    def __init__(self) -> None:
        self.registered: list[dict[str, Any]] = []

    async def async_register_panel(self, hass: Any, **kwargs: Any) -> None:
        self.registered.append(kwargs)


class FakeFrontendModule:
    def __init__(self) -> None:
        self.removed: list[str] = []

    def async_remove_panel(self, hass: Any, url_path: str) -> None:
        self.removed.append(url_path)


class FakeConfigEntry:
    def __init__(
        self,
        *,
        entry_id: str = "entry_01",
        data: dict[str, Any],
        options: dict[str, Any] | None = None,
    ) -> None:
        self.entry_id = entry_id
        self.data = dict(data)
        self.options = dict(options or {})
        self.update_listeners: list[Any] = []
        self.unload_callbacks: list[Any] = []

    def add_update_listener(self, listener: Any) -> Any:
        self.update_listeners.append(listener)
        return lambda: None

    def async_on_unload(self, cb: Any) -> None:
        self.unload_callbacks.append(cb)


class FakeHass:
    def __init__(self, config_dir: Path) -> None:
        self._config_dir = config_dir
        self.data: dict[str, Any] = {}
        self.http = FakeHttp()
        self.services = FakeServices()
        self.auth = FakeAuth(
            {
                "admin_1": SimpleNamespace(id="admin_1", is_admin=True),
                "guest_1": SimpleNamespace(id="guest_1", is_admin=False),
            }
        )
        self.reloaded_entries: list[str] = []
        self.config = SimpleNamespace(path=lambda *parts: str(self._config_dir.joinpath(*parts)))
        self.config_entries = SimpleNamespace(async_reload=self._async_reload)

    async def _async_reload(self, entry_id: str) -> None:
        self.reloaded_entries.append(entry_id)

    async def async_add_executor_job(self, func: Any, *args: Any) -> Any:
        return func(*args)


@pytest.fixture
def fake_hass(tmp_path: Path) -> FakeHass:
    hass = FakeHass(tmp_path)
    hass.data["lovelace"] = SimpleNamespace(resources=FakeLovelaceResources())
    return hass
