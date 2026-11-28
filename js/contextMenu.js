// ContextMenus.js
/**
 * Context menu utility for the shared Firefox background page.
 */
class ContextMenu {
    create(createProperties) {
        return chrome.contextMenus.create(createProperties, () => {
            if (chrome.runtime.lastError) {
                // The menu may already exist after an event-page wake-up.
            }
        });
    }

    removeAll() {
        return chrome.contextMenus.removeAll();
    }

    update(menuId, updateProperties) {
        return chrome.contextMenus.update(menuId, updateProperties);
    }

    get onClicked() {
        return chrome.contextMenus.onClicked;
    }
}

export default ContextMenu;
