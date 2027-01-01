// Bazzite Desktop: makes Cinnamon's panel and popups behave like KDE Plasma 6.
//  - The panel floats, and docks to the screen edge while a window is maximized.
//  - Menus open with a small gap from the panel.
//  - Windows show their app icon at the left of the title bar.
//  - The clock shows a large time above a small date.
const Applet = imports.ui.applet;
const Cinnamon = imports.gi.Cinnamon;
const AppletManager = imports.ui.appletManager;
const Main = imports.ui.main;
const Mainloop = imports.mainloop;
const Meta = imports.gi.Meta;
const Panel = imports.ui.panel;
const PopupMenu = imports.ui.popupMenu;
const SignalManager = imports.misc.signalManager;
const GLib = imports.gi.GLib;

const GAP = 8;
const CALENDAR = "calendar@cinnamon.org";

let signals = null;
let timer = 0;
let original = {};

function panels() {
    return Main.panelManager ? Main.panelManager.panels.filter(p => p && p.actor) : [];
}

function isHorizontal(panel) {
    return panel.panelPosition === Panel.PanelLoc.top || panel.panelPosition === Panel.PanelLoc.bottom;
}

function hasMaximizedWindow(monitorIndex) {
    const workspace = global.workspace_manager.get_active_workspace();
    return global.get_window_actors().some(actor => {
        const w = actor.meta_window;
        return w && !w.minimized && w.showing_on_its_workspace() && w.get_monitor() === monitorIndex
            && w.get_window_type() === Meta.WindowType.NORMAL
            && w.located_on_workspace(workspace)
            && (w.maximized_vertically || w.get_maximized() === Meta.MaximizeFlags.BOTH);
    });
}

function update() {
    timer = 0;
    global.get_window_actors().forEach(addTitleIcon);
    for (const panel of panels()) {
        if (!isHorizontal(panel)) continue;
        panel.actor.add_style_class_name("bazzite-panel");
        if (hasMaximizedWindow(panel.monitorIndex)) panel.actor.add_style_class_name("bazzite-docked");
        else panel.actor.remove_style_class_name("bazzite-docked");
    }
    return GLib.SOURCE_REMOVE;
}

function queueUpdate() {
    if (timer) Mainloop.source_remove(timer);
    timer = Mainloop.timeout_add(60, update);
}

function calculatePosition() {
    let [x, y] = original.calculatePosition.call(this);
    const source = this.getPanel();
    const panel = source && panels().find(p => p.actor === source);
    if (!panel || !isHorizontal(panel)) return [x, y];

    const gap = GAP * global.ui_scale;
    const monitor = Main.layoutManager.monitors[panel.monitorIndex];
    const [, , width] = this.actor.get_preferred_size();
    x = Math.max(monitor.x + gap, Math.min(x, monitor.x + monitor.width - width - gap));
    y = panel.panelPosition === Panel.PanelLoc.bottom ? Math.max(monitor.y, y - gap) : y + gap;
    return [Math.round(x), Math.round(y)];
}

// ---- App icon in title bars ----

const ICON_SIZE = 18;

function placeTitleIcon(title) {
    const { window, icon } = title;
    const frame = window.get_frame_rect(), buffer = window.get_buffer_rect();
    const size = ICON_SIZE * global.ui_scale, height = 30 * global.ui_scale;
    icon.visible = !window.fullscreen && window.decorated;
    icon.set_position(frame.x - buffer.x + 9 * global.ui_scale,
                      frame.y - buffer.y + Math.round((height - size) / 2));
}

function addTitleIcon(actor) {
    if (actor._bazziteTitle) return;
    const window = actor.meta_window;
    if (!window || !window.decorated || window.is_client_decorated()) return;
    const app = Cinnamon.WindowTracker.get_default().get_window_app(window);
    const icon = app ? app.create_icon_texture_for_window(ICON_SIZE, window) : null;
    if (!icon) return;
    const title = { window, icon };
    actor._bazziteTitle = title;
    actor.add_child(icon);
    title.windowIds = ["size-changed", "notify::decorated"].map(name => window.connect(name, () => placeTitleIcon(title)));
    // The actor goes away with its window; stop listening before that
    title.destroyId = actor.connect("destroy", () => title.windowIds.forEach(id => window.disconnect(id)));
    placeTitleIcon(title);
}

function removeTitleIcon(actor) {
    const title = actor._bazziteTitle;
    if (!title) return;
    title.windowIds.forEach(id => title.window.disconnect(id));
    actor.disconnect(title.destroyId);
    title.icon.destroy();
    actor._bazziteTitle = null;
}

function isCalendar(applet) {
    return applet._uuid === CALENDAR || applet.constructor.name === "CinnamonCalendarApplet";
}

function twoLineLabel(setLabel) {
    return function(text) {
        if (!isCalendar(this) || !text || !text.includes("\n")) return setLabel.call(this, text);
        const [time, ...date] = text.split("\n").map(s => GLib.markup_escape_text(s, -1));
        this._applet_label.clutter_text.set_markup(
            `<span size="12500">${time}</span>\n<span size="8800">${date.join(" ")}</span>`);
    };
}

function refreshClocks() {
    for (const applet of AppletManager.getRunningInstancesForUuid(CALENDAR) || []) {
        try { applet._updateClockAndDate(); } catch (e) { global.logError(e); }
    }
}

function init() {}

function enable() {
    signals = new SignalManager.SignalManager(null);

    original.calculatePosition = PopupMenu.PopupMenu.prototype._calculatePosition;
    PopupMenu.PopupMenu.prototype._calculatePosition = calculatePosition;

    original.textLabel = Applet.TextApplet.prototype.set_applet_label;
    Applet.TextApplet.prototype.set_applet_label = twoLineLabel(original.textLabel);
    original.textIconLabel = Applet.TextIconApplet.prototype.set_applet_label;
    Applet.TextIconApplet.prototype.set_applet_label = twoLineLabel(original.textIconLabel);
    refreshClocks();

    for (const name of ["map", "destroy", "minimize", "unminimize", "size-change", "size-changed", "switch-workspace"])
        signals.connect(global.window_manager, name, queueUpdate);
    signals.connect(global.display, "restacked", queueUpdate);
    signals.connect(Main.layoutManager, "monitors-changed", queueUpdate);
    for (const key of ["panels-enabled", "panels-height"])
        signals.connect(global.settings, `changed::${key}`, queueUpdate);
    queueUpdate();
}

function disable() {
    if (timer) Mainloop.source_remove(timer);
    timer = 0;
    signals.disconnectAllSignals();
    signals = null;

    PopupMenu.PopupMenu.prototype._calculatePosition = original.calculatePosition;
    Applet.TextApplet.prototype.set_applet_label = original.textLabel;
    Applet.TextIconApplet.prototype.set_applet_label = original.textIconLabel;
    original = {};
    refreshClocks();
    global.get_window_actors().forEach(removeTitleIcon);
    for (const panel of panels()) {
        panel.actor.remove_style_class_name("bazzite-panel");
        panel.actor.remove_style_class_name("bazzite-docked");
    }
}
