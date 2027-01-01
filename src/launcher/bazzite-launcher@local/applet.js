// Bazzite Launcher: a KDE Kickoff-style menu for Cinnamon.
const Applet = imports.ui.applet;
const AppFavorites = imports.ui.appFavorites;
const AccountsService = imports.gi.AccountsService;
const Cinnamon = imports.gi.Cinnamon;
const Clutter = imports.gi.Clutter;
const CMenu = imports.gi.CMenu;
const DND = imports.ui.dnd;
const DocInfo = imports.misc.docInfo;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const GnomeSession = imports.misc.gnomeSession;
const Main = imports.ui.main;
const Mainloop = imports.mainloop;
const Pango = imports.gi.Pango;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const SignalManager = imports.misc.signalManager;
const St = imports.gi.St;
const Util = imports.misc.util;

const UUID = "bazzite-launcher@local";
const COLUMNS = 4;
const MIN_W = 560, MAX_W = 1100, MIN_H = 400, MAX_H = 1000;
const MAX_RESULTS = 40;

// Cinnamon menu category -> [KDE name, icon]
const CATEGORIES = {
    "Accessories":    ["Utilities", "applications-utilities"],
    "Administration": ["System", "applications-system"],
    "Development":    ["Development", "applications-development"],
    "Education":      ["Education", "applications-education"],
    "Games":          ["Games", "applications-games"],
    "Graphics":       ["Graphics", "applications-graphics"],
    "Internet":       ["Internet", "applications-internet"],
    "Multimedia":     ["Multimedia", "applications-multimedia"],
    "Office":         ["Office", "applications-office"],
    "Other":          ["Lost & Found", "applications-other"],
    "Preferences":    ["Settings", "preferences-system"],
    "Science":        ["Science", "applications-science"],
};

const appsys = Cinnamon.AppSystem.get_default();
let ICONS = "";

function lineIcon(name, size = 22) {
    return new St.Icon({
        gicon: new Gio.FileIcon({ file: Gio.file_new_for_path(`${ICONS}/${name}-symbolic.svg`) }),
        icon_size: size,
        icon_type: St.IconType.SYMBOLIC,
        style_class: "kickoff-line-icon",
    });
}

function normalize(s) {
    return (s || "").normalize("NFKD").replace(/\p{Grapheme_Extend}/gu, "").toLowerCase();
}

function byName(a, b) {
    return a.get_name().localeCompare(b.get_name(), undefined, { sensitivity: "base", ignorePunctuation: true });
}

function label(text, style, wrap = false) {
    const l = new St.Label({ text, style_class: style });
    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    if (wrap) {
        l.clutter_text.line_wrap = true;
        l.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        l.clutter_text.line_alignment = Pango.Alignment.CENTER;
    }
    return l;
}

// One clickable thing: an app tile, a list row, a category, a footer button.
class Item {
    constructor(launcher, { style, vertical = false, activate, menu = null, app = null, name = "" }) {
        this.launcher = launcher;
        this.app = app;
        this.name = name;
        this.activate = activate;
        this.menuEntries = menu;
        this.isDraggableApp = !!app;
        this.actor = new St.BoxLayout({ style_class: style, vertical, reactive: true, track_hover: true });
        this.actor._delegate = this;
        this.actor.accessible_name = name;
        this.actor.connect("button-release-event", (a, event) => {
            const button = event.get_button();
            if (button === 1) {
                this.activate();
                return Clutter.EVENT_STOP;
            }
            if (button === 3 && this.menuEntries) {
                const [x, y] = event.get_coords();
                this.launcher.openPopup(this.menuEntries(), x, y);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        if (app) {
            this._draggable = DND.makeDraggable(this.actor);
        }
    }

    setSelected(on) {
        if (on) this.actor.add_style_pseudo_class("selected");
        else this.actor.remove_style_pseudo_class("selected");
    }

    // Used when dragging an app to the panel or to another favorite
    get_app_id() { return this.app.get_id(); }
    getDragActor() { return this.app.create_icon_texture(48); }
    getDragActorSource() { return this.actor; }

    handleDragOver(source) {
        return this.isFavorite && source.isDraggableApp && source !== this
            ? DND.DragMotionResult.MOVE_DROP : DND.DragMotionResult.NO_DROP;
    }

    acceptDrop(source) {
        if (!this.isFavorite || !source.isDraggableApp || source === this) return false;
        const favorites = AppFavorites.getAppFavorites();
        const position = favorites._getIds().indexOf(this.app.get_id());
        const id = source.get_app_id();
        Mainloop.idle_add(() => {
            if (favorites.isFavorite(id)) favorites.moveFavoriteToPos(id, position);
            else favorites.addFavoriteAtPos(id, position);
            return GLib.SOURCE_REMOVE;
        });
        return true;
    }
}

class LauncherMenu extends Applet.AppletPopupMenu {
    constructor(launcher, orientation) {
        super(launcher, orientation);
    }

    _onKeyPressEvent(actor, event) {
        return this.launcher.onKey(event);
    }
}

class BazziteLauncher extends Applet.IconApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);
        ICONS = `${metadata.path}/icons`;
        this.orientation = orientation;
        this.setAllowedLayout(Applet.AllowedLayout.BOTH);
        this.actor.add_style_class_name("kickoff-button");
        this.set_applet_tooltip("Application Launcher");

        this.signals = new SignalManager.SignalManager(null);
        this.pages = new Map();     // key -> { actor, items, columns }
        this.sideItems = [];
        this.tab = "apps";
        this.pageKey = null;
        this.zone = "content";
        this.index = 0;
        this.popup = null;
        this.pinned = false;
        this.stale = true;
        this.refreshId = 0;
        this.hoverId = 0;

        this.settings = new Settings.AppletSettings(this, UUID, instanceId);
        this.settings.bind("overlay-key", "overlayKey", () => this._updateHotkey());
        this.settings.bind("category-hover", "categoryHover");
        this.settings.bind("icon-size", "iconSize", () => this._updateIcon());
        this.settings.bind("popup-width", "popupWidth");
        this.settings.bind("popup-height", "popupHeight");
        this.settings.bind("usage", "usage");

        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new LauncherMenu(this, orientation);
        this.menu.setCustomStyleClass("kickoff-background");
        this.menuManager.addMenu(this.menu);
        this.signals.connect(this.menu, "open-state-changed", (m, open) => this._onOpenChanged(open));

        this.session = new GnomeSession.SessionManager();
        this._build();
        this._updateIcon();
        this._updateHotkey();

        const edit = new PopupMenu.PopupIconMenuItem("Edit Applications…", "xsi-document-edit", St.IconType.SYMBOLIC);
        edit.connect("activate", () => Util.spawnCommandLine("cinnamon-menu-editor"));
        this._applet_context_menu.addMenuItem(edit);

        this.signals.connect(appsys, "installed-changed", () => this._markStale());
        this.signals.connect(AppFavorites.getAppFavorites(), "changed", () => this._onFavoritesChanged());
        this.signals.connect(St.TextureCache.get_default(), "icon-theme-changed", () => this._markStale());
        this.signals.connect(Main.placesManager, "places-updated", () => this._markStale());
        this.docs = DocInfo.getDocManager();
        this.signals.connect(this.docs, "changed", () => this._markStale());

        this._resizer = new Applet.PopupResizeHandler(this.menu.actor,
            () => this.orientation,
            (w, h) => this._onResized(w, h),
            () => this.popupWidth * global.ui_scale,
            () => this.popupHeight * global.ui_scale);
    }

    // ---- Panel button ------------------------------------------------------

    _updateIcon() {
        this.set_applet_icon_path(`${ICONS}/bazzite-logo.svg`);
        this._applet_icon.icon_size = this.iconSize;
    }

    on_panel_icon_size_changed() { if (this._applet_icon) this._applet_icon.icon_size = this.iconSize; }

    on_orientation_changed(orientation) { this.orientation = orientation; }

    _updateHotkey() {
        Main.keybindingManager.addXletHotKey(this, "overlay-key", this.overlayKey, () => {
            if (!Main.overview.visible && !Main.expo.visible) this._toggle();
        });
    }

    on_applet_clicked() { this._toggle(); }

    _toggle() {
        if (this.menu.isOpen) this.menu.close(true);
        else this.menu.open(true);
    }

    on_applet_removed_from_panel() {
        Main.keybindingManager.removeXletHotKey(this, "overlay-key");
        if (this.refreshId) Mainloop.source_remove(this.refreshId);
        this._cancelHover();
        this.signals.disconnectAllSignals();
        if (this.pinned) Main.layoutManager.untrackChrome(this.menu.actor);
        this.settings.finalize();
        this.menu.destroy();
    }

    // ---- Window layout -----------------------------------------------------

    _build() {
        const section = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(section);

        this.root = new St.Widget({ layout_manager: new Clutter.BinLayout(), style_class: "kickoff-root" });
        section.actor.add(this.root, { expand: true, x_fill: true, y_fill: true });

        this.main = new St.BoxLayout({ vertical: true, style_class: "kickoff", x_expand: true, y_expand: true });
        this.root.add_child(this.main);
        this._setSize(this.popupWidth, this.popupHeight);

        // Header: user on the left, search and two buttons on the right
        const header = new St.BoxLayout({ style_class: "kickoff-header" });
        this.main.add(header, { x_fill: true });

        this.userItem = new Item(this, {
            style: "kickoff-user", name: "User Manager",
            activate: () => this._run(() => Util.spawnCommandLine("cinnamon-settings user")),
        });
        this.avatar = new St.Bin({ style_class: "kickoff-avatar" });
        this.userItem.actor.add(this.avatar, { y_fill: false, y_align: St.Align.MIDDLE });
        this.userLabel = label(GLib.get_user_name(), "kickoff-user-label");
        this.userItem.actor.add(this.userLabel, { expand: true, y_fill: false, y_align: St.Align.MIDDLE });
        header.add(this.userItem.actor, { y_fill: false, y_align: St.Align.MIDDLE });
        this.user = AccountsService.UserManager.get_default().get_user(GLib.get_user_name());
        this.signals.connect(this.user, "notify::is-loaded", () => this._updateUser());
        this.signals.connect(this.user, "changed", () => this._updateUser());
        this._updateUser();

        this.search = new St.Entry({ style_class: "kickoff-search", hint_text: "Search…", track_hover: true, can_focus: true });
        this.search.set_primary_icon(lineIcon("edit-find", 16));
        header.add(this.search, { expand: true, x_fill: true, y_fill: false, y_align: St.Align.MIDDLE });
        this.search.clutter_text.connect("text-changed", () => this._onSearch());
        this.search.clutter_text.connect("key-press-event", (a, event) => this.onKey(event));

        const configure = new Item(this, {
            style: "kickoff-tool", name: "Configure",
            activate: () => { this._close(); this.configureApplet(); },
        });
        configure.actor.add_actor(lineIcon("configure", 22));
        header.add(configure.actor, { y_fill: false, y_align: St.Align.MIDDLE });
        this.pinItem = new Item(this, { style: "kickoff-tool", name: "Keep Open", activate: () => this._setPinned(!this.pinned) });
        this.pinItem.actor.add_actor(lineIcon("window-pin", 22));
        header.add(this.pinItem.actor, { y_fill: false, y_align: St.Align.MIDDLE });

        // Body: categories | apps
        const body = new St.BoxLayout({ style_class: "kickoff-body" });
        this.main.add(body, { expand: true, x_fill: true, y_fill: true });
        this.sideBox = new St.BoxLayout({ vertical: true, style_class: "kickoff-side" });
        this.sideScroll = this._scroll(this.sideBox, "kickoff-side-scroll");
        body.add(this.sideScroll, { y_fill: true });
        body.add(new St.Bin({ style_class: "kickoff-divider" }), { y_fill: true });
        this.contentBox = new St.BoxLayout({ vertical: true, style_class: "kickoff-content" });
        this.contentScroll = this._scroll(this.contentBox, "kickoff-content-scroll");
        body.add(this.contentScroll, { expand: true, x_fill: true, y_fill: true });

        // Footer: tabs on the left, power on the right
        const footer = new St.BoxLayout({ style_class: "kickoff-footer" });
        this.main.add(footer, { x_fill: true });
        this.footerItems = [];
        const addFooter = (name, icon, style, activate) => {
            const item = new Item(this, { style, name, activate });
            item.actor.add(lineIcon(icon, 22), { y_fill: false, y_align: St.Align.MIDDLE });
            item.actor.add(new St.Label({ text: name }), { y_fill: false, y_align: St.Align.MIDDLE });
            footer.add(item.actor, { y_fill: true });
            this.footerItems.push(item);
            return item;
        };
        this.appsTab = addFooter("Applications", "applications-all", "kickoff-tab", () => this._setTab("apps"));
        this.placesTab = addFooter("Places", "compass", "kickoff-tab", () => this._setTab("places"));
        footer.add(new St.Bin(), { expand: true });
        addFooter("Sleep", "system-suspend", "kickoff-power", () => this._run(() => this._suspend()));
        addFooter("Restart", "system-reboot", "kickoff-power",
            () => this._run(() => Util.spawnCommandLine("cinnamon-session-quit --reboot")));
        addFooter("Shut Down", "system-shutdown", "kickoff-power",
            () => this._run(() => this.session.ShutdownRemote()));
        this.sessionItem = addFooter("Session", "system-log-out", "kickoff-power", () => this._openSessionPopup());
        this.sessionItem.actor.add(lineIcon("go-down", 14), { y_fill: false, y_align: St.Align.MIDDLE });

        // Right-click and Session popups live above everything, inside the menu
        this.catcher = new St.Bin({ reactive: true, x_expand: true, y_expand: true, visible: false });
        this.catcher.connect("button-release-event", () => { this.closePopup(); return Clutter.EVENT_STOP; });
        this.root.add_child(this.catcher);
    }

    _scroll(child, style) {
        const view = new St.ScrollView({ style_class: style });
        view.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
        view.add_actor(child);
        const bar = view.get_vscroll_bar();
        bar.connect("scroll-start", () => { this.menu.passEvents = true; });
        bar.connect("scroll-stop", () => { this.menu.passEvents = false; });
        return view;
    }

    _setSize(w, h) {
        // A fixed size keeps the window steady while pages change
        this.main.set_size(w * global.ui_scale, h * global.ui_scale);
    }

    _onResized(width, height) {
        const w = (width / global.ui_scale).clamp(MIN_W, MAX_W);
        const h = (height / global.ui_scale).clamp(MIN_H, MAX_H);
        if (!this._resizer.resizingInProgress) {
            this.popupWidth = w;
            this.popupHeight = h;
        }
        this._setSize(w, h);
    }

    _updateUser() {
        const name = this.user.get_real_name() || GLib.get_user_name();
        this.userLabel.set_text(name);
        const file = this.user.get_icon_file();
        const own = [file, `${GLib.get_home_dir()}/.face`].find(f => f && GLib.file_test(f, GLib.FileTest.EXISTS));
        if (own) {
            this.avatar.set_child(null);
            this.avatar.style = `background-image: url("${own}"); background-size: cover; border: none;`;
        } else {
            this.avatar.style = null;
            this.avatar.set_child(new St.Label({ text: name.charAt(0).toUpperCase(), style_class: "kickoff-avatar-letter" }));
        }
    }

    // ---- Opening, closing, pinning -----------------------------------------

    _onOpenChanged(open) {
        if (open) {
            this.actor.add_style_pseudo_class("active");
            if (this.stale) this._refresh();
            this.search.set_text("");
            this._setTab("apps");
            global.stage.set_key_focus(this.search);
        } else {
            this.actor.remove_style_pseudo_class("active");
            this.closePopup();
            this._cancelHover();
        }
    }

    _close() {
        if (!this.pinned) this.menu.close(true);
    }

    _run(action) {
        this._close();
        action();
    }

    // A pinned launcher stays open and does not block other windows
    _setPinned(on) {
        if (on === this.pinned) return;
        this.menu.close(false);
        this.pinned = on;
        if (on) {
            this.menuManager.removeMenu(this.menu);
            Main.layoutManager.trackChrome(this.menu.actor, { affectsInputRegion: true, affectsStruts: false });
            this.pinItem.actor.add_style_pseudo_class("checked");
        } else {
            Main.layoutManager.untrackChrome(this.menu.actor);
            this.menuManager = new PopupMenu.PopupMenuManager(this);
            this.menuManager.addMenu(this.menu);
            this.pinItem.actor.remove_style_pseudo_class("checked");
        }
        this.menu.open(false);
    }

    _suspend() {
        Gio.DBus.system.call("org.freedesktop.login1", "/org/freedesktop/login1",
            "org.freedesktop.login1.Manager", "Suspend", new GLib.Variant("(b)", [true]),
            null, Gio.DBusCallFlags.NONE, -1, null, (bus, result) => {
                try { bus.call_finish(result); }
                catch (e) { Main.notifyError("Could not sleep", e.message); }
            });
    }

    _openSessionPopup() {
        const entries = [
            { name: "Lock", icon: "system-lock-screen", run: () => this._run(() => Util.spawnCommandLine("cinnamon-screensaver-command --lock")) },
            { name: "Log Out", icon: "system-log-out", run: () => this._run(() => this.session.LogoutRemote(0)) },
        ];
        if (GLib.find_program_in_path("dm-tool"))
            entries.push({ name: "Switch User", icon: "system-switch-user", run: () => this._run(() => Util.spawnCommandLine("dm-tool switch-to-greeter")) });
        const [x, y] = this.sessionItem.actor.get_transformed_position();
        this.openPopup(entries, x, y, true);
    }

    // ---- Data --------------------------------------------------------------

    // Changes elsewhere are picked up the next time the launcher opens, so the
    // page never jumps while someone is using it.
    _markStale() { this.stale = true; }

    // Favorites are edited from inside the launcher, so show those at once
    _onFavoritesChanged() {
        if (!this.menu.isOpen) return this._markStale();
        if (this.refreshId) return;
        this.refreshId = Mainloop.idle_add(() => {
            this.refreshId = 0;
            if (this.pageKey === "favorites") {
                this.pages.get("favorites").actor.destroy();
                this.pages.delete("favorites");
                this._showPage("favorites");
            } else this._dropPage("favorites");
            return GLib.SOURCE_REMOVE;
        });
    }

    _refresh() {
        this.stale = false;
        this._loadApps();
        this.contentBox.destroy_all_children();
        this.pages.clear();
        this.pageKey = null;
        this.selected = null;
    }

    _loadApps() {
        const all = new Map();
        this.categories = [];
        const walk = (dir, list) => {
            const iter = dir.iter();
            let type;
            while ((type = iter.next()) !== CMenu.TreeItemType.INVALID) {
                if (type === CMenu.TreeItemType.ENTRY) {
                    const app = appsys.lookup_app(iter.get_entry().get_desktop_file_id());
                    if (!app || app.get_nodisplay()) continue;
                    list.add(app);
                    all.set(app.get_id(), app);
                } else if (type === CMenu.TreeItemType.DIRECTORY) {
                    walk(iter.get_directory(), list);
                }
            }
        };
        const iter = appsys.get_tree().get_root_directory().iter();
        let type;
        while ((type = iter.next()) !== CMenu.TreeItemType.INVALID) {
            if (type !== CMenu.TreeItemType.DIRECTORY) continue;
            const dir = iter.get_directory();
            if (dir.get_is_nodisplay()) continue;
            const apps = new Set();
            walk(dir, apps);
            if (!apps.size) continue;
            const [name, icon] = CATEGORIES[dir.get_menu_id()] || [dir.get_name(), "applications-other"];
            this.categories.push({ key: `cat:${dir.get_menu_id()}`, name, icon, apps: [...apps].sort(byName) });
        }
        this.categories.sort((a, b) => a.name.localeCompare(b.name));
        this.apps = [...all.values()].sort(byName);
    }

    // ---- Left column -------------------------------------------------------

    _setTab(tab) {
        this.tab = tab;
        this.appsTab.actor.remove_style_pseudo_class("checked");
        this.placesTab.actor.remove_style_pseudo_class("checked");
        (tab === "apps" ? this.appsTab : this.placesTab).actor.add_style_pseudo_class("checked");
        if (this.search.get_text()) this.search.set_text("");
        this._buildSide();
        this._showPage(tab === "apps" ? "favorites" : "computer");
    }

    _buildSide() {
        this._cancelHover();
        this.sideBox.destroy_all_children();
        this.sideItems = [];
        const add = (key, name, icon) => {
            const item = new Item(this, { style: "kickoff-category", name, activate: () => { this.zone = "content"; this._showPage(key); } });
            item.key = key;
            item.actor.add(lineIcon(icon, 22), { y_fill: false, y_align: St.Align.MIDDLE });
            item.actor.add(label(name, "kickoff-category-label"), { expand: true, y_fill: false, y_align: St.Align.MIDDLE });
            item.actor.connect("enter-event", () => this._onSideHover(key));
            item.actor.connect("leave-event", () => this._cancelHover());
            this.sideBox.add(item.actor, { x_fill: true });
            this.sideItems.push(item);
        };
        if (this.tab === "apps") {
            add("favorites", "Favorites", "bookmarks");
            add("all", "All Applications", "applications-all");
            this.sideBox.add(new St.Bin({ style_class: "kickoff-separator" }), { x_fill: true });
            for (const c of this.categories) add(c.key, c.name, c.icon);
        } else {
            add("computer", "Computer", "computer");
            add("history", "History", "view-history");
            add("frequent", "Frequently Used", "clock");
        }
    }

    _onSideHover(key) {
        if (!this.categoryHover || key === this.pageKey) return;
        this._cancelHover();
        this.hoverId = Mainloop.timeout_add(120, () => {
            this.hoverId = 0;
            this._showPage(key);
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelHover() {
        if (this.hoverId) Mainloop.source_remove(this.hoverId);
        this.hoverId = 0;
    }

    // ---- Right side --------------------------------------------------------

    _showPage(key) {
        if (!this.pages.has(key)) this.pages.set(key, this._buildPage(key));
        for (const [k, p] of this.pages) p.actor.visible = k === key;
        this.pageKey = key;
        for (const item of this.sideItems) {
            if (item.key === key) {
                item.actor.add_style_pseudo_class("checked");
                this._scrollTo(this.sideScroll, item);
            } else item.actor.remove_style_pseudo_class("checked");
        }
        this.contentScroll.get_vscroll_bar().get_adjustment().set_value(0);
        this._select(0, false);
    }

    _buildPage(key) {
        if (key === "favorites") return this._gridPage(AppFavorites.getAppFavorites().getFavorites());
        if (key === "all") return this._listPage(this.apps.map(a => this._appRow(a)), true);
        if (key.startsWith("cat:")) {
            const category = this.categories.find(c => c.key === key);
            return this._listPage(category ? category.apps.map(a => this._appRow(a)) : []);
        }
        if (key === "computer") return this._listPage(this._computerRows());
        if (key === "history") return this._listPage(this._recentRows(30), false, "No recent files");
        if (key === "frequent") {
            const used = Object.entries(this.usage || {}).sort((a, b) => b[1] - a[1])
                .map(([id]) => appsys.lookup_app(id)).filter(a => a).slice(0, 15);
            return this._listPage(used.map(a => this._appRow(a)), false, "Apps you open from here will appear in this list");
        }
        return this._listPage([]);
    }

    _page(items, columns) {
        const actor = new St.BoxLayout({ vertical: true });
        this.contentBox.add(actor, { x_fill: true });
        items.forEach((item, i) => item.actor.connect("motion-event", () => {
            if (this.index !== i || this.zone !== "content") this._select(i, false);
            return Clutter.EVENT_PROPAGATE;
        }));
        return { actor, items, columns };
    }

    _gridPage(apps) {
        const items = apps.map(app => {
            const item = this._appItem(app, "kickoff-tile", true);
            item.isFavorite = true;
            item.actor.add(this._appIcon(app, 48), { x_fill: false, x_align: St.Align.MIDDLE });
            item.actor.add(label(app.get_name(), "kickoff-tile-label", true), { expand: true, x_fill: true, y_fill: false, y_align: St.Align.START });
            return item;
        });
        const page = this._page(items, COLUMNS);
        for (let i = 0; i < items.length; i += COLUMNS) {
            const row = new St.BoxLayout({ style_class: "kickoff-row" });
            items.slice(i, i + COLUMNS).forEach(it => row.add(it.actor));
            page.actor.add(row);
        }
        return page;
    }

    _listPage(items, headers = false, empty = "") {
        const page = this._page(items, 1);
        let letter = null;
        for (const item of items) {
            if (headers) {
                const first = normalize(item.name).charAt(0).toUpperCase();
                const group = /\p{L}/u.test(first) ? first : "#";
                if (group !== letter) {
                    page.actor.add(new St.Label({ text: group, style_class: "kickoff-letter" }));
                    letter = group;
                }
            }
            page.actor.add(item.actor, { x_fill: true });
        }
        if (!items.length && empty) page.actor.add(new St.Label({ text: empty, style_class: "kickoff-empty" }));
        return page;
    }

    _appIcon(app, size) {
        const icon = app.create_icon_texture(size);
        return icon || new St.Icon({ icon_name: "application-x-executable", icon_size: size, icon_type: St.IconType.FULLCOLOR });
    }

    _appItem(app, style, vertical) {
        return new Item(this, {
            style, vertical, app, name: app.get_name(),
            activate: () => this._launch(app),
            menu: () => this._appMenu(app),
        });
    }

    _appRow(app) {
        const item = this._appItem(app, "kickoff-row-item", false);
        item.actor.add(this._appIcon(app, 24), { y_fill: false, y_align: St.Align.MIDDLE });
        item.actor.add(label(app.get_name(), "kickoff-row-label"), { expand: true, y_fill: false, y_align: St.Align.MIDDLE });
        return item;
    }

    _plainRow(name, icon, activate) {
        const item = new Item(this, { style: "kickoff-row-item", name, activate: () => this._run(activate) });
        if (icon) item.actor.add(icon, { y_fill: false, y_align: St.Align.MIDDLE });
        item.actor.add(label(name, "kickoff-row-label"), { expand: true, y_fill: false, y_align: St.Align.MIDDLE });
        return item;
    }

    _computerRows() {
        const m = Main.placesManager;
        return [...m.getDefaultPlaces(), ...m.getBookmarks(), ...m.getMounts()]
            .map(p => this._plainRow(p.name, p.iconFactory(24), () => p.launch()));
    }

    _recentRows(limit, match = null) {
        return this.docs._infosByTimestamp
            .filter(d => !match || normalize(d.name).includes(match)).slice(0, limit)
            .map(d => this._plainRow(d.name, d.createIcon(24), () => {
                try { Gio.app_info_launch_default_for_uri(d.uri, global.create_app_launch_context()); }
                catch (e) { Main.notifyError("This file is no longer available", e.message); }
            }));
    }

    _launch(app) {
        const id = app.get_id();
        this.usage = Object.assign({}, this.usage, { [id]: ((this.usage || {})[id] || 0) + 1 });
        this._dropPage("frequent");
        this._run(() => app.open_new_window(-1));
    }

    _dropPage(key) {
        const page = this.pages.get(key);
        if (!page || key === this.pageKey) return;
        page.actor.destroy();
        this.pages.delete(key);
    }

    _appMenu(app) {
        const id = app.get_id();
        const info = app.get_app_info();
        const favorites = AppFavorites.getAppFavorites();
        const entries = info.list_actions().map(action => ({
            name: info.get_action_name(action),
            run: () => this._run(() => info.launch_action(action, global.create_app_launch_context())),
        }));
        if (entries.length) entries.push(null);
        entries.push(favorites.isFavorite(id)
            ? { name: "Remove from Favorites", run: () => favorites.removeFavorite(id) }
            : { name: "Add to Favorites", run: () => favorites.addFavorite(id) });
        const taskbar = Main.AppletManager.get_role_provider(Main.AppletManager.Roles.PANEL_LAUNCHER);
        if (taskbar) entries.push({ name: "Pin to Task Manager", run: () => taskbar.acceptNewLauncher(id) });
        const file = info.get_filename();
        if (file) {
            entries.push({ name: "Add to Desktop", run: () => this._addToDesktop(file) });
            entries.push(null);
            entries.push({ name: "Edit Application…", run: () => this._run(() => Util.spawn(["cinnamon-desktop-editor", "-mlauncher", `-o${file}`])) });
            if (GLib.file_test("/usr/bin/cinnamon-remove-application", GLib.FileTest.EXISTS))
                entries.push({ name: "Uninstall…", run: () => this._run(() => Util.spawn(["/usr/bin/cinnamon-remove-application", file])) });
        }
        return entries;
    }

    _addToDesktop(path) {
        try {
            const source = Gio.file_new_for_path(path);
            const folder = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP);
            const target = Gio.file_new_for_path(`${folder}/${source.get_basename()}`);
            source.copy(target, Gio.FileCopyFlags.NONE, null, null);
            GLib.chmod ? GLib.chmod(target.get_path(), 0o755) : Util.spawn(["chmod", "755", target.get_path()]);
        } catch (e) {
            Main.notifyError("Could not add to desktop", e.message);
        }
    }

    // ---- Search ------------------------------------------------------------

    _onSearch() {
        const text = normalize(this.search.get_text().trim());
        this.pages.get("search")?.actor.destroy();
        this.pages.delete("search");
        if (!text) {
            if (this.pageKey === "search") this._showPage(this.tab === "apps" ? "favorites" : "computer");
            return;
        }
        const scored = [];
        for (const app of this.apps) {
            const name = normalize(app.get_name());
            let score = 0;
            if (name === text) score = 100;
            else if (name.startsWith(text)) score = 80;
            else if (name.split(/[\s\-_.]+/).some(w => w.startsWith(text))) score = 60;
            else if (name.includes(text)) score = 40;
            else if (normalize(app.get_keywords()).includes(text)) score = 25;
            else if (normalize(app.get_description()).includes(text)) score = 15;
            else if (normalize(app.get_id()).includes(text)) score = 10;
            if (score) scored.push([score + Math.min((this.usage || {})[app.get_id()] || 0, 9), app]);
        }
        scored.sort((a, b) => b[0] - a[0] || byName(a[1], b[1]));
        const rows = scored.slice(0, MAX_RESULTS).map(([, app]) => this._appRow(app));
        const places = this._computerRows().filter(r => normalize(r.name).includes(text));
        this.pages.set("search", this._listPage([...rows, ...places, ...this._recentRows(5, text)], false, "No matches"));
        this.zone = "content";
        this._showPage("search");
    }

    // ---- Selection and keyboard --------------------------------------------

    _items() {
        if (this.zone === "side") return this.sideItems;
        if (this.zone === "footer") return this.footerItems;
        return this.pages.get(this.pageKey)?.items || [];
    }

    _select(index, scroll = true) {
        if (this.selected && !this.selected.actor.is_finalized()) this.selected.setSelected(false);
        if (this.zone !== "content" && !scroll) this.zone = "content";
        const items = this._items();
        this.index = Math.max(0, Math.min(index, items.length - 1));
        this.selected = items[this.index] || null;
        if (!this.selected) return;
        this.selected.setSelected(true);
        if (scroll && this.zone === "content") this._scrollTo(this.contentScroll, this.selected);
    }

    _scrollTo(view, item) {
        const adjustment = view.get_vscroll_bar().get_adjustment();
        const box = item.actor.get_allocation_box();
        let top = box.y1, bottom = box.y2;
        const content = view.get_child ? view.get_child() : null;
        let parent = item.actor.get_parent();
        while (parent && parent !== this.contentBox && parent !== this.sideBox && parent !== content) {
            const p = parent.get_allocation_box();
            top += p.y1; bottom += p.y1;
            parent = parent.get_parent();
        }
        const page = adjustment.page_size;
        if (top < adjustment.value) adjustment.set_value(top);
        else if (bottom > adjustment.value + page) adjustment.set_value(bottom - page);
    }

    _enterSide() {
        this.zone = "side";
        const i = this.sideItems.findIndex(s => s.key === this.pageKey);
        this._select(i < 0 ? 0 : i);
    }

    _stepSide(delta) {
        const i = Math.max(0, Math.min(this.index + delta, this.sideItems.length - 1));
        this._showPage(this.sideItems[i].key);
        this._enterSide();
    }

    onKey(event) {
        const key = event.get_key_symbol();
        const K = Clutter;
        if (this.popup) return this._popupKey(key);
        const searching = this.pageKey === "search";
        const page = this.pages.get(this.pageKey);
        const columns = page ? page.columns : 1;

        switch (key) {
        case K.KEY_Escape:
            if (this.search.get_text()) this.search.set_text("");
            else this.menu.close(true);
            return true;
        case K.KEY_Return: case K.KEY_KP_Enter:
            if (this.zone === "side") { this.zone = "content"; this._select(0); }
            else if (this.selected) this.selected.activate();
            return true;
        case K.KEY_Tab: case K.KEY_ISO_Left_Tab: {
            const zones = searching ? ["content", "footer"] : ["content", "side", "footer"];
            const step = key === K.KEY_Tab && !(event.get_state() & K.ModifierType.SHIFT_MASK) ? 1 : zones.length - 1;
            const next = zones[(zones.indexOf(this.zone) + step) % zones.length];
            if (next === "side") this._enterSide();
            else { this.zone = next; this._select(0); }
            return true;
        }
        case K.KEY_Down:
            if (this.zone === "side") this._stepSide(1);
            else if (this.zone === "content") {
                const last = this._items().length - 1;
                const onLastRow = Math.floor(this.index / columns) === Math.floor(last / columns);
                if (!onLastRow) this._select(Math.min(this.index + columns, last));
            }
            return true;
        case K.KEY_Up:
            if (this.zone === "side") this._stepSide(-1);
            else if (this.zone === "footer") { this.zone = "content"; this._select(0); }
            else if (this.index >= columns) this._select(this.index - columns);
            return true;
        case K.KEY_Page_Down: case K.KEY_Page_Up:
            if (this.zone === "content") this._select(this.index + (key === K.KEY_Page_Down ? 10 : -10));
            return true;
        case K.KEY_Left:
            if (searching && this.zone === "content") return false;
            if (this.zone === "footer") this._select(this.index - 1);
            else if (this.zone === "content") {
                if (this.index % columns) this._select(this.index - 1);
                else this._enterSide();
            }
            return true;
        case K.KEY_Right:
            if (searching && this.zone === "content") return false;
            if (this.zone === "side") { this.zone = "content"; this._select(0); }
            else if (this.zone === "footer" || columns > 1) this._select(this.index + 1);
            return true;
        case K.KEY_Menu:
            if (this.zone === "content" && this.selected?.menuEntries) {
                const [x, y] = this.selected.actor.get_transformed_position();
                this.openPopup(this.selected.menuEntries(), x + 40, y + 24);
            }
            return true;
        }
        return false;
    }

    // ---- Small popups (right-click, Session) --------------------------------

    openPopup(entries, stageX, stageY, above = false) {
        this.closePopup();
        const box = new St.BoxLayout({ vertical: true, style_class: "kickoff-popup", reactive: true });
        const items = [];
        for (const entry of entries) {
            if (!entry) {
                box.add(new St.Bin({ style_class: "kickoff-popup-separator" }), { x_fill: true });
                continue;
            }
            const item = new Item(this, { style: "kickoff-popup-item", name: entry.name, activate: () => { this.closePopup(); entry.run(); } });
            if (entry.icon) item.actor.add(lineIcon(entry.icon, 16), { y_fill: false, y_align: St.Align.MIDDLE });
            item.actor.add(new St.Label({ text: entry.name }), { expand: true, y_fill: false, y_align: St.Align.MIDDLE });
            item.actor.connect("enter-event", () => this._popupSelect(items.indexOf(item)));
            box.add(item.actor, { x_fill: true });
            items.push(item);
        }
        this.catcher.show();
        this.root.add_child(box);
        this.popup = { box, items, index: -1 };
        const [, , w, h] = box.get_preferred_size();
        const [rx, ry] = this.root.get_transformed_position();
        let x = stageX - rx, y = above ? stageY - ry - h : stageY - ry;
        x = Math.max(4, Math.min(x, this.root.width - w - 4));
        y = Math.max(4, Math.min(y, this.root.height - h - 4));
        box.set_position(Math.round(x), Math.round(y));
    }

    closePopup() {
        if (!this.popup) return;
        this.popup.box.destroy();
        this.popup = null;
        this.catcher.hide();
        if (this.menu.isOpen) global.stage.set_key_focus(this.search);
    }

    _popupSelect(index) {
        const p = this.popup;
        if (!p) return;
        p.items.forEach((item, i) => item.setSelected(i === index));
        p.index = index;
    }

    _popupKey(key) {
        const p = this.popup, n = p.items.length;
        if (key === Clutter.KEY_Down) this._popupSelect((p.index + 1) % n);
        else if (key === Clutter.KEY_Up) this._popupSelect((p.index - 1 + n) % n);
        else if (key === Clutter.KEY_Return || key === Clutter.KEY_KP_Enter) { if (p.items[p.index]) p.items[p.index].activate(); }
        else this.closePopup();
        return true;
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new BazziteLauncher(metadata, orientation, panelHeight, instanceId);
}
