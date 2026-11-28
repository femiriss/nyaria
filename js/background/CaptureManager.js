/**
 * CaptureManager - Handles download capture logic
 */
import Utils from "../utils.js";
import Logger from "../logger.js";
import { IconManager } from "../IconUtils/IconManager.js";
import { ConfigService } from "../services/ConfigService.js";
import { NID_CAPTURED_OTHERS } from "./NotificationManager.js";

const FRAME_REQUESTS = { urls: ["http://*/*", "https://*/*"], types: ["main_frame", "sub_frame"] };
const DOWNLOAD_PROTOCOL = /^(https?|ftp):/i;
const INLINE_CONTENT_TYPE = /^(text\/|image\/|audio\/|video\/|application\/(pdf|ogg|json|xml|javascript|ecmascript|[^;]+\+(json|xml))$|multipart\/x-mixed-replace$)/i;
const BYPASS_LIFETIME = 30000;

export class CaptureManager {
    #enabled = false;
    #altTabs = new Set();
    #freshTabs = new Set();
    #requests = new Map();
    #bypassUrls = new Map();

    constructor(downloadManager) {
        this.configService = ConfigService.getInstance();
        this.downloadManager = downloadManager;
    }

    registerListeners() {
        // Register synchronously so a download can wake the event page.
        chrome.webRequest.onSendHeaders.addListener(details => this.#rememberRequest(details),
            FRAME_REQUESTS, ["requestHeaders"]);
        chrome.webRequest.onHeadersReceived.addListener(details => this.#captureResponse(details),
            FRAME_REQUESTS, ["blocking", "responseHeaders"]);
        chrome.webRequest.onCompleted.addListener(({ requestId }) => this.#requests.delete(requestId), FRAME_REQUESTS);
        chrome.webRequest.onErrorOccurred.addListener(details => this.#finishCancelledRequest(details), FRAME_REQUESTS);
        chrome.downloads.onCreated.addListener(item => {
            this.#captureCreatedDownload(item).catch(error => Logger.warn("Download capture failed:", error));
        });
        chrome.tabs.onCreated.addListener(tab => {
            if (tab.openerTabId != null && (!tab.url || tab.url === "about:blank")) this.#freshTabs.add(tab.id);
        });
        chrome.tabs.onUpdated.addListener((tabId, { url }) => {
            if (url && url !== "about:blank") this.#freshTabs.delete(tabId);
        });
        chrome.tabs.onRemoved.addListener(tabId => {
            this.#freshTabs.delete(tabId);
            this.#altTabs.delete(tabId);
        });
    }

    enable() {
        this.#enabled = true;
        IconManager.turnOn();
    }

    disable() {
        this.#enabled = false;
        this.#altTabs.clear();
        IconManager.turnOff(this.configService.get('iconOffStyle'));
    }

    setAltKeyPressed(tabId, pressed) {
        if (pressed) this.#altTabs.add(tabId);
        else this.#altTabs.delete(tabId);
    }

    #rememberRequest(details) {
        if (!this.#enabled && this.configService.isReady()) return;
        const { requestId, url, requestHeaders } = details;
        const headers = {
            userAgent: this.#header(requestHeaders, "user-agent"),
            referer: this.#header(requestHeaders, "referer"),
            cookie: this.#header(requestHeaders, "cookie", "; ")
        };
        // A redirect keeps the request ID but changes the headers and URL.
        this.#requests.set(requestId, { headers, originalUrl: this.#requests.get(requestId)?.originalUrl ?? url });
    }

    async #captureResponse(details) {
        const { requestId, statusCode, method, url, responseHeaders } = details;
        if (statusCode >= 300 && statusCode < 400) return;
        const disposition = this.#header(responseHeaders, "content-disposition");
        const contentType = this.#header(responseHeaders, "content-type").split(";")[0].trim();
        const contentLength = this.#header(responseHeaders, "content-length");
        const attachment = /^\s*attachment\s*(;|$)/i.test(disposition);
        if (!attachment && (!contentType || INLINE_CONTENT_TYPE.test(contentType))) return;

        await this.configService.init();
        if (!this.#enabled) return;

        const request = this.#requests.get(requestId);
        const extensionUrl = chrome.runtime.getURL("");
        const tab = await this.#getTab(details.tabId);
        const freshTab = details.type === "main_frame" && this.#freshTabs.has(details.tabId) && tab?.url === "about:blank";
        const sourceTab = freshTab ? await this.#getTab(tab.openerTabId) : tab;
        const downloadItem = {
            ...Utils.getTabContext(tab),
            cookieStoreId: details.cookieStoreId ?? tab?.cookieStoreId,
            incognito: details.incognito ?? tab?.incognito,
            topLevelUrl: details.frameAncestors?.at(-1)?.url || sourceTab?.url || details.documentUrl || details.originUrl,
            state: "in_progress",
            url,
            filename: this.#filename(disposition, url),
            fileSize: contentLength ? Number.parseInt(contentLength, 10) : -1,
            referrer: request?.headers.referer || "",
            requestHeaders: request?.headers
        };

        if (method !== "GET" || statusCode !== 200 ||
            [details.originUrl, details.documentUrl].some(value => value?.startsWith(extensionUrl)) ||
            !this.#shouldCapture(downloadItem, sourceTab?.id)) {
            this.#rememberBypass(downloadItem.cookieStoreId, url, request?.originalUrl);
            return;
        }

        if (freshTab) this.#requests.set(requestId, { ...request, closeTabId: tab.id });
        this.#handleCapture(downloadItem).catch(error => Logger.warn("Download capture failed:", error));
        return { cancel: true };
    }

    async #finishCancelledRequest({ requestId }) {
        const closeTabId = this.#requests.get(requestId)?.closeTabId;
        this.#requests.delete(requestId);
        if (closeTabId == null) return;

        const tab = await this.#getTab(closeTabId);
        if (tab?.url === "about:blank" && this.#freshTabs.has(closeTabId)) {
            await chrome.tabs.remove(closeTabId).catch(() => {});
        }
    }

    async #captureCreatedDownload(downloadItem) {
        const url = downloadItem.finalUrl && downloadItem.finalUrl !== "about:blank"
            ? downloadItem.finalUrl : downloadItem.url;
        if (!DOWNLOAD_PROTOCOL.test(url) || downloadItem.byExtensionId === chrome.runtime.id) return;

        await this.configService.init();
        if (!this.#enabled) return;

        const tab = await this.#findDownloadTab(downloadItem);
        const item = {
            ...Utils.getTabContext(tab),
            ...downloadItem,
            cookieStoreId: downloadItem.cookieStoreId ?? tab?.cookieStoreId,
            url,
            filename: downloadItem.filename?.split(/[\\/]/).at(-1) || this.#filename("", url),
            referrer: downloadItem.referrer === "about:blank" ? "" : downloadItem.referrer,
            fileSize: Math.max(downloadItem.fileSize ?? -1, downloadItem.totalBytes ?? -1)
        };
        if (this.#isBypassed(url, item.cookieStoreId) || this.#isBypassed(downloadItem.url, item.cookieStoreId) ||
            !this.#shouldCapture(item, tab?.id)) return;

        await chrome.downloads.cancel(item.id);
        if (item.byExtensionId && this.configService.get('remindCaptureTip')) {
            const title = chrome.i18n.getMessage("RemindCaptureTip");
            const message = chrome.i18n.getMessage("RemindCaptureTipDes");
            Utils.showNotification({ title, message }, NID_CAPTURED_OTHERS)
                .catch(error => Logger.warn("Could not show capture reminder:", error));
        }
        await this.#handleCapture(item);
    }

    async #handleCapture(downloadItem) {
        const rpcItem = this.downloadManager.getRpcServer(downloadItem.url + downloadItem.filename);
        let successful = false;
        try {
            successful = await this.downloadManager.download(downloadItem, rpcItem);
        } catch (error) {
            Logger.warn("Aria2 download failed:", error);
        }

        if (successful) {
            if (downloadItem.id != null) await chrome.downloads.erase({ id: downloadItem.id });
        } else {
            // Bypass this native re-download without changing the user's capture setting.
            const { url, cookieStoreId, incognito, referrer } = downloadItem;
            const headers = referrer ? [{ name: "Referer", value: referrer }] : undefined;
            this.#rememberBypass(cookieStoreId, url);
            await chrome.downloads.download({ url, cookieStoreId, incognito, headers });
        }
    }

    #rememberBypass(storeId, ...urls) {
        const now = Date.now();
        for (const [key, expires] of this.#bypassUrls) {
            if (expires <= now) this.#bypassUrls.delete(key);
        }
        for (const url of urls) {
            if (url) this.#bypassUrls.set(this.#bypassKey(url, storeId), now + BYPASS_LIFETIME);
        }
        while (this.#bypassUrls.size > 100) this.#bypassUrls.delete(this.#bypassUrls.keys().next().value);
    }

    #isBypassed(url, storeId) {
        const now = Date.now();
        return this.#bypassUrls.get(this.#bypassKey(url, storeId)) > now ||
            this.#bypassUrls.get(this.#bypassKey(url)) > now;
    }

    #bypassKey(url, storeId = '') {
        return storeId + "\n" + url;
    }

    async #getTab(tabId) {
        if (tabId == null || tabId < 0) return;
        return chrome.tabs.get(tabId).catch(() => undefined);
    }

    async #findDownloadTab({ tabId, referrer, cookieStoreId, incognito }) {
        if (tabId != null) return this.#getTab(tabId);

        // Firefox does not always expose a source tab on the download item.
        const tabs = (await chrome.tabs.query({})).filter(tab =>
            tab.incognito === Boolean(incognito) && (!cookieStoreId || tab.cookieStoreId === cookieStoreId));
        if (referrer && referrer !== "about:blank") {
            const pickTab = matches => matches.find(tab => tab.active) || matches[0];
            const matches = tabs.filter(tab => tab.url?.split('#')[0] === referrer.split('#')[0]);
            if (matches.length) return pickTab(matches);
            const origin = new URL(referrer).origin;
            return pickTab(tabs.filter(tab => tab.url?.startsWith(origin + '/')));
        }
        const [activeTab] = await chrome.tabs.query({ lastFocusedWindow: true, active: true });
        return tabs.find(tab => tab.id === activeTab?.id);
    }

    #header(headers, name, separator = ", ") {
        return (headers ?? []).filter(header => header.name.toLowerCase() === name)
            .map(header => header.value ?? "").join(separator);
    }

    #filename(disposition, url) {
        const extended = /(?:^|;)\s*filename\*\s*=\s*UTF-8'[^']*'([^;]*)/i.exec(disposition);
        const plain = /(?:^|;)\s*filename\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^;]*))/i.exec(disposition);
        const path = Utils.getFileNameFromUrl(url);
        const decode = value => {
            try { return decodeURIComponent(value); } catch { return value; }
        };
        const filename = (extended && decode(extended[1].trim())) ||
            (plain && (plain[1]?.replace(/\\(.)/g, "$1") ?? plain[2].trim())) || decode(path);
        return filename.split(/[\\/]/).at(-1);
    }

    /**
     * Determine if download should be captured
     */
    #shouldCapture(downloadItem, tabId) {
        const config = this.configService.get();

        if (!this.#enabled || !config.integration) return false;

        // Check Alt key on the source tab, including the opener of a download-only tab.
        if (config.checkClick && this.#altTabs.delete(tabId)) return false;

        // Check download state
        if (downloadItem.error ||
            downloadItem.state !== "in_progress" ||
            !DOWNLOAD_PROTOCOL.test(downloadItem.url)) {
            return false;
        }

        // Check extension blacklist
        if (downloadItem.byExtensionId &&
            !config.allowedSites.includes(downloadItem.byExtensionId) &&
            (config.blockedSites.includes("*") ||
                config.blockedSites.includes(downloadItem.byExtensionId))) {
            return false;
        }

        const currentTabUrl = new URL(downloadItem.topLevelUrl || "about:blank");
        const url = new URL(downloadItem.referrer || downloadItem.url);

        // Check whitelist
        for (const pattern of config.allowedSites) {
            if (this.#matchRule(currentTabUrl.hostname, pattern) ||
                this.#matchRule(url.hostname, pattern)) {
                return true;
            }
        }

        // Check blacklist
        for (const pattern of config.blockedSites) {
            if (this.#matchRule(currentTabUrl.hostname, pattern) ||
                this.#matchRule(url.hostname, pattern)) {
                return false;
            }
        }

        // Check file extension whitelist
        for (const ext of config.allowedExts) {
            if (downloadItem.filename.endsWith(ext) || ext === "*") {
                return true;
            }
        }

        // Check file extension blacklist
        for (const ext of config.blockedExts) {
            if (downloadItem.filename.endsWith(ext) || ext === "*") {
                return false;
            }
        }

        // Check file size
        return downloadItem.fileSize >= config.fileSize * 1024 * 1024;
    }

    /**
     * Match rule pattern
     */
    #matchRule(str, rule) {
        return new RegExp("^" + rule.replaceAll('*', '.*') + "$").test(str);
    }
}
