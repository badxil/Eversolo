"""Tests for the library card backend: WebSocket API, album queue, card file."""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from homeassistant.const import CONF_HOST, CONF_PORT, Platform
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component

import custom_components.eversolo  # noqa: F401 - patch targets below

ENTITY = "media_player.eversolo_dmp_a8"
ALBUM = [
    {
        "id": 6114,
        "title": "Weather Storm",
        "albumId": 515,
        "number": 1,
        "diskNumber": 1,
        "duration": 365565,
        "extension": "m4a",
        "bits": 16,
        "SampleRate": 44100,
        "artist": "Craig Armstrong",
        "album": "The Space Between Us",
    },
    {
        "id": 6115,
        "title": "This Love",
        "albumId": 515,
        "number": 2,
        "diskNumber": 1,
        "duration": 300000,
        "extension": "m4a",
    },
    {
        "id": 6116,
        "title": "Laura's Theme",
        "albumId": 515,
        "number": 3,
        "diskNumber": 1,
        "duration": 200000,
        "extension": "m4a",
    },
]


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations: Any) -> None:
    """Load custom_components from this repository."""


@pytest.fixture
def device() -> dict[str, Any]:
    """Playback state returned by each poll; tests edit it."""
    return {"state": 0, "position": 0, "duration": 0, "playingMusic": {}}


@pytest.fixture(autouse=True)
def forget_real_ssdp():
    """Unload the real ssdp module that setting up the integration imports.

    test_stream_playback swaps homeassistant.components.ssdp in sys.modules;
    a real module left on the package would win over that swap.
    """
    yield
    import sys

    import homeassistant.components as components

    sys.modules.pop("homeassistant.components.ssdp", None)
    if hasattr(components, "ssdp"):
        delattr(components, "ssdp")


@pytest.fixture
async def setup(hass: HomeAssistant, device: dict[str, Any]):
    """Set up the integration with a fake streamer."""
    await async_setup_component(hass, "http", {})
    entry = MockConfigEntry(
        domain="eversolo",
        title="Eversolo DMP-A8",
        data={CONF_HOST: "192.0.2.50", CONF_PORT: 9529, "net_mac": "aa:bb:cc:dd:ee:ff"},
        version=3,
    )
    entry.add_to_hass(hass)

    async def update(self):
        return {"music_control_state": dict(device)}

    client = "custom_components.eversolo.api.EversoloApiClient"
    with (
        patch("custom_components.eversolo.PLATFORMS", [Platform.MEDIA_PLAYER]),
        patch(
            "custom_components.eversolo.coordinator.EversoloDataUpdateCoordinator._async_setup",
            AsyncMock(),
        ),
        patch(
            "custom_components.eversolo.coordinator.EversoloDataUpdateCoordinator._async_update_data",
            update,
        ),
        patch(
            f"{client}.async_get_albums",
            AsyncMock(
                return_value=[
                    {"id": 381, "name": "Zooropa", "artist": "U2", "pubDate": "1993"},
                    {"id": None, "name": "broken"},
                ]
            ),
        ) as albums,
        patch(
            f"{client}.async_get_artists",
            AsyncMock(return_value=[{"id": 1, "name": "U2"}]),
        ),
        patch(f"{client}.async_get_album_musics", AsyncMock(return_value=ALBUM)),
        patch(
            f"{client}.async_get_artist_albums",
            AsyncMock(return_value=[{"id": 515, "name": "X"}]),
        ),
        patch(f"{client}.async_search_music", AsyncMock(return_value=ALBUM[:1])),
        patch(f"{client}.async_get_play_queue", AsyncMock(return_value=[])),
        patch(f"{client}.async_play_library_item", AsyncMock()) as play,
        patch(f"{client}.async_play_queue_item", AsyncMock()),
        patch(f"{client}.async_play_album", AsyncMock()) as play_album,
        patch(f"{client}.async_add_to_play_queue", AsyncMock()) as add,
        patch(f"{client}.async_remove_from_play_queue", AsyncMock()) as remove,
        patch(f"{client}.async_clear_play_queue", AsyncMock()) as clear,
        patch(f"{client}.async_next_title", AsyncMock()) as device_next,
    ):
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
        yield {
            "entry": entry,
            "play": play,
            "albums": albums,
            "next": device_next,
            "play_album": play_album,
            "add": add,
            "remove": remove,
            "clear": clear,
        }


async def _ws(hass_ws_client, hass, **msg):
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"entity_id": ENTITY, **msg})
    return await client.receive_json()


async def test_albums_are_slim_cached_and_carry_cover_prefix(
    hass: HomeAssistant, hass_ws_client, setup
) -> None:
    """The albums list drops unusable rows, is cached and gives a cover URL."""
    first = await _ws(hass_ws_client, hass, type="eversolo/library/albums")
    assert first["success"], first
    assert first["result"]["albums"] == [
        {"id": 381, "name": "Zooropa", "artist": "U2", "year": "1993"}
    ]
    base = first["result"]["image_base"]
    entry_id = setup["entry"].entry_id
    assert base.startswith("/api/eversolo/cover/")
    assert base.endswith(f"/{entry_id}/")
    await _ws(hass_ws_client, hass, type="eversolo/library/albums")
    assert setup["albums"].await_count == 1
    await _ws(hass_ws_client, hass, type="eversolo/library/albums", refresh=True)
    assert setup["albums"].await_count == 2


async def test_album_tracks_and_search(
    hass: HomeAssistant, hass_ws_client, setup
) -> None:
    """Track records keep what the card shows."""
    msg = await _ws(hass_ws_client, hass, type="eversolo/library/album", album_id=515)
    track = msg["result"]["tracks"][0]
    assert track == {
        "id": 6114,
        "type": None,
        "title": "Weather Storm",
        "artist": "Craig Armstrong",
        "album": "The Space Between Us",
        "album_id": 515,
        "number": 1,
        "disc": 1,
        "duration": 365565,
        "format": "M4A",
        "bits": 16,
        "rate": 44100,
    }
    msg = await _ws(
        hass_ws_client, hass, type="eversolo/library/search", query="weather"
    )
    assert msg["result"]["tracks"][0]["id"] == 6114
    msg = await _ws(hass_ws_client, hass, type="eversolo/library/artist", artist_id=1)
    assert msg["result"]["albums"][0]["id"] == 515


async def test_unknown_entity_is_rejected(
    hass: HomeAssistant, hass_ws_client, setup
) -> None:
    """Only Eversolo players are accepted."""
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {"type": "eversolo/library/albums", "entity_id": "media_player.other"}
    )
    msg = await client.receive_json()
    assert not msg["success"]
    assert msg["error"]["code"] == "not_found"


async def test_albums_play_from_the_device_queue(
    hass: HomeAssistant, hass_ws_client, setup
) -> None:
    """An album, or a track inside it, is loaded into the device's queue."""
    msg = await _ws(
        hass_ws_client,
        hass,
        type="eversolo/library/play",
        kind="album",
        album_id=515,
        track_id=6115,
    )
    assert msg["success"], msg
    setup["play_album"].assert_awaited_with(515, 6115)
    await _ws(
        hass_ws_client, hass, type="eversolo/library/play", kind="album", album_id=515
    )
    setup["play_album"].assert_awaited_with(515, None)
    await _ws(
        hass_ws_client, hass, type="eversolo/library/play", kind="track", track_id=7
    )
    setup["add"].assert_awaited_with(7, album=False, position="now")


async def test_queue_commands_go_to_the_device(
    hass: HomeAssistant, hass_ws_client, setup
) -> None:
    """Play next, add to the end, remove and clear use the device queue."""
    await _ws(
        hass_ws_client,
        hass,
        type="eversolo/library/enqueue",
        kind="album",
        position="end",
        item_id=515,
    )
    setup["add"].assert_awaited_with(515, album=True, position="end")
    await _ws(
        hass_ws_client,
        hass,
        type="eversolo/library/enqueue",
        kind="track",
        position="next",
        item_id=6114,
    )
    setup["add"].assert_awaited_with(6114, album=False, position="next")
    await _ws(hass_ws_client, hass, type="eversolo/library/queue_remove", track_id=6114)
    setup["remove"].assert_awaited_with(6114)
    await _ws(hass_ws_client, hass, type="eversolo/library/queue_clear")
    setup["clear"].assert_awaited_once()


async def test_queue_reports_the_playing_entry(
    hass: HomeAssistant, hass_ws_client, setup, device
) -> None:
    """The queue lists the device entries with the one playing."""
    coordinator = setup["entry"].runtime_data
    device.update(state=3, playingMusic={"id": 6115})
    await coordinator.async_refresh()
    with patch(
        "custom_components.eversolo.api.EversoloApiClient.async_get_play_queue",
        AsyncMock(return_value=[dict(t, type=1) for t in ALBUM]),
    ):
        msg = await _ws(hass_ws_client, hass, type="eversolo/library/queue")
    assert msg["result"]["index"] == 1
    assert msg["result"]["tracks"][1]["type"] == 1


async def test_card_is_served_and_registered(
    hass: HomeAssistant, hass_client, setup
) -> None:
    """The card file is served and added to the frontend modules."""
    from homeassistant.components.frontend import DATA_EXTRA_MODULE_URL

    urls = [u for u in hass.data[DATA_EXTRA_MODULE_URL].urls if "eversolo" in u]
    assert urls and urls[0].startswith("/eversolo_static/eversolo-library-card.js?v=")
    client = await hass_client()
    resp = await client.get(urls[0])
    assert resp.status == 200
    assert "eversolo-library-card" in await resp.text()


async def test_covers_are_resized_and_need_the_token(
    hass: HomeAssistant, hass_ws_client, hass_client_no_auth, setup
) -> None:
    """Covers keep working with the card's token, shrunk to card size."""
    import io

    from PIL import Image

    big = io.BytesIO()
    Image.new("RGB", (1080, 1080), "red").save(big, "JPEG")
    msg = await _ws(hass_ws_client, hass, type="eversolo/library/albums")
    base = msg["result"]["image_base"]
    client = await hass_client_no_auth()
    with (
        patch(
            "custom_components.eversolo.api.EversoloApiClient.async_get_image",
            AsyncMock(return_value=(big.getvalue(), "image/jpeg")),
        ) as get_image,
        patch(
            "custom_components.eversolo.api.EversoloApiClient._request_library_items",
            AsyncMock(return_value=ALBUM[:1]),
        ),
    ):
        resp = await client.get(base + "album:515")
        assert resp.status == 200
        assert resp.headers["Content-Type"] == "image/jpeg"
        assert Image.open(io.BytesIO(await resp.read())).size == (500, 500)
        # Served from memory the second time.
        assert (await client.get(base + "album:515")).status == 200
        assert get_image.await_count == 1
        # Album covers come from the album's first track (6114).
        assert "id=6114" in get_image.await_args.args[0]
        assert (
            await client.get(base.replace("/cover/", "/cover/x") + "1")
        ).status == 403
        assert (await client.get(base + "album:abc")).status == 404
