"""Eversolo integration."""

from __future__ import annotations

import hashlib
from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_HOST, CONF_PORT, Platform
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryNotReady
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.device_registry import format_mac
from homeassistant.helpers.typing import ConfigType

from .api import EversoloApiClient
from .const import CONF_NET_MAC, DOMAIN, LOGGER
from .coordinator import EversoloDataUpdateCoordinator
from .cover_view import EversoloCoverView
from .websocket import async_register_websocket_commands

PLATFORMS: list[Platform] = [
    Platform.BUTTON,
    Platform.LIGHT,
    Platform.MEDIA_PLAYER,
    Platform.SELECT,
    Platform.SWITCH,
]

type EversoloConfigEntry = ConfigEntry[EversoloDataUpdateCoordinator]


CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

CARD_URL = "/eversolo_static"
CARD_FILE = "eversolo-library-card.js"


async def async_setup(hass: HomeAssistant, config: ConfigType) -> None | bool:
    """Register the library card and its WebSocket API."""
    del config
    async_register_websocket_commands(hass)
    hass.http.register_view(EversoloCoverView(hass))
    frontend_dir = Path(__file__).parent / "frontend"
    await hass.http.async_register_static_paths(
        [StaticPathConfig(CARD_URL, str(frontend_dir), True)]
    )
    # A hash of the file in the URL makes browsers fetch a changed card.
    content = await hass.async_add_executor_job((frontend_dir / CARD_FILE).read_bytes)
    add_extra_js_url(
        hass, f"{CARD_URL}/{CARD_FILE}?v={hashlib.sha256(content).hexdigest()[:12]}"
    )
    return True


async def async_migrate_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Migrate existing entries without changing legacy entity identifiers."""
    if entry.version < 2:
        hass.config_entries.async_update_entry(entry, version=2)

    if entry.version < 3:
        unique_id = entry.unique_id
        if mac := entry.data.get(CONF_NET_MAC):
            unique_id = format_mac(mac)
        hass.config_entries.async_update_entry(
            entry,
            unique_id=unique_id,
            version=3,
        )

    return True


async def async_setup_entry(hass: HomeAssistant, entry: EversoloConfigEntry) -> bool:
    """Set up an Eversolo config entry."""
    coordinator = EversoloDataUpdateCoordinator(
        hass=hass,
        config_entry=entry,
        client=EversoloApiClient(
            host=entry.data[CONF_HOST],
            port=entry.data[CONF_PORT],
            session=async_get_clientsession(hass),
        ),
    )
    entry.runtime_data = coordinator

    try:
        await coordinator.async_config_entry_first_refresh()
    except ConfigEntryNotReady:
        if not coordinator.can_wake:
            raise
        LOGGER.info("Eversolo is offline; keeping Wake-on-LAN controls available")

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: EversoloConfigEntry) -> bool:
    """Unload an Eversolo config entry."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
