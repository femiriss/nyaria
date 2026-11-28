/**
 * EventHandler - Event handler, manages core extension event listeners
 */
import { NID_TASK_NEW, NID_TASK_STOPPED } from "./NotificationManager.js";
import { ConfigService } from "../services/ConfigService.js";
import Logger from "../logger.js";
import Utils from "../utils.js";

export class EventHandler {
    constructor(managers) {
        this.managers = managers;
        this.configService = ConfigService.getInstance();
    }

    /**
     * Register all event listeners
     */
    registerAll() {
        this.#registerActionListeners();
        this.#registerTabListeners();
        this.#registerWindowListeners();
        this.#registerNotificationListeners();
        this.#registerCommandListeners();
        this.#registerRuntimeListeners();
        const updateClickChecker = () => this.initClickChecker()
            .catch(error => Logger.warn("Could not update click checker:", error));
        chrome.permissions.onAdded.addListener(updateClickChecker);
        chrome.permissions.onRemoved.addListener(updateClickChecker);
    }

    /**
     * Register action listeners
     */
    #registerActionListeners() {
        chrome.action.onClicked.addListener((tab) => {
            // The sidebar API must run during the click, even if the event page just woke up.
            if (localStorage.getItem('webUIOpenStyle') === 'sidebar') {
                browser.sidebarAction.toggle().catch(error => Logger.warn("Could not toggle sidebar:", error));
                return;
            }
            this.managers.uiManager.launchUI(tab);
        });
    }

    /**
     * Register tab listeners
     */
    #registerTabListeners() {
        chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
            if (changeInfo.status === "loading" && tab?.active) {
                const url = tab?.url || "about:blank";
                this.managers.menuManager.setCurrentTabUrl(url);
                this.managers.menuManager.updateOptionMenu(tab);
            }
        });

        chrome.tabs.onActivated.addListener((activeInfo) => {
            chrome.tabs.get(activeInfo.tabId).then((tab) => {
                const url = tab?.url || "about:blank";
                this.managers.menuManager.setCurrentTabUrl(url);
                this.managers.menuManager.updateOptionMenu(tab);
            });
        });
    }

    /**
     * Register window listeners
     */
    #registerWindowListeners() {
        chrome.windows.onFocusChanged.addListener((windowId) => {
            this.managers.uiManager.handleWindowFocusChange(windowId);
            if (windowId === chrome.windows.WINDOW_ID_NONE) return;
            chrome.tabs.query({ windowId: windowId, active: true }).then((tabs) => {
                if (tabs?.length > 0) {
                    const url = tabs[0].url || "about:blank";
                    this.managers.menuManager.setCurrentTabUrl(url);
                    this.managers.menuManager.updateOptionMenu(tabs[0]);
                }
            });
        });
    }

    /**
     * Register notification listeners
     */
    #registerNotificationListeners() {
        chrome.notifications.onClicked.addListener((id) => {
            if (id.startsWith(NID_TASK_NEW) || id.startsWith(NID_TASK_STOPPED)) {
                this.managers.uiManager.launchUI(id);
            }
            chrome.notifications.clear(id);
        });
    }

    /**
     * Register command listeners
     */
    #registerCommandListeners() {
        chrome.commands.onCommand.addListener(async (command) => {
            if (command === "toggle-capture") {
                await this.configService.init();
                const current = this.configService.get('integration');
                await this.configService.set({ integration: !current });
            }
        });
    }

    /**
     * Register runtime listeners
     */
    #registerRuntimeListeners() {
        // Internal message listener
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            return this.#handleMessage(message, sender, sendResponse);
        });

        // Context menu click listener
        this.managers.contextMenus.onClicked.addListener((info, tab) => {
            this.managers.menuManager.handleMenuClick(info, tab);
        });
    }

    /**
     * Handle message
     */
    #handleMessage(message, sender, sendResponse) {
        if (!message || typeof message !== "object") {
            return false;
        }

        switch (message.type) {
            case "DOWNLOAD":
            case "EXPORT_ALL":
            case "DOWNLOAD_VIA_BROWSER": {
                const downloadItem = { ...Utils.getTabContext(sender.tab), ...message.data };
                downloadItem.type = message.type;
                this.configService.init()
                    .then(() => this.managers.downloadManager.download(downloadItem))
                    .then(success => sendResponse({ success }))
                    .catch(error => sendResponse({ success: false, error: error.message }));
                return true;
            }

            case "CLICK_EVENT":
                if (sender.tab) this.managers.captureManager.setAltKeyPressed(sender.tab.id, message.data?.altKeyPressed);
                return false;

            default:
                return false;
        }
    }

    /**
     * Initialize click checker (supports Alt+Click state reporting and magnet link interception)
     */
    async initClickChecker() {
        const config = await this.configService.init();
        const CS_ID = 'ALT_CLICK_CHECKER';
        const scripts = await chrome.scripting.getRegisteredContentScripts({ ids: [CS_ID] });
        const shouldRegister = Boolean(config.captureMagnet || (config.integration && config.checkClick)) &&
            await chrome.permissions.contains({ origins: ['<all_urls>'] });

        if (shouldRegister && scripts.length === 0) {
            await chrome.scripting.registerContentScripts([{
                id: CS_ID,
                matches: ['<all_urls>'],
                js: ['js/content/clickChecker.js'],
                runAt: 'document_end',
                allFrames: true
            }]);
        } else if (!shouldRegister && scripts.length !== 0) {
            await chrome.scripting.unregisterContentScripts({ ids: [CS_ID] });
        }
    }
}
