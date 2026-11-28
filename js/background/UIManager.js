/**
 * UIManager - Handles UI launch and management logic
 */
import { ConfigService } from "../services/ConfigService.js";
import Logger from "../logger.js";
import Utils from "../utils.js";

const NID_TASK_STOPPED = "NID_TASK_STOPPED";
const POPUP_UI_INDEX = "ui/ariang/popup.html";
const DEFAULT_UI_INDEX = "ui/ariang/index.html";

export class UIManager {
    #uiWindowId = 0;    // track the popup window opened by openInWindow
    #uiWindowBounds = null; // cache last known bounds before window close
    #isOpeningWindow = false; // flag to prevent race conditions during window creation
    #uiWindowFocused = false; // whether the UI window has been focused at least once
    #isClosingWindow = false; // flag to prevent duplicate close calls

    // Hold listener references so they can be removed later
    #windowRemovedListener = null;

    constructor() {
        this.configService = ConfigService.getInstance();
        this.#initWindowListeners();
        this.#restoreUIWindowState();
    }

    /**
     * Restore UI window state on event-page wake-up
     */
    async #restoreUIWindowState() {
        try {
            const indexUrl = chrome.runtime.getURL(DEFAULT_UI_INDEX);
            const tabs = await chrome.tabs.query({ url: indexUrl, windowType: 'popup' });
            if (tabs?.length > 0) {
                const win = await chrome.windows.get(tabs[0].windowId);
                if (win.type === 'popup') {
                    this.#uiWindowId = win.id;
                    this.#uiWindowFocused = win.focused;
                    this.#rememberWindowBounds(win);
                }
            }
        } catch {
            // Ignore if window lookup fails
        }
    }

    /**
     * Handle window focus change and auto-close UI window if configured
     * @param {number} windowId - Newly focused window ID or WINDOW_ID_NONE
     */
    async handleWindowFocusChange(windowId) {
        const config = await this.configService.init();
        if (config.webUIOpenStyle !== "window") {
            return;
        }

        // If the UI window gained focus, confirm focused and release opening lock immediately
        if (this.#uiWindowId && windowId === this.#uiWindowId) {
            this.#uiWindowFocused = true;
            this.#isOpeningWindow = false;
            return;
        }

        // Skip other focus events during initial window opening
        if (this.#isOpeningWindow) {
            return;
        }

        // Recover the popup window after an event-page wake-up.
        if (!this.#uiWindowId) {
            await this.#restoreUIWindowState();
        }

        // If UI window had been focused and now focus changed to another window or desktop
        if (this.#uiWindowId && this.#uiWindowFocused && windowId !== this.#uiWindowId) {
            if (this.#isClosingWindow) return;
            this.#isClosingWindow = true;
            try {
                this.#rememberWindowBounds(await chrome.windows.get(this.#uiWindowId));
                if (config.windowBlurClose) await chrome.windows.remove(this.#uiWindowId);
            } catch (error) {
                Logger.warn("Failed to close UI window on blur:", error);
            } finally {
                this.#isClosingWindow = false;
            }
        }
    }

    /**
     * Launch UI
     * @param {Object|string} info - Tab info, download item or notification ID
     */
    async launchUI(info) {
        const config = await this.configService.init();
        const index = config.webUIOpenStyle === "popup" ? POPUP_UI_INDEX : DEFAULT_UI_INDEX;
        const indexUrl = chrome.runtime.getURL(index);
        const webUiUrl = await this.#buildWebUiUrl(indexUrl, info);
        if (config.webUIOpenStyle === "sidebar" && webUiUrl === indexUrl) return;

        let incognito = info?.incognito;
        let windowId = info?.windowId;
        if (windowId == null) {
            let win = await chrome.windows.getLastFocused();
            if (incognito != null && win.incognito !== incognito) {
                win = (await chrome.windows.getAll()).find(win => win.incognito === incognito);
                if (!win) throw new Error("No matching window for AriaNg");
            }
            windowId = win.id;
            incognito = win.incognito;
        }

        if (config.webUIOpenStyle === "sidebar") {
            // Update the destination only; the toolbar click is what opens the sidebar.
            await browser.sidebarAction.setPanel({ windowId, panel: webUiUrl });
        } else if (config.webUIOpenStyle === "popup") {
            await chrome.action.setPopup({ windowId, popup: webUiUrl });
            try {
                await chrome.action.openPopup({ windowId });
            } finally {
                await chrome.action.setPopup({ windowId, popup: null });
            }
        } else {
            await this.#openInTabOrWindow(indexUrl, webUiUrl, windowId, incognito);
        }
    }

    /**
     * Build WebUI URL
     */
    async #buildWebUiUrl(baseUrl, info) {
        // Launch from notification
        if (typeof info === "string" && info.startsWith(NID_TASK_STOPPED)) {
            const gid = info.slice(NID_TASK_STOPPED.length) || '';
            return baseUrl + (gid ? "#!/task/detail/" + gid : "#!/stopped");
        }

        // Launch for new task
        if (info?.hasOwnProperty("filename") && info.url) {
            return await this.#buildNewTaskUrl(baseUrl + "#!", info);
        }

        // Default URL
        return baseUrl;
    }

    /**
     * Build new task URL
     */
    async #buildNewTaskUrl(baseUrl, downloadItem) {
        let url = baseUrl + "/new?url=" + encodeURIComponent(btoa(encodeURI(downloadItem.url)));

        // Add referrer
        if (downloadItem.referrer &&
            downloadItem.referrer !== "" &&
            downloadItem.referrer !== "about:blank") {
            url += "&referer=" + encodeURIComponent(downloadItem.referrer);
        }

        // Add header
        const header = await this.#buildHeader(downloadItem);
        if (header) {
            url += "&header=" + encodeURIComponent(header);
        }

        // Add filename
        if (downloadItem.filename) {
            url += "&filename=" + encodeURIComponent(downloadItem.filename);
        }

        // Add dir
        if (downloadItem.dir) {
            url += "&dir=" + encodeURIComponent(downloadItem.dir);
        }

        return url;
    }

    /**
     * Build request header
     */
    async #buildHeader(downloadItem) {
        let header = "User-Agent: " + (downloadItem.requestHeaders?.userAgent || navigator.userAgent);

        const cookies = await Utils.getCookies(downloadItem);
        if (cookies.length > 0) {
            header += "\nCookie: " + cookies.join(";");
        }

        return header;
    }

    /**
     * Open in tab or window
     */
    async #openInTabOrWindow(index, webUiUrl, windowId, incognito) {
        const config = this.configService.get();
        const windowType = config.webUIOpenStyle === "window" ? "popup" : "normal";
        const candidate = (await chrome.tabs.query({ url: index, windowType }))
            .find(tab => tab.incognito === Boolean(incognito));

        if (candidate) {
            await chrome.windows.update(candidate.windowId, { focused: true });
            const prop = { active: true };
            if (webUiUrl !== index) prop.url = webUiUrl;
            await chrome.tabs.update(candidate.id, prop);
            if (config.webUIOpenStyle === "window") {
                this.#uiWindowId = candidate.windowId;
                this.#uiWindowFocused = true;
            }
            return;
        }

        if (config.webUIOpenStyle === "window") {
            await this.#openInWindow(webUiUrl, incognito);
        } else {
            await chrome.tabs.create({ url: webUiUrl, windowId });
        }
    }

    /**
     * Validate window bounds
     */
    #isValidBounds(bounds) {
        if (!bounds || typeof bounds !== 'object') {
            return false;
        }

        // Check if width and height are valid positive numbers (using type coercion)
        if (bounds.width != null && bounds.width <= 0) {
            return false;
        }
        if (bounds.height != null && bounds.height <= 0) {
            return false;
        }

        return true;
    }

    /**
     * Open in window
     */
    async #openInWindow(url, incognito) {
        const savedBounds = this.configService.get('uiWindowBounds');
        const validBounds = this.#isValidBounds(savedBounds) ? savedBounds : null;
        const defaultProps = { url, type: 'popup', incognito, width: 1024, height: 600 };
        const windowProps = validBounds ? { ...defaultProps, ...validBounds } : defaultProps;

        this.#isOpeningWindow = true;
        this.#uiWindowFocused = false;

        let win;
        try {
            win = await chrome.windows.create(windowProps);
        } catch {
            // Fallback to default bounds if saved bounds are rejected (e.g. off-screen)
            try {
                win = await chrome.windows.create(defaultProps);
            } catch (error) {
                this.#isOpeningWindow = false;
                Logger.error("Failed to create UI window:", error);
                throw error;
            }
        }
        this.#uiWindowId = win.id;
        this.#rememberWindowBounds(win);
        await chrome.windows.update(win.id, { focused: true });

        // Short debounce to ensure window has opened, focused, and settled
        setTimeout(() => {
            this.#isOpeningWindow = false;
            this.#uiWindowFocused = true;
        }, 150);
    }

    #rememberWindowBounds(win) {
        const { left, top, width, height } = win;
        this.#uiWindowBounds = { left, top, width, height };
    }

    /**
     * Initialize window listeners based on current config,
     * then subscribe to webUIOpenStyle changes.
     */
    #initWindowListeners() {
        if (this.configService.get('webUIOpenStyle') === 'window') {
            this.#registerWindowListener();
        }

        // Dynamically register/unregister on style change
        this.configService.subscribe('webUIOpenStyle', (value) => {
            if (value === 'window') {
                this.#registerWindowListener();
            } else {
                this.#unregisterWindowListener();
            }
        });
    }

    /**
     * Register the close listener for the popup window.
     * Safe to call multiple times - skips if already registered.
     */
    #registerWindowListener() {
        if (this.#windowRemovedListener) return;

        /* Persist bounds via ConfigService when popup window closes */
        this.#windowRemovedListener = (windowId) => {
            if (windowId !== this.#uiWindowId) return;
            if (this.#uiWindowBounds) {
                this.configService.set({ uiWindowBounds: this.#uiWindowBounds });
            }
            this.#uiWindowId = 0;
            this.#uiWindowBounds = null;
            this.#uiWindowFocused = false;
            this.#isOpeningWindow = false;
            this.#isClosingWindow = false;
        };
        chrome.windows.onRemoved.addListener(this.#windowRemovedListener);
    }

    /**
     * Unregister the popup close listener.
     */
    #unregisterWindowListener() {
        if (this.#windowRemovedListener) {
            chrome.windows.onRemoved.removeListener(this.#windowRemovedListener);
            this.#windowRemovedListener = null;
        }
    }
}
