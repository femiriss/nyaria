// Nyaria: AngularJS prefixes links outside its scheme allowlist with "unsafe:".
// AriaNg's in-app links resolve to this extension's moz-extension: origin, so
// allow that origin only, on top of AngularJS's default schemes.
(function () {
    var origin = window.location.origin.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
    var allowed = new RegExp("^\\s*(?:(?:https?|s?ftp|mailto|tel|file):|" + origin + "\\/)");

    angular.module("ariaNg").config(["$compileProvider", function ($compileProvider) {
        $compileProvider.aHrefSanitizationWhitelist(allowed);
    }]);
})();
