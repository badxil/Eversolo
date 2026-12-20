"""Album and track covers for the library card.

Home Assistant rotates the access token of media players, so cover URLs built
on the media player image proxy stop working after a few minutes. This view
serves covers under a token that lasts as long as Home Assistant runs, resized
to card size and kept in memory, so the browser can cache them.
"""

from __future__ import annotations

from collections import OrderedDict
from http import HTTPStatus
import io
import secrets
from typing import Any

from aiohttp import web

from homeassistant.components.http import KEY_AUTHENTICATED, HomeAssistantView
from homeassistant.core import HomeAssistant

from .api import EversoloApiClientError
from .const import DOMAIN, LOGGER

COVER_SIZE = 500
CACHE_ITEMS = 600
DATA_COVER_TOKEN = f"{DOMAIN}_cover_token"


def cover_base(hass: HomeAssistant, entry_id: str) -> str:
    """Return the URL prefix of the covers; append ``album:<id>`` or a track id."""
    return f"/api/eversolo/cover/{hass.data[DATA_COVER_TOKEN]}/{entry_id}/"


def _prepare(data: bytes) -> tuple[bytes, str] | None:
    """Shrink a cover to card size; None when the data is not an image."""
    try:
        # Pillow ships with Home Assistant; imported here, in the executor.
        from PIL import Image

        with Image.open(io.BytesIO(data)) as image:
            if max(image.size) <= COVER_SIZE:
                return data, Image.MIME.get(image.format or "", "image/jpeg")
            image.thumbnail((COVER_SIZE, COVER_SIZE))
            out = io.BytesIO()
            image.convert("RGB").save(out, "JPEG", quality=85, optimize=True)
            return out.getvalue(), "image/jpeg"
    except Exception:  # firmware may answer with an error page
        return None


class EversoloCoverView(HomeAssistantView):
    """Serve local-library covers of an Eversolo device."""

    url = "/api/eversolo/cover/{token}/{entry_id}/{image_id}"
    name = "api:eversolo:cover"
    requires_auth = False

    def __init__(self, hass: HomeAssistant) -> None:
        """Create the per-run token and the cover cache."""
        hass.data.setdefault(DATA_COVER_TOKEN, secrets.token_urlsafe(24))
        self._hass = hass
        self._cache: OrderedDict[str, tuple[bytes, str]] = OrderedDict()

    async def get(
        self, request: web.Request, token: str, entry_id: str, image_id: str
    ) -> web.Response:
        """Return one cover."""
        if not (
            request[KEY_AUTHENTICATED]
            or secrets.compare_digest(token, self._hass.data[DATA_COVER_TOKEN])
        ):
            raise web.HTTPForbidden
        kind, _, number = image_id.rpartition(":")
        if kind not in ("", "album") or not number.isdigit():
            raise web.HTTPNotFound
        key = f"{entry_id}/{kind}:{number}"
        if (cached := self._cache.get(key)) is None:
            cached = await self._async_fetch(entry_id, kind, number)
            if cached is None:
                return web.Response(status=HTTPStatus.NOT_FOUND)
            self._cache[key] = cached
            while len(self._cache) > CACHE_ITEMS:
                self._cache.popitem(last=False)
        else:
            self._cache.move_to_end(key)
        data, content_type = cached
        return web.Response(
            body=data,
            content_type=content_type,
            headers={"Cache-Control": "private, max-age=604800"},
        )

    async def _async_fetch(
        self, entry_id: str, kind: str, number: str
    ) -> tuple[bytes, str] | None:
        entry = self._hass.config_entries.async_get_entry(entry_id)
        coordinator: Any = getattr(entry, "runtime_data", None) if entry else None
        if entry is None or entry.domain != DOMAIN or coordinator is None:
            return None
        client = coordinator.client
        try:
            url = (
                await client.async_get_album_cover_url(number)
                if kind == "album"
                else client.create_image_url_by_song_id(number)
            )
            data, content_type = await client.async_get_image(url)
        except EversoloApiClientError as err:
            LOGGER.debug("Cover %s:%s unavailable: %s", kind, number, err)
            return None
        if not data:
            return None
        return await self._hass.async_add_executor_job(_prepare, data)
