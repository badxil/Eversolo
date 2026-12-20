/*
 * Eversolo library card for Home Assistant.
 *
 * Browses the local music library of an Eversolo streamer (albums, artists,
 * search, play queue) and starts playback on the device itself. Served and
 * loaded automatically by the Eversolo integration; no resource to add.
 *
 *   type: custom:eversolo-library-card
 *   entity: media_player.salon_eversolo_dmp_a8
 *   height: 640px        # optional, height of the scrolling area
 */

const CARD_VERSION = "1.5.0";
const PAGE = 120;
const LETTERS = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

const ICONS = {
  play: "M8,5.14V19.14L19,12.14L8,5.14Z",
  pause: "M14,19H18V5H14M6,19H10V5H6V19Z",
  next: "M16,18H18V6H16M6,18L14.5,12L6,6V18Z",
  prev: "M6,18V6H8V18H6M9.5,12L18,6V18L9.5,12Z",
  shuffle:
    "M14.83,13.41L13.42,14.82L16.55,17.95L14.5,20H20V14.5L17.96,16.54L14.83,13.41M14.5,4L16.54,6.04L4,18.59L5.41,20L17.96,7.46L20,9.5V4M10.59,9.17L5.41,4L4,5.41L9.17,10.58L10.59,9.17Z",
  back: "M20,11V13H8L13.5,18.5L12.08,19.92L4.16,12L12.08,4.08L13.5,5.5L8,11H20Z",
  search:
    "M9.5,3A6.5,6.5 0 0,1 16,9.5C16,11.11 15.41,12.59 14.44,13.73L14.71,14H15.5L20.5,19L19,20.5L14,15.5V14.71L13.73,14.44C12.59,15.41 11.11,16 9.5,16A6.5,6.5 0 0,1 3,9.5A6.5,6.5 0 0,1 9.5,3M9.5,5C7,5 5,7 5,9.5C5,12 7,14 9.5,14C12,14 14,12 14,9.5C14,7 12,5 9.5,5Z",
  refresh:
    "M17.65,6.35C16.2,4.9 14.21,4 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20C15.73,20 18.84,17.45 19.73,14H17.65C16.83,16.33 14.61,18 12,18A6,6 0 0,1 6,12A6,6 0 0,1 12,6C13.66,6 15.14,6.69 16.22,7.78L13,11H20V4L17.65,6.35Z",
  volume:
    "M14,3.23V5.29C16.89,6.15 19,8.83 19,12C19,15.17 16.89,17.84 14,18.7V20.77C18,19.86 21,16.28 21,12C21,7.72 18,4.14 14,3.23M16.5,12C16.5,10.23 15.5,8.71 14,7.97V16C15.5,15.29 16.5,13.76 16.5,12M3,9V15H7L12,20V4L7,9H3Z",
  playNext: "M3 10H14V12H3V10M3 6H14V8H3V6M3 14H10V16H3V14M16 13V21L22 17L16 13Z",
  playEnd: "M3,16H10V14H3M18,14V10H16V14H12V16H16V20H18V16H22V14M14,6H3V8H14M14,10H3V12H14V10Z",
  close: "M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z",
  note: "M12 3V13.55C11.41 13.21 10.73 13 10 13C7.79 13 6 14.79 6 17S7.79 21 10 21 14 19.21 14 17V7H18V3H12Z",
};

const icon = (name, size = 24) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

const fold = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const letterOf = (name) => {
  const ch = fold(name).toUpperCase().match(/[A-Z0-9]/);
  return ch && ch[0] >= "A" && ch[0] <= "Z" ? ch[0] : "#";
};

const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

// Sort on the first letter or digit, so "(What's the Story)" sits with the W.
const sortKey = (value) => String(value ?? "").replace(/^[^\p{L}\p{N}]+/u, "");
const byKey = (a, b) => {
  const ka = sortKey(a);
  const kb = sortKey(b);
  const la = letterOf(ka) === "#";
  const lb = letterOf(kb) === "#";
  return la === lb ? collator.compare(ka, kb) : la ? -1 : 1;
};

const duration = (ms) => {
  if (!ms && ms !== 0) return "";
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h} h ${String(m).padStart(2, "0")}` : `${m}:${r}`;
};

const hue = (text) => {
  let h = 0;
  for (const c of String(text)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
};

const initials = (text) =>
  String(text || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

class EversoloLibraryCard extends HTMLElement {
  static getStubConfig(hass) {
    const entity = Object.keys(hass?.states || {}).find(
      (id) => id.startsWith("media_player.") && id.includes("eversolo"),
    );
    return { entity: entity || "media_player.eversolo" };
  }

  setConfig(config) {
    if (!config || !config.entity) throw new Error("Indiquez l'entité « entity » du lecteur Eversolo");
    this._config = { height: "640px", ...config };
    if (this._root) this._root.querySelector(".body").style.height = this._config.height;
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) this._setup();
    this._renderNowPlaying();
  }

  get hass() {
    return this._hass;
  }

  getCardSize() {
    return 12;
  }

  getGridOptions() {
    return { columns: "full", rows: 12, min_rows: 6 };
  }

  connectedCallback() {
    this._ticker = setInterval(() => this._renderProgress(), 1000);
  }

  disconnectedCallback() {
    clearInterval(this._ticker);
  }

  /* ------------------------------------------------------------- setup -- */

  _setup() {
    this._albums = null;
    this._artists = null;
    this._imageBase = null;
    this._sort = "name";
    this._filter = "";
    this._stack = [{ view: "albums" }];
    this._shown = PAGE;
    this._root = this.attachShadow({ mode: "open" });
    this._root.innerHTML = `
      <style>${STYLE}</style>
      <ha-card>
        <div class="now"></div>
        <nav class="tabs">
          <button data-tab="albums">Albums</button>
          <button data-tab="artists">Artistes</button>
          <button data-tab="search">Recherche</button>
          <button data-tab="queue">File d'attente</button>
        </nav>
        <div class="body" style="height:${esc(this._config.height)}">
          <div class="view"></div>
        </div>
        <div class="menu" hidden></div>
        <div class="toast" hidden></div>
      </ha-card>`;
    this._root.addEventListener("click", (ev) => this._onClick(ev));
    this._root.addEventListener("input", (ev) => this._onInput(ev));
    this._root.addEventListener("change", (ev) => this._onChange(ev));
    this._root.addEventListener("contextmenu", (ev) => {
      const target = ev.composedPath().find((n) => n.dataset?.menu);
      if (target || ev.composedPath().some((n) => n.tagName === "IMG")) ev.preventDefault();
      // Right click on a computer, long press on Android: same menu.
      if (target && !this._menuTarget) this._openMenu(target);
    });
    this._root.addEventListener("pointerdown", (ev) => this._pressStart(ev));
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
      this._root.addEventListener(type, () => this._pressEnd(), true);
    }
    this._root.addEventListener(
      "pointerup",
      () => {
        // Swallow only the click that may follow the finger lifting.
        if (this._longPressed) setTimeout(() => (this._longPressed = false), 300);
      },
      true,
    );
    this._root.addEventListener("pointermove", (ev) => {
      if (this._press && Math.hypot(ev.clientX - this._press.x, ev.clientY - this._press.y) > 10) this._pressEnd();
    });
    this._root.addEventListener(
      "error",
      (ev) => {
        if (ev.target.tagName === "IMG") ev.target.classList.add("broken");
      },
      true,
    );
    this._render();
  }

  /* ------------------------------------------------------------ backend -- */

  async _ws(type, params = {}) {
    const result = await this._hass.callWS({
      type: `eversolo/library/${type}`,
      entity_id: this._config.entity,
      ...params,
    });
    if (result && result.image_base) this._imageBase = result.image_base;
    return result;
  }

  async _loadAlbums(refresh = false) {
    if (!this._albums || refresh) {
      const result = await this._ws("albums", { refresh });
      this._albums = result.albums;
    }
    return this._albums;
  }

  async _loadArtists(refresh = false) {
    if (!this._artists || refresh) {
      const result = await this._ws("artists", { refresh });
      this._artists = result.artists;
    }
    return this._artists;
  }

  async _play(params, label) {
    try {
      await this._ws("play", params);
      if (label) this._toast(`Lecture : ${label}`);
    } catch (err) {
      this._toast(`Lecture impossible : ${err.message || err}`, true);
    }
  }

  _cover(kind, id) {
    if (!this._imageBase || id === undefined || id === null) return "";
    return this._imageBase + (kind === "album" ? `album:${id}` : String(id));
  }

  /* ------------------------------------------------------------- events -- */

  _onClick(ev) {
    if (this._longPressed) {
      // The finger lifted after a long press: the menu is open, no click.
      this._longPressed = false;
      ev.stopPropagation();
      ev.preventDefault();
      return;
    }
    const el = ev.composedPath().find((n) => n.dataset && (n.dataset.action || n.dataset.tab));
    if (!el) return;
    const d = el.dataset;
    if (d.tab) {
      this._stack = [{ view: d.tab }];
      this._filter = "";
      this._shown = PAGE;
      this._render();
      return;
    }
    ev.stopPropagation();
    const svc = (service, data = {}) =>
      this._hass.callService("media_player", service, { entity_id: this._config.entity, ...data });
    switch (d.action) {
      case "back":
        this._stack.pop();
        this._render();
        break;
      case "open-album":
        this._push({ view: "album", album: this._findAlbum(d.id) || { id: Number(d.id), name: d.name || "" } });
        break;
      case "open-artist":
        this._openArtist(d.id, d.name);
        break;
      case "play-album":
        this._play({ kind: "album", album_id: Number(d.id), index: 0 }, d.name);
        break;
      case "play-album-track":
        this._play(
          { kind: "album", album_id: Number(d.album), track_id: Number(d.id), index: Number(d.index) },
          d.name,
        );
        break;
      case "play-track":
        this._play({ kind: "track", track_id: Number(d.id) }, d.name);
        break;
      case "menu":
        this._menuChoice(d.mode);
        break;
      case "menu-close":
        this._closeMenu();
        break;
      case "queue-remove":
        this._queueEdit("queue_remove", { track_id: Number(d.id) });
        break;
      case "queue-clear":
        if (window.confirm("Vider la file d'attente du DMP-A8 ?")) this._queueEdit("queue_clear", {});
        break;
      case "play-queue":
        this._play(
          { kind: "queue", index: Number(d.index), track_id: Number(d.id), music_type: Number(d.type ?? 1) },
          d.name,
        );
        break;
      case "letter":
        this._jumpTo(d.letter);
        break;
      case "more":
        this._shown += PAGE;
        this._render(true);
        break;
      case "refresh":
        this._refresh();
        break;
      case "play-pause":
        svc("media_play_pause");
        break;
      case "next":
        svc("media_next_track");
        break;
      case "prev":
        svc("media_previous_track");
        break;
      case "now-album":
        this._openNowPlayingAlbum();
        break;
      default:
        break;
    }
  }

  _onInput(ev) {
    const t = ev.target;
    if (t.classList.contains("filter")) {
      this._filter = t.value;
      this._shown = PAGE;
      clearTimeout(this._debounce);
      const delay = this._top().view === "search" ? 350 : 120;
      this._debounce = setTimeout(() => this._render(true), delay);
    }
  }

  _onChange(ev) {
    const t = ev.target;
    if (t.classList.contains("sort")) {
      this._sort = t.value;
      this._shown = PAGE;
      this._render(true);
    } else if (t.classList.contains("volume")) {
      this._hass.callService("media_player", "volume_set", {
        entity_id: this._config.entity,
        volume_level: Number(t.value) / 100,
      });
    }
  }

  _push(entry) {
    this._stack.push(entry);
    this._render();
  }

  _top() {
    return this._stack[this._stack.length - 1];
  }

  async _refresh() {
    this._toast("Actualisation de la bibliothèque…");
    try {
      await Promise.all([this._loadAlbums(true), this._loadArtists(true)]);
      this._render(true);
      this._toast(`${this._albums.length} albums, ${this._artists.length} artistes`);
    } catch (err) {
      this._toast(`Erreur : ${err.message || err}`, true);
    }
  }

  _findAlbum(id) {
    return (this._albums || []).find((a) => String(a.id) === String(id));
  }

  async _openArtist(id, name) {
    if (id) {
      this._push({ view: "artist", artist: { id: Number(id), name } });
      return;
    }
    try {
      const artists = await this._loadArtists();
      const match = artists.find((a) => collator.compare(a.name, name) === 0);
      if (match) this._push({ view: "artist", artist: match });
      else this._toast(`Artiste introuvable : ${name}`, true);
    } catch (err) {
      this._toast(`Erreur : ${err.message || err}`, true);
    }
  }

  async _openNowPlayingAlbum() {
    const a = this._state()?.attributes || {};
    if (!a.media_album_name) return;
    try {
      const albums = await this._loadAlbums();
      const same = (x, y) => collator.compare(x || "", y || "") === 0;
      const match =
        albums.find((al) => same(al.name, a.media_album_name) && same(al.artist, a.media_artist)) ||
        albums.find((al) => same(al.name, a.media_album_name));
      if (match) this._push({ view: "album", album: match });
      else this._toast("Album absent de la bibliothèque locale", true);
    } catch (err) {
      this._toast(`Erreur : ${err.message || err}`, true);
    }
  }

  /* ------------------------------------------------- long press & menu -- */

  _pressStart(ev) {
    if (ev.button > 0) return;
    const target = ev.composedPath().find((n) => n.dataset?.menu);
    if (!target) return;
    this._pressEnd();
    this._press = {
      x: ev.clientX,
      y: ev.clientY,
      timer: setTimeout(() => {
        this._press = null;
        this._longPressed = true;
        navigator.vibrate?.(15);
        this._openMenu(target);
      }, 500),
    };
  }

  _pressEnd() {
    if (this._press) clearTimeout(this._press.timer);
    this._press = null;
  }

  _openMenu(target) {
    const d = target.dataset;
    this._menuTarget = { kind: d.menu, id: d.id, album: d.album, index: d.index, name: d.name };
    const el = this._root.querySelector(".menu");
    const what = d.menu === "album" ? "Album" : "Morceau";
    el.innerHTML = `<div class="sheet" role="menu">
        <div class="sheet-head"><div class="t1">${esc(d.name)}</div>
          <div class="t2">${esc([what, d.sub].filter(Boolean).join(" · "))}</div></div>
        <button data-action="menu" data-mode="now" role="menuitem"><span>Lire maintenant</span>${icon("play")}</button>
        <button data-action="menu" data-mode="next" role="menuitem"><span>Lire ensuite</span>${icon("playNext")}</button>
        <button data-action="menu" data-mode="end" role="menuitem"><span>Ajouter en fin de file</span>${icon("playEnd")}</button>
      </div>`;
    el.hidden = false;
    el.onclick = (ev) => {
      if (ev.target === el) this._closeMenu();
    };
  }

  _closeMenu() {
    const el = this._root.querySelector(".menu");
    el.hidden = true;
    el.innerHTML = "";
    this._menuTarget = null;
  }

  async _menuChoice(mode) {
    const t = this._menuTarget;
    this._closeMenu();
    if (!t) return;
    const track = t.kind === "track" ? { track_id: Number(t.id) } : {};
    if (mode === "now") {
      if (t.kind === "album") await this._play({ kind: "album", album_id: Number(t.id), index: 0 }, t.name);
      else if (t.album)
        await this._play({ kind: "album", album_id: Number(t.album), index: Number(t.index), ...track }, t.name);
      else await this._play({ kind: "track", ...track }, t.name);
      return;
    }
    try {
      await this._ws("enqueue", { kind: t.kind, position: mode, item_id: Number(t.id) });
      this._toast(`${mode === "next" ? "Lira ensuite" : "Ajouté à la file"} : ${t.name}`);
      if (this._top().view === "queue") this._render(true);
    } catch (err) {
      this._toast(`Ajout impossible : ${err.message || err}`, true);
    }
  }

  async _queueEdit(command, params) {
    try {
      await this._ws(command, params);
      this._render(true);
    } catch (err) {
      this._toast(`Erreur : ${err.message || err}`, true);
    }
  }

  _toast(text, error = false) {
    const el = this._root.querySelector(".toast");
    el.textContent = text;
    el.classList.toggle("error", error);
    el.hidden = false;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => (el.hidden = true), error ? 5000 : 2500);
  }

  /* ------------------------------------------------------- now playing -- */

  _state() {
    return this._hass?.states[this._config.entity];
  }

  _renderNowPlaying() {
    if (!this._root) return;
    const st = this._state();
    const el = this._root.querySelector(".now");
    if (!st) {
      el.innerHTML = `<div class="np-empty">Entité introuvable : ${esc(this._config.entity)}</div>`;
      return;
    }
    const a = st.attributes;
    const key = [st.state, a.media_title, a.media_artist, a.entity_picture, a.volume_level].join("|");
    if (key !== this._nowKey) {
      this._nowKey = key;
      const playing = st.state === "playing";
      const pic = a.entity_picture
        ? `<img src="${esc(a.entity_picture)}" alt="">`
        : `<div class="ph">${icon("note", 28)}</div>`;
      const vol = Math.round((a.volume_level || 0) * 100);
      el.innerHTML = `
        <button class="np-cover" data-action="now-album" title="Ouvrir l'album">${pic}</button>
        <div class="np-text">
          <div class="np-title">${esc(a.media_title || (st.state === "off" ? "Éteint" : "Rien en lecture"))}</div>
          <div class="np-sub">${esc([a.media_artist, a.media_album_name].filter(Boolean).join(" · "))}</div>
          <div class="np-progress"><div class="bar"></div></div>
        </div>
        <div class="np-ctrl">
          <button data-action="prev" title="Précédent">${icon("prev")}</button>
          <button class="main" data-action="play-pause" title="Lecture/Pause">${icon(playing ? "pause" : "play", 28)}</button>
          <button data-action="next" title="Suivant">${icon("next")}</button>
        </div>
        <label class="np-vol" title="Volume">${icon("volume", 20)}
          <input class="volume" type="range" min="0" max="100" value="${vol}">
        </label>`;
      this._highlightPlaying();
      // The queue moves on with each new track.
      if (this._top()?.view === "queue" && a.media_title !== this._queueTitle) {
        this._queueTitle = a.media_title;
        this._render(true);
      }
    }
    this._renderProgress();
  }

  _renderProgress() {
    const st = this._state();
    const bar = this._root?.querySelector(".np-progress .bar");
    if (!st || !bar) return;
    const a = st.attributes;
    let pos = a.media_position || 0;
    if (st.state === "playing" && a.media_position_updated_at) {
      pos += (Date.now() - new Date(a.media_position_updated_at).getTime()) / 1000;
    }
    const pct = a.media_duration ? Math.min(100, (pos / a.media_duration) * 100) : 0;
    bar.style.width = `${pct}%`;
  }

  _highlightPlaying() {
    const a = this._state()?.attributes || {};
    const title = fold(a.media_title);
    this._root?.querySelectorAll(".track").forEach((row) => {
      row.classList.toggle("playing", !!title && fold(row.dataset.title) === title);
    });
  }

  /* ------------------------------------------------------------- render -- */

  async _render(keepScroll = false) {
    const top = this._top();
    const body = this._root.querySelector(".body");
    const view = this._root.querySelector(".view");
    const tab = ["album", "artist"].includes(top.view) ? this._stack[0].view : top.view;
    this._root.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    const token = (this._renderToken = (this._renderToken || 0) + 1);
    const scroll = body.scrollTop;
    if (!keepScroll) view.innerHTML = `<div class="loading">Chargement…</div>`;
    let out;
    try {
      out = await this[`_view_${top.view}`](top);
    } catch (err) {
      out = { body: `<div class="empty error">Erreur : ${esc(err.message || err)}</div>` };
    }
    if (token !== this._renderToken) return;
    if (typeof out === "string") out = { body: out };
    const key = `${this._stack.length}:${top.view}`;
    const results = view.querySelector(".results");
    if (keepScroll && results && this._renderedKey === key) {
      // Only the results change: the search field keeps its focus.
      results.innerHTML = out.body;
    } else {
      view.innerHTML =
        (this._stack.length > 1 ? this._backBar(top) : "") +
        (out.head ? `<div class="head">${out.head}</div>` : "") +
        `<div class="results">${out.body}</div>`;
      this._renderedKey = key;
    }
    body.scrollTop = keepScroll ? scroll : 0;
    this._observeMore();
    this._highlightPlaying();
  }

  _observeMore() {
    this._observer?.disconnect();
    const more = this._root.querySelector('[data-action="more"]');
    if (!more || !("IntersectionObserver" in window)) return;
    this._observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          this._observer.disconnect();
          this._shown += PAGE;
          this._render(true);
        }
      },
      { root: this._root.querySelector(".body"), rootMargin: "400px" },
    );
    this._observer.observe(more);
  }

  _backBar(top) {
    const title = top.view === "album" ? top.album.name : top.artist.name;
    return `<div class="backbar"><button data-action="back">${icon("back", 20)}<span>Retour</span></button>
      <span class="crumb">${esc(title)}</span></div>`;
  }

  _toolbar(placeholder, withSort) {
    return `<div class="toolbar">
      <label class="field">${icon("search", 18)}
        <input class="filter" type="search" placeholder="${esc(placeholder)}" value="${esc(this._filter)}">
      </label>
      ${
        withSort
          ? `<select class="sort">
              <option value="name" ${this._sort === "name" ? "selected" : ""}>Titre A→Z</option>
              <option value="artist" ${this._sort === "artist" ? "selected" : ""}>Artiste A→Z</option>
              <option value="year" ${this._sort === "year" ? "selected" : ""}>Année (récent)</option>
            </select>`
          : ""
      }
      <button class="icon" data-action="refresh" title="Actualiser la bibliothèque">${icon("refresh", 20)}</button>
    </div>`;
  }

  _letters(items, keyOf) {
    const present = new Set(items.map((i) => letterOf(keyOf(i))));
    return `<div class="letters">${LETTERS.map((l) =>
      present.has(l) ? `<button data-action="letter" data-letter="${l}">${l}</button>` : `<span>${l}</span>`,
    ).join("")}</div>`;
  }

  _jumpTo(letter) {
    const list = this._currentList || [];
    const keyOf = this._currentKey || ((i) => i.name);
    const index = list.findIndex((i) => letterOf(keyOf(i)) === letter);
    if (index < 0) return;
    const target = () => this._root.querySelector(`[data-pos="${index}"]`);
    const go = () => target()?.scrollIntoView({ block: "start", behavior: "smooth" });
    if (index >= this._shown) {
      this._shown = index + PAGE;
      this._render(true).then(go);
    } else go();
  }

  _albumTile(album, pos) {
    const cover = this._cover("album", album.id);
    return `<div class="tile" ${pos !== undefined ? `data-pos="${pos}"` : ""}>
      <button class="art" data-action="open-album" data-id="${album.id}" data-menu="album"
        data-name="${esc(album.name)}" data-sub="${esc(album.artist)}" style="--h:${hue(album.name)}">
        <span class="ph">${esc(initials(album.name))}</span>
        ${cover ? `<img loading="lazy" src="${esc(cover)}" alt="">` : ""}
      </button>
      <button class="fab" data-action="play-album" data-id="${album.id}" data-name="${esc(album.name)}" title="Lire l'album">${icon("play", 22)}</button>
      <div class="t1" title="${esc(album.name)}">${esc(album.name)}</div>
      <div class="t2">${esc(album.artist)}${album.year ? ` · ${esc(album.year)}` : ""}</div>
    </div>`;
  }

  _trackRow(track, i, opts = {}) {
    const fmt = [track.format, track.bits && track.rate ? `${track.bits}/${track.rate / 1000}` : ""]
      .filter(Boolean)
      .join(" ");
    const action = opts.action || "play-track";
    const extra = opts.album ? `data-album="${opts.album}"` : "";
    const menu = opts.menu === false ? "" : `data-menu="track" data-sub="${esc(track.artist)}"`;
    const row = `<button class="track" data-action="${action}" data-id="${track.id}" data-index="${i}" data-type="${esc(track.type ?? 1)}" ${extra} ${menu}
        data-name="${esc(track.title)}" data-title="${esc(track.title)}">
      <span class="num">${opts.cover ? `<img loading="lazy" src="${esc(this._cover("track", track.id))}" alt="">` : esc(track.number ?? i + 1)}</span>
      <span class="tt"><span class="t1">${esc(track.title)}</span>
        ${opts.showArtist && track.artist ? `<span class="t2">${esc([track.artist, opts.showAlbum ? track.album : ""].filter(Boolean).join(" · "))}</span>` : ""}</span>
      ${fmt ? `<span class="fmt">${esc(fmt)}</span>` : ""}
      <span class="dur">${duration(track.duration)}</span>
    </button>`;
    if (!opts.removable) return row;
    return `<div class="qrow ${opts.current ? "current" : ""}">${row}
      <button class="icon remove" data-action="queue-remove" data-id="${track.id}" title="Retirer de la file">${icon("close", 18)}</button></div>`;
  }

  async _view_albums() {
    const albums = await this._loadAlbums();
    const q = fold(this._filter);
    let list = q ? albums.filter((a) => fold(`${a.name} ${a.artist}`).includes(q)) : [...albums];
    const keyOf = this._sort === "artist" ? (a) => a.artist : (a) => a.name;
    if (this._sort === "year") list.sort((a, b) => (b.year || "").localeCompare(a.year || "") || collator.compare(a.name, b.name));
    else list.sort((a, b) => byKey(keyOf(a), keyOf(b)) || byKey(a.name, b.name));
    this._currentList = list;
    this._currentKey = keyOf;
    const shown = list.slice(0, this._shown);
    return { head: this._toolbar("Filtrer les albums…", true), body: `
      <div class="count">${list.length} album${list.length > 1 ? "s" : ""}</div>
      <div class="with-letters">
        <div class="grid">${shown.map((a, i) => this._albumTile(a, i)).join("")}</div>
        ${this._sort !== "year" ? this._letters(list, keyOf) : ""}
      </div>
      ${list.length > shown.length ? `<button class="more" data-action="more">Afficher plus</button>` : ""}` };
  }

  async _view_artists() {
    const artists = await this._loadArtists();
    const q = fold(this._filter);
    const list = (q ? artists.filter((a) => fold(a.name).includes(q)) : [...artists]).sort((a, b) =>
      byKey(a.name, b.name),
    );
    this._currentList = list;
    this._currentKey = (a) => a.name;
    const shown = list.slice(0, this._shown);
    return { head: this._toolbar("Filtrer les artistes…", false), body: `
      <div class="count">${list.length} artiste${list.length > 1 ? "s" : ""}</div>
      <div class="with-letters">
        <div class="artists">${shown
          .map(
            (a, i) => `<button class="artist" data-pos="${i}" data-action="open-artist" data-id="${a.id}" data-name="${esc(a.name)}">
              <span class="avatar" style="--h:${hue(a.name)}">${esc(initials(a.name))}</span><span>${esc(a.name)}</span></button>`,
          )
          .join("")}</div>
        ${this._letters(list, (a) => a.name)}
      </div>
      ${list.length > shown.length ? `<button class="more" data-action="more">Afficher plus</button>` : ""}` };
  }

  async _view_artist(top) {
    const { albums } = await this._ws("artist", { artist_id: top.artist.id });
    albums.sort((a, b) => (a.year || "").localeCompare(b.year || "") || collator.compare(a.name, b.name));
    return `<div class="hero small"><span class="avatar big" style="--h:${hue(top.artist.name)}">${esc(initials(top.artist.name))}</span>
        <div><div class="h1">${esc(top.artist.name)}</div><div class="t2">${albums.length} album${albums.length > 1 ? "s" : ""}</div></div></div>
      <div class="grid">${albums.map((a) => this._albumTile(a)).join("")}</div>`;
  }

  async _view_album(top) {
    const { tracks } = await this._ws("album", { album_id: top.album.id });
    const album = { ...top.album };
    if (!album.name && tracks[0]) album.name = tracks[0].album;
    if (!album.artist && tracks[0]) album.artist = tracks[0].artist;
    const total = tracks.reduce((s, t) => s + (t.duration || 0), 0);
    const formats = [...new Set(tracks.map((t) => [t.format, t.bits && t.rate ? `${t.bits} bits / ${t.rate / 1000} kHz` : ""].filter(Boolean).join(" ")))];
    const discs = new Set(tracks.map((t) => t.disc || 1));
    const several = discs.size > 1;
    let lastDisc = null;
    const rows = tracks
      .map((t, i) => {
        let head = "";
        if (several && t.disc !== lastDisc) {
          lastDisc = t.disc;
          head = `<div class="disc">Disque ${esc(t.disc || 1)}</div>`;
        }
        const various = t.artist && album.artist && collator.compare(t.artist, album.artist) !== 0;
        return head + this._trackRow(t, i, { action: "play-album-track", album: album.id, showArtist: various });
      })
      .join("");
    const cover = this._cover("album", album.id);
    return `<div class="hero">
        <div class="art big" style="--h:${hue(album.name)}"><span class="ph">${esc(initials(album.name))}</span>
          ${cover ? `<img src="${esc(cover)}" alt="">` : ""}</div>
        <div class="hero-text">
          <div class="h1">${esc(album.name)}</div>
          <button class="link" data-action="open-artist" data-name="${esc(album.artist)}">${esc(album.artist)}</button>
          <div class="t2">${[album.year, `${tracks.length} piste${tracks.length > 1 ? "s" : ""}`, duration(total)].filter(Boolean).map(esc).join(" · ")}</div>
          ${formats.length === 1 && formats[0] ? `<div class="badge">${esc(formats[0])}</div>` : ""}
          <div class="actions">
            <button class="primary" data-action="play-album" data-id="${album.id}" data-name="${esc(album.name)}">${icon("play", 20)}Lire</button>
          </div>
        </div>
      </div>
      <div class="tracks">${rows || `<div class="empty">Aucune piste</div>`}</div>`;
  }

  async _view_search() {
    const q = this._filter.trim();
    const head = this._toolbar("Albums, artistes, morceaux…", false);
    const done = (body) => ({ head, body });
    if (!q) return done(`<div class="empty">${icon("search", 40)}<div>Tapez au moins deux lettres</div></div>`);
    if (q.length < 2) return done("");
    const fq = fold(q);
    const [albums, artists, found] = await Promise.all([
      this._loadAlbums(),
      this._loadArtists(),
      this._ws("search", { query: q }),
    ]);
    const albumHits = albums.filter((a) => fold(`${a.name} ${a.artist}`).includes(fq)).slice(0, 24);
    const artistHits = artists.filter((a) => fold(a.name).includes(fq)).slice(0, 24);
    const tracks = found.tracks || [];
    let html = "";
    if (artistHits.length)
      html += `<h3>Artistes</h3><div class="chips">${artistHits
        .map((a) => `<button class="chip" data-action="open-artist" data-id="${a.id}" data-name="${esc(a.name)}"><span class="avatar" style="--h:${hue(a.name)}">${esc(initials(a.name))}</span>${esc(a.name)}</button>`)
        .join("")}</div>`;
    if (albumHits.length) html += `<h3>Albums</h3><div class="row">${albumHits.map((a) => this._albumTile(a)).join("")}</div>`;
    if (tracks.length)
      html += `<h3>Morceaux</h3><div class="tracks">${tracks
        .map((t, i) => this._trackRow(t, i, { cover: true, showArtist: true, showAlbum: true }))
        .join("")}</div>`;
    if (!artistHits.length && !albumHits.length && !tracks.length) html += `<div class="empty">Aucun résultat pour « ${esc(q)} »</div>`;
    return done(html);
  }

  async _view_queue() {
    const result = await this._ws("queue");
    const tracks = result.tracks || [];
    if (!tracks.length)
      return `<div class="empty">${icon("note", 40)}<div>La file d'attente est vide</div>
        <div class="hint">Appui long sur un album ou un morceau pour l'ajouter</div></div>`;
    const where = result.index === null || result.index === undefined ? "" : ` · piste ${result.index + 1}`;
    return `<div class="qhead"><span class="count">${esc(
      `${tracks.length} morceau${tracks.length > 1 ? "x" : ""}${where}`,
    )}</span><button class="secondary small" data-action="queue-clear">Vider</button></div>
      <div class="tracks">${tracks
        .map((t, i) =>
          this._trackRow(t, i, {
            action: "play-queue",
            cover: true,
            showArtist: true,
            showAlbum: true,
            menu: false,
            removable: true,
            current: i === result.index,
          }),
        )
        .join("")}</div>`;
  }
}

const STYLE = `
:host { display:block; -webkit-touch-callout:none; }
/* Long press on a cover: no "save image" menu on iOS, no text selection. */
img { -webkit-touch-callout:none; -webkit-user-drag:none; user-select:none; pointer-events:none; }
button, .tile, .track, .artist { -webkit-user-select:none; user-select:none; -webkit-touch-callout:none; }
ha-card { overflow:hidden; position:relative; display:flex; flex-direction:column; }
button { font:inherit; color:inherit; background:none; border:0; padding:0; cursor:pointer; text-align:left; }
svg { fill:currentColor; flex:none; }
.now { display:flex; align-items:center; gap:12px; padding:12px 16px; border-bottom:1px solid var(--divider-color); }
.np-cover, .np-cover img, .np-cover .ph { width:56px; height:56px; border-radius:8px; flex:none; object-fit:cover; }
.np-cover .ph { display:flex; align-items:center; justify-content:center; background:var(--secondary-background-color); color:var(--secondary-text-color); }
.np-text { flex:1; min-width:0; }
.np-title { font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.np-sub { color:var(--secondary-text-color); font-size:.9em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.np-progress { height:3px; background:var(--divider-color); border-radius:2px; margin-top:8px; overflow:hidden; }
.np-progress .bar { height:100%; width:0; background:var(--primary-color); transition:width 1s linear; }
.np-ctrl { display:flex; align-items:center; gap:4px; }
.np-ctrl button { width:40px; height:40px; border-radius:50%; display:flex; align-items:center; justify-content:center; }
.np-ctrl button:hover { background:var(--secondary-background-color); }
.np-ctrl .main { width:48px; height:48px; background:var(--primary-color); color:var(--text-primary-color, #fff); }
.np-ctrl .main:hover { background:var(--primary-color); filter:brightness(1.1); }
.np-vol { display:flex; align-items:center; gap:6px; color:var(--secondary-text-color); }
.np-vol input { width:110px; accent-color:var(--primary-color); }
.np-empty { color:var(--error-color); }
.tabs { display:flex; gap:4px; padding:0 12px; border-bottom:1px solid var(--divider-color); overflow-x:auto; }
.tabs button { padding:12px 12px 10px; border-bottom:3px solid transparent; color:var(--secondary-text-color); font-weight:500; white-space:nowrap; }
.tabs button.active { color:var(--primary-color); border-bottom-color:var(--primary-color); }
.body { overflow-y:auto; padding:12px 16px 24px; box-sizing:border-box; }
.toolbar { display:flex; gap:8px; align-items:center; margin-bottom:8px; }
.field { flex:1; display:flex; align-items:center; gap:6px; padding:0 10px; height:40px; border-radius:20px; background:var(--secondary-background-color); color:var(--secondary-text-color); }
.field input { flex:1; border:0; outline:0; background:none; font:inherit; color:var(--primary-text-color); min-width:0; }
.sort { height:40px; border-radius:20px; border:0; padding:0 12px; font:inherit; background:var(--secondary-background-color); color:var(--primary-text-color); }
.icon { width:40px; height:40px; border-radius:50%; display:flex; align-items:center; justify-content:center; color:var(--secondary-text-color); }
.icon:hover { background:var(--secondary-background-color); }
.count { color:var(--secondary-text-color); font-size:.85em; margin:4px 0 10px; }
.with-letters { display:flex; gap:8px; align-items:flex-start; }
.with-letters > :first-child { flex:1; min-width:0; }
.letters { position:sticky; top:0; display:flex; flex-direction:column; font-size:11px; line-height:1.45; text-align:center; user-select:none; }
.letters button { color:var(--primary-color); font-weight:600; padding:0 4px; text-align:center; }
.letters span { color:var(--disabled-text-color, #aaa); padding:0 4px; }
.grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(132px, 1fr)); gap:16px 14px; }
.row { display:grid; grid-auto-flow:column; grid-auto-columns:132px; gap:14px; overflow-x:auto; padding-bottom:6px; }
.tile { position:relative; min-width:0; }
.art { position:relative; display:block; width:100%; aspect-ratio:1; border-radius:8px; overflow:hidden; background:hsl(var(--h) 35% 42%); box-shadow:0 1px 3px rgba(0,0,0,.25); }
.art .ph { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; color:#fff; font-size:28px; font-weight:600; opacity:.85; }
.art img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
.art img.broken { display:none; }
.fab { position:absolute; right:8px; top:calc(100% - 92px); width:44px; height:44px; border-radius:50%; display:flex; align-items:center; justify-content:center; background:var(--primary-color); color:var(--text-primary-color, #fff); box-shadow:0 2px 6px rgba(0,0,0,.35); opacity:0; transform:translateY(6px); transition:all .15s; }
.tile:hover .fab, .fab:focus-visible { opacity:1; transform:none; }
@media (hover:none) { .fab { opacity:.92; transform:none; width:38px; height:38px; } }
.t1 { font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.tile .t1 { margin-top:8px; font-size:.92em; }
.t2 { color:var(--secondary-text-color); font-size:.82em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.more { display:block; margin:16px auto 0; padding:8px 18px; border-radius:18px; background:var(--secondary-background-color); }
.artists { display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:4px 12px; }
.artist, .chip { display:flex; align-items:center; gap:10px; padding:6px; border-radius:8px; min-width:0; }
.artist span:last-child { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.artist:hover, .track:hover, .chip:hover { background:var(--secondary-background-color); }
.avatar { width:40px; height:40px; border-radius:50%; flex:none; display:flex; align-items:center; justify-content:center; background:hsl(var(--h) 35% 45%); color:#fff; font-weight:600; font-size:.9em; }
.avatar.big { width:96px; height:96px; font-size:32px; }
.chips { display:flex; flex-wrap:wrap; gap:6px; }
.chip { padding:4px 12px 4px 4px; border-radius:24px; background:var(--secondary-background-color); }
.chip .avatar { width:30px; height:30px; font-size:.75em; }
h3 { margin:18px 0 8px; font-size:1em; }
.backbar { display:flex; align-items:center; gap:10px; margin:-4px 0 10px; }
.backbar button { display:flex; align-items:center; gap:6px; padding:6px 12px 6px 8px; border-radius:18px; background:var(--secondary-background-color); }
.crumb { color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.hero { display:flex; gap:20px; align-items:flex-end; margin-bottom:16px; }
.hero.small { align-items:center; }
.art.big { width:200px; flex:none; }
.hero-text { min-width:0; }
.h1 { font-size:1.6em; font-weight:700; line-height:1.2; margin-bottom:4px; }
.link { color:var(--primary-color); font-weight:500; margin-bottom:4px; }
.badge { display:inline-block; margin-top:6px; padding:2px 8px; border-radius:10px; font-size:.75em; background:var(--secondary-background-color); color:var(--secondary-text-color); }
.actions { display:flex; gap:10px; margin-top:14px; flex-wrap:wrap; }
.actions button { display:flex; align-items:center; gap:6px; padding:9px 18px 9px 14px; border-radius:20px; font-weight:500; }
.primary { background:var(--primary-color); color:var(--text-primary-color, #fff); }
.secondary { background:var(--secondary-background-color); }
.tracks { display:flex; flex-direction:column; }
.track { display:flex; align-items:center; gap:12px; padding:8px; border-radius:8px; width:100%; box-sizing:border-box; }
.track .num { width:32px; flex:none; text-align:center; color:var(--secondary-text-color); font-variant-numeric:tabular-nums; }
.track .num img { width:36px; height:36px; border-radius:4px; object-fit:cover; display:block; background:var(--secondary-background-color); }
.track .num img.broken { visibility:hidden; }
.track .tt { flex:1; min-width:0; display:flex; flex-direction:column; }
.track .fmt { font-size:.72em; color:var(--secondary-text-color); border:1px solid var(--divider-color); border-radius:8px; padding:1px 6px; white-space:nowrap; }
.track .dur { color:var(--secondary-text-color); font-variant-numeric:tabular-nums; font-size:.9em; width:44px; text-align:right; }
.track.playing { color:var(--primary-color); }
.track.playing .t1 { font-weight:700; }
.disc { margin:14px 8px 4px; font-weight:600; color:var(--secondary-text-color); font-size:.85em; text-transform:uppercase; letter-spacing:.04em; }
.empty, .loading { display:flex; flex-direction:column; align-items:center; gap:8px; padding:40px 0; color:var(--secondary-text-color); text-align:center; }
.error { color:var(--error-color); }
.menu { position:absolute; inset:0; z-index:5; display:flex; align-items:center; justify-content:center; background:rgba(0,0,0,.45); }
.menu[hidden] { display:none; }
.sheet { width:min(420px, 92%); border-radius:16px; overflow:hidden; background:var(--card-background-color, #fff); box-shadow:0 8px 30px rgba(0,0,0,.4); }
.sheet-head { padding:16px 20px 12px; border-bottom:1px solid var(--divider-color); }
.sheet-head .t1 { font-size:1.05em; }
.sheet button { display:flex; align-items:center; justify-content:space-between; width:100%; padding:16px 20px; font-size:1.05em; border-bottom:1px solid var(--divider-color); }
.sheet button:last-child { border-bottom:0; }
.sheet button:hover { background:var(--secondary-background-color); }
.qhead { display:flex; align-items:center; justify-content:space-between; margin-bottom:6px; }
.qhead .count { margin:0; }
.qtitle { display:flex; align-items:baseline; gap:8px; margin:6px 0 6px; }
.qtitle .count { font-weight:400; margin:0; }
.qhead .qtitle { margin:0; }
.qhead { margin-top:0; }
.small { padding:5px 14px; border-radius:16px; font-size:.85em; }
.qrow { display:flex; align-items:center; gap:4px; border-radius:8px; }
.qrow .track { flex:1; min-width:0; }
.qrow.current { background:var(--secondary-background-color); }
.qrow.current .t1 { color:var(--primary-color); font-weight:700; }
.remove { flex:none; width:36px; height:36px; }
.hint { font-size:.85em; }
.toast { position:absolute; left:50%; bottom:16px; transform:translateX(-50%); background:var(--primary-text-color); color:var(--card-background-color, #fff); padding:8px 16px; border-radius:18px; font-size:.9em; box-shadow:0 2px 8px rgba(0,0,0,.3); max-width:80%; }
.toast.error { background:var(--error-color); color:#fff; }
@media (max-width:600px) {
  .now { flex-wrap:wrap; }
  .np-text { flex-basis:calc(100% - 70px); }
  .np-ctrl { flex:1; justify-content:center; }
  .np-vol input { width:90px; }
  .grid { grid-template-columns:repeat(auto-fill, minmax(92px, 1fr)); gap:12px 10px; }
  .art.big { width:130px; }
  .hero { gap:14px; }
  .h1 { font-size:1.25em; }
  .track .fmt { display:none; }
}
`;

/* ------------------------------------------------------------------ popup --
 * The "Browse media" buttons of Home Assistant (media control card, more-info
 * dialog) fire a "show-dialog" event for "dialog-media-player-browse". For an
 * Eversolo player, open this card in a popup instead. Pickers (action "pick",
 * used by automations and the media selector) keep the standard browser.
 */
const BROWSE_DIALOG = "dialog-media-player-browse";

const haRoot = () => document.querySelector("home-assistant");

const isEversolo = (hass, entityId) =>
  !!entityId && hass?.entities?.[entityId]?.platform === "eversolo";

class EversoloLibraryPopup {
  static open(entityId) {
    EversoloLibraryPopup.close();
    const hass = haRoot()?.hass;
    if (!hass) return false;
    // A native modal <dialog> sits in the top layer, above Home Assistant dialogs.
    const overlay = document.createElement("dialog");
    overlay.id = "eversolo-library-popup";
    overlay.innerHTML = `
      <style>
        #eversolo-library-popup { padding:0; border:0; background:none; max-width:none; max-height:none; overflow:visible;
          animation:evs-fade .15s ease-out; }
        #eversolo-library-popup::backdrop { background:rgba(0,0,0,.45); }
        #eversolo-library-popup .frame { position:relative; width:min(1100px, 96vw); max-height:94vh;
          display:flex; flex-direction:column; border-radius:var(--ha-dialog-border-radius, 24px); overflow:hidden;
          background:var(--card-background-color, #fff); box-shadow:0 12px 40px rgba(0,0,0,.4); }
        #eversolo-library-popup .frame:focus { outline:none; }
        #eversolo-library-popup .bar { display:flex; align-items:center; gap:8px; padding:6px 8px 0 16px; }
        #eversolo-library-popup .bar .title { flex:1; font-size:1.1em; font-weight:500; color:var(--primary-text-color); }
        #eversolo-library-popup .bar button { font:inherit; border:0; background:none; cursor:pointer; color:var(--secondary-text-color);
          border-radius:18px; padding:8px 12px; }
        #eversolo-library-popup .bar button:hover { background:var(--secondary-background-color); }
        #eversolo-library-popup .bar .close { width:40px; height:40px; padding:0; border-radius:50%; font-size:22px; line-height:40px; }
        #eversolo-library-popup eversolo-library-card { --ha-card-box-shadow:none; }
        @media (max-width:600px) {
          #eversolo-library-popup .frame { width:100vw; max-height:none; height:100dvh; border-radius:0; box-sizing:border-box;
            padding-top:env(safe-area-inset-top); padding-bottom:env(safe-area-inset-bottom); }
          #eversolo-library-popup .bar { padding:8px 8px 4px 16px; }
          #eversolo-library-popup .bar .close { width:44px; height:44px; line-height:44px; font-size:24px;
            background:var(--secondary-background-color); color:var(--primary-text-color); }
        }
        @keyframes evs-fade { from { opacity:0 } to { opacity:1 } }
      </style>
      <div class="frame" tabindex="-1" autofocus aria-label="Bibliothèque">
        <div class="bar">
          <span class="title">Bibliothèque</span>
          <button class="close" title="Fermer" aria-label="Fermer">✕</button>
        </div>
      </div>`;
    const card = document.createElement("eversolo-library-card");
    const small = window.matchMedia("(max-width:600px)").matches;
    card.setConfig({
      entity: entityId,
      height: small
        ? "calc(100dvh - 240px - env(safe-area-inset-top) - env(safe-area-inset-bottom))"
        : "min(640px, calc(94vh - 200px))",
      popup: true,
    });
    card.hass = hass;
    overlay.querySelector(".frame").appendChild(card);
    const close = () => EversoloLibraryPopup.close();
    overlay.addEventListener("click", (ev) => {
      if (ev.target === overlay) close();
    });
    overlay.querySelector(".close").addEventListener("click", close);
    overlay.addEventListener("cancel", (ev) => {
      ev.preventDefault();
      close();
    });
    // Keep the card's Home Assistant state current while the popup is open.
    const timer = setInterval(() => {
      const current = haRoot()?.hass;
      if (current && current !== card.hass) card.hass = current;
    }, 500);
    EversoloLibraryPopup._cleanup = () => {
      clearInterval(timer);
      if (overlay.open) overlay.close();
      overlay.remove();
    };
    document.body.appendChild(overlay);
    overlay.showModal();
    return true;
  }

  static close() {
    EversoloLibraryPopup._cleanup?.();
    EversoloLibraryPopup._cleanup = null;
  }
}

const interceptBrowseDialog = (ev) => {
  const detail = ev.detail;
  if (!detail || detail.dialogTag !== BROWSE_DIALOG) return;
  const params = detail.dialogParams || {};
  if (params.action && params.action !== "play") return;
  if (!isEversolo(haRoot()?.hass, params.entityId)) return;
  if (EversoloLibraryPopup.open(params.entityId)) {
    ev.stopImmediatePropagation();
    ev.stopPropagation();
  }
};

if (!customElements.get("eversolo-library-card")) {
  customElements.define("eversolo-library-card", EversoloLibraryCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "eversolo-library-card",
    name: "Bibliothèque Eversolo",
    description: "Albums, artistes et recherche dans la musique locale d'un streamer Eversolo",
    preview: false,
  });
  // Capture phase on window runs before Home Assistant's own dialog manager.
  window.addEventListener("show-dialog", interceptBrowseDialog, true);
  console.info(`%c EVERSOLO-LIBRARY-CARD %c ${CARD_VERSION} `, "background:#03a9f4;color:#fff", "");
}
