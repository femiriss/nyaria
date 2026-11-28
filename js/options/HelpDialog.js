/**
 * HelpDialog - Help dialog with shortcut cheatsheet
 */
const CLOSE_ANIMATION_FALLBACK_MS = 300;

export class HelpDialog {
    static init() {
        const dialog = document.getElementById("helpDialog");
        if (!dialog) return;

        document.getElementById("helpBtn")?.addEventListener("click", () => HelpDialog.open());
        document.getElementById("helpCloseBtn")?.addEventListener("click", () => HelpDialog.close());

        // Close on backdrop click (click target is the dialog itself, not its content)
        dialog.addEventListener("click", (e) => {
            if (e.target === dialog) HelpDialog.close();
        });

        // Replace native Esc closing with the animated one
        dialog.addEventListener("cancel", (e) => {
            e.preventDefault();
            HelpDialog.close();
        });

        // Intercept global right-click to open help dialog
        document.addEventListener("contextmenu", (e) => {
            // Allow native context menu inside text inputs/textareas for cut/copy/paste
            if (e.target.closest('input:not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"]')) {
                return;
            }
            e.preventDefault();
            HelpDialog.open();
        });

        // Keyboard shortcut: '?' to toggle help dialog when not typing in text fields
        document.addEventListener("keydown", (e) => {
            if (e.key === "?" && !e.ctrlKey && !e.altKey && !e.metaKey &&
                !e.target.closest('input:not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"]')) {
                e.preventDefault();
                if (dialog.open) {
                    HelpDialog.close();
                } else {
                    HelpDialog.open();
                }
            }
        });
    }

    /**
     * Open help dialog
     */
    static open() {
        const dialog = document.getElementById("helpDialog");
        if (!dialog || dialog.open) return;
        dialog.showModal();
    }

    /**
     * Close with exit animation
     */
    static close() {
        const dialog = document.getElementById("helpDialog");
        if (!dialog) return;
        HelpDialog.#close(dialog);
    }

    static #close(dialog) {
        if (!dialog.open || dialog.classList.contains("is-closing")) return;

        const finish = () => {
            dialog.removeEventListener("animationend", finish);
            clearTimeout(timer);
            dialog.classList.remove("is-closing");
            dialog.close();
        };
        const timer = setTimeout(finish, CLOSE_ANIMATION_FALLBACK_MS);
        dialog.addEventListener("animationend", finish);
        dialog.classList.add("is-closing");
    }
}
