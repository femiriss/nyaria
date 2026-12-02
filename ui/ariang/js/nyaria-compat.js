// Nyaria: small compatibility layer for running stock AriaNg inside the extension.
(function () {
    var OPTIONS_KEY = "AriaNg.Options";
    var incognito = chrome.extension.inIncognitoContext;

    // AngularJS prefixes links outside its scheme allowlist with "unsafe:".
    // AriaNg's in-app links resolve to this extension's moz-extension: origin, so
    // allow that origin only, on top of AngularJS's default schemes.
    var origin = window.location.origin.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
    var allowed = new RegExp("^\\s*(?:(?:https?|s?ftp|mailto|tel|file):|" + origin + "\\/)");

    angular.module("ariaNg").config(["$compileProvider", "$provide", function ($compileProvider, $provide) {
        $compileProvider.aHrefSanitizationWhitelist(allowed);

        // Private windows get their own localStorage, so keep a copy of the
        // AriaNg options in extension storage for them to start from.
        if (incognito) return;
        $provide.decorator("ariaNgStorageService", ["$delegate", function ($delegate) {
            var set = $delegate.set;
            $delegate.set = function (key, value) {
                var result = set.apply(this, arguments);
                if (key === "Options") chrome.storage.local.set({ ariaNgOptions: value });
                return result;
            };
            return $delegate;
        }]);
    }]);

    if (!incognito) {
        var stored = localStorage.getItem(OPTIONS_KEY);
        if (stored) chrome.storage.local.set({ ariaNgOptions: JSON.parse(stored) });
        return;
    }

    // In a private window, load the options before AngularJS bootstraps.
    var windowName = window.name;
    window.name = "NG_DEFER_BOOTSTRAP!" + windowName;
    chrome.storage.local.get("ariaNgOptions").then(function (items) {
        if (items.ariaNgOptions) localStorage.setItem(OPTIONS_KEY, JSON.stringify(items.ariaNgOptions));
    }).finally(function () {
        if (angular.resumeBootstrap) {
            angular.resumeBootstrap();
        } else {
            window.name = windowName;
        }
    });
})();
