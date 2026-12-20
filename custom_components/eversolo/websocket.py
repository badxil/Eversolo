"""WebSocket API used by the Eversolo library card.

The Home Assistant media browser only shows a generic tree. The library card
needs the whole albums list at once, plus track details (duration, format), so
these commands expose the local library of the streamer directly.
"""

from __future__ import annotations

from collections.abc import Mapping
import time
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv, entity_registry as er

from .api import EversoloApiClientError
from .cover_view import cover_base
from .const import DOMAIN

# Albums and artists only change when the streamer rescans its storage.
LIBRARY_CACHE_TTL = 3600
_CACHE: dict[tuple[str, str], tuple[float, list[dict[str, Any]]]] = {}


@callback
def async_register_websocket_commands(hass: HomeAssistant) -> None:
    """Register the library commands once per Home Assistant instance."""
    for command in (
        ws_albums,
        ws_artists,
        ws_album,
        ws_artist,
        ws_search,
        ws_queue,
        ws_play,
        ws_enqueue,
        ws_queue_remove,
        ws_queue_clear,
    ):
        websocket_api.async_register_command(hass, command)


def _coordinator(hass: HomeAssistant, entity_id: str) -> Any:
    """Return the coordinator of the Eversolo device behind a media player."""
    entry_id = None
    if (entity := er.async_get(hass).async_get(entity_id)) is not None:
        if entity.platform == DOMAIN:
            entry_id = entity.config_entry_id
    entry = hass.config_entries.async_get_entry(entry_id) if entry_id else None
    coordinator = getattr(entry, "runtime_data", None) if entry else None
    if coordinator is None:
        raise ValueError(f"{entity_id} is not a loaded Eversolo media player")
    return coordinator


def _int(value: Any) -> int | None:
    try:
        return int(value)
    except TypeError, ValueError:
        return None


def _playing_id(coordinator: Any) -> int | None:
    state = (coordinator.data or {}).get("music_control_state") or {}
    return _int((state.get("playingMusic") or {}).get("id"))


def _album(album: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "id": album.get("id"),
        "name": str(album.get("name") or ""),
        "artist": str(album.get("artist") or ""),
        "year": str(album.get("pubDate") or ""),
    }


def _artist(artist: Mapping[str, Any]) -> dict[str, Any]:
    return {"id": artist.get("id"), "name": str(artist.get("name") or "")}


def _track(track: Mapping[str, Any]) -> dict[str, Any]:
    return {
        "id": track.get("id", track.get("musicId")),
        "type": _int(track.get("type")),
        "title": str(track.get("title") or track.get("fileName") or ""),
        "artist": str(track.get("artist") or ""),
        "album": str(track.get("album") or ""),
        "album_id": track.get("albumId"),
        "number": _int(track.get("number")),
        "disc": _int(track.get("diskNumber")),
        "duration": _int(track.get("duration")),
        "format": str(track.get("extension") or "").upper(),
        "bits": _int(track.get("bits")),
        "rate": _int(track.get("SampleRate")),
    }


async def _cached(coordinator: Any, kind: str, refresh: bool) -> list[dict[str, Any]]:
    key = (coordinator.config_entry.entry_id, kind)
    cached = _CACHE.get(key)
    if not refresh and cached and time.monotonic() - cached[0] < LIBRARY_CACHE_TTL:
        return cached[1]
    client = coordinator.client
    raw = await (
        client.async_get_albums() if kind == "albums" else client.async_get_artists()
    )
    items = [
        (_album if kind == "albums" else _artist)(item)
        for item in raw
        if item.get("id") is not None
    ]
    _CACHE[key] = (time.monotonic(), items)
    return items


def _handler(func):
    """Resolve the device, call the command, and map device errors."""

    async def wrapper(
        hass: HomeAssistant,
        connection: websocket_api.ActiveConnection,
        msg: dict[str, Any],
    ) -> None:
        try:
            coordinator = _coordinator(hass, msg["entity_id"])
        except ValueError as err:
            connection.send_error(msg["id"], "not_found", str(err))
            return
        try:
            result = await func(coordinator, msg)
            if "tracks" in result or "albums" in result:
                result["image_base"] = cover_base(
                    hass, coordinator.config_entry.entry_id
                )
        except EversoloApiClientError as err:
            connection.send_error(msg["id"], "device_error", str(err))
            return
        connection.send_result(msg["id"], result)

    wrapper.__name__ = func.__name__
    wrapper.__doc__ = func.__doc__
    return wrapper


_ENTITY = {vol.Required("entity_id"): cv.entity_id}


@websocket_api.websocket_command(
    {
        vol.Required("type"): "eversolo/library/albums",
        **_ENTITY,
        vol.Optional("refresh", default=False): bool,
    }
)
@websocket_api.async_response
@_handler
async def ws_albums(coordinator: Any, msg: dict[str, Any]) -> dict[str, Any]:
    """Return every album of the local library."""
    return {"albums": await _cached(coordinator, "albums", msg["refresh"])}


@websocket_api.websocket_command(
    {
        vol.Required("type"): "eversolo/library/artists",
        **_ENTITY,
        vol.Optional("refresh", default=False): bool,
    }
)
@websocket_api.async_response
@_handler
async def ws_artists(coordinator: Any, msg: dict[str, Any]) -> dict[str, Any]:
    """Return every artist of the local library."""
    return {"artists": await _cached(coordinator, "artists", msg["refresh"])}


@websocket_api.websocket_command(
    {
        vol.Required("type"): "eversolo/library/album",
        **_ENTITY,
        vol.Required("album_id"): vol.Coerce(int),
    }
)
@websocket_api.async_response
@_handler
async def ws_album(coordinator: Any, msg: dict[str, Any]) -> dict[str, Any]:
    """Return the tracks of an album, in disc and track order."""
    tracks = await coordinator.client.async_get_album_musics(msg["album_id"])
    return {
        "tracks": [_track(track) for track in tracks],
        "playing_id": _playing_id(coordinator),
    }


@websocket_api.websocket_command(
    {
        vol.Required("type"): "eversolo/library/artist",
        **_ENTITY,
        vol.Required("artist_id"): vol.Coerce(int),
    }
)
@websocket_api.async_response
@_handler
async def ws_artist(coordinator: Any, msg: dict[str, Any]) -> dict[str, Any]:
    """Return the albums of an artist."""
    albums = await coordinator.client.async_get_artist_albums(msg["artist_id"])
    return {
        "albums": [_album(album) for album in albums if album.get("id") is not None]
    }


@websocket_api.websocket_command(
    {
        vol.Required("type"): "eversolo/library/search",
        **_ENTITY,
        vol.Required("query"): str,
    }
)
@websocket_api.async_response
@_handler
async def ws_search(coordinator: Any, msg: dict[str, Any]) -> dict[str, Any]:
    """Search tracks in the local library."""
    query = msg["query"].strip()
    if not query:
        return {"tracks": []}
    tracks = await coordinator.client.async_search_music(query)
    return {"tracks": [_track(track) for track in tracks]}


@websocket_api.websocket_command(
    {vol.Required("type"): "eversolo/library/queue", **_ENTITY}
)
@websocket_api.async_response
@_handler
async def ws_queue(coordinator: Any, msg: dict[str, Any]) -> dict[str, Any]:
    """Return the device's play queue."""
    del msg
    tracks = [
        _track(track) for track in await coordinator.client.async_get_play_queue()
    ]
    playing = _playing_id(coordinator)
    ids = [track["id"] for track in tracks]
    return {
        "tracks": tracks,
        "index": ids.index(playing) if playing in ids else None,
        "playing_id": playing,
    }


@websocket_api.websocket_command(
    {
        vol.Required("type"): "eversolo/library/play",
        **_ENTITY,
        vol.Required("kind"): vol.In(("track", "album", "queue")),
        vol.Optional("track_id"): vol.Coerce(int),
        vol.Optional("album_id"): vol.Coerce(int),
        vol.Optional("music_type"): vol.Coerce(int),
        vol.Optional("index", default=0): vol.Coerce(int),
    }
)
@websocket_api.async_response
@_handler
async def ws_play(coordinator: Any, msg: dict[str, Any]) -> dict[str, Any]:
    """Play now: a track, an album (from one of its tracks), or a queue entry."""
    client = coordinator.client
    kind = msg["kind"]
    if kind == "queue":
        await client.async_play_queue_item(
            msg["index"], msg.get("track_id"), msg.get("music_type")
        )
    elif kind == "track":
        if "track_id" not in msg:
            raise EversoloApiClientError("track_id is required")
        # Like "Play now" in the Eversolo app: the track is put in the queue
        # and played, the rest of the queue stays.
        await client.async_add_to_play_queue(
            msg["track_id"], album=False, position="now"
        )
    else:
        if "album_id" not in msg:
            raise EversoloApiClientError("album_id is required")
        await client.async_play_album(msg["album_id"], msg.get("track_id"))
    await coordinator.async_request_refresh()
    return {}


@websocket_api.websocket_command(
    {
        vol.Required("type"): "eversolo/library/enqueue",
        **_ENTITY,
        vol.Required("kind"): vol.In(("track", "album")),
        vol.Required("position"): vol.In(("next", "end")),
        vol.Required("item_id"): vol.Coerce(int),
    }
)
@websocket_api.async_response
@_handler
async def ws_enqueue(coordinator: Any, msg: dict[str, Any]) -> dict[str, Any]:
    """Put a track or an album after the current track, or at the end."""
    await coordinator.client.async_add_to_play_queue(
        msg["item_id"], album=msg["kind"] == "album", position=msg["position"]
    )
    await coordinator.async_request_refresh()
    return {}


@websocket_api.websocket_command(
    {
        vol.Required("type"): "eversolo/library/queue_remove",
        **_ENTITY,
        vol.Required("track_id"): vol.Coerce(int),
    }
)
@websocket_api.async_response
@_handler
async def ws_queue_remove(coordinator: Any, msg: dict[str, Any]) -> dict[str, Any]:
    """Take one track out of the device queue."""
    await coordinator.client.async_remove_from_play_queue(msg["track_id"])
    return {}


@websocket_api.websocket_command(
    {vol.Required("type"): "eversolo/library/queue_clear", **_ENTITY}
)
@websocket_api.async_response
@_handler
async def ws_queue_clear(coordinator: Any, msg: dict[str, Any]) -> dict[str, Any]:
    """Empty the device queue."""
    del msg
    await coordinator.client.async_clear_play_queue()
    return {}
