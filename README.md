# Nyaria

Nyaria is a Firefox extension that hands browser downloads over to [aria2](https://aria2.github.io/) and lets you manage them with a built-in [AriaNg](https://github.com/mayswind/AriaNg) web UI.

It is a Firefox port of [Aria2 Explorer](https://github.com/alexhua/Aria2-Explorer) by Alex Hua. Nyaria is an independent fork: it is not affiliated with or endorsed by the Aria2 Explorer project. Please report problems with Nyaria here, not upstream.

## Features

- Capture downloads and send them to aria2, filtered by site, file extension and minimum size
- Hold Alt while clicking a link to let Firefox download it instead
- Send links or every link on a page to aria2 from the context menu
- Monitor one or more aria2 servers, with speed and task counts on the toolbar badge
- Pick the RPC server automatically by URL pattern
- Open AriaNg in a tab, a window, the toolbar popup or the Firefox sidebar

## Differences from Aria2 Explorer

- **Download capture.** Firefox has no `downloads.onDeterminingFilename`, so Nyaria inspects responses with `webRequest` (`Content-Disposition`, `Content-Type`, `Content-Length`) and cancels the ones it captures. A `downloads.onCreated` listener catches anything that gets past it. Both paths use the same capture rules.
- **Request headers.** For captured responses, aria2 receives the User-Agent, Referer and Cookie headers Firefox actually sent. That keeps downloads working with `privacy.resistFingerprinting`. Cookie lookups respect containers, Total Cookie Protection and first-party isolation.
- **Sidebar.** The Chrome side panel is replaced with a Firefox sidebar. It only opens when you click the toolbar button.
- **Removed:** keep-awake (`chrome.power`), the `aria2://` launcher, and the external messaging API (`externally_connectable`). Firefox does not support these.

## Installation

Nyaria requires Firefox 161 or later.

- **Signed build:** in `about:addons`, open the gear menu and choose **Install Add-on From File**, then pick the `.xpi`.
- **Development:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `manifest.json`.

After installing, open Nyaria's options page and grant website access. Firefox MV3 extensions do not get host permissions by default, and Nyaria cannot capture downloads without them.

## Acknowledgments

- [Aria2 Explorer](https://github.com/alexhua/Aria2-Explorer) by Alex Hua, which Nyaria is based on. Copyright (c) 2023, Alex Hua. Licensed under the [BSD 3-Clause License](LICENSE).
- [AriaNg](https://github.com/mayswind/AriaNg) 1.3.15 by mayswind, bundled as the web UI. Licensed under the [MIT License](ui/ariang/LICENSE). Nyaria only adds `js/nyaria-compat.js`, which lets AriaNg's in-app links work on the extension origin and carries AriaNg's settings over to private windows.
- [Font Awesome Free](https://fontawesome.com/), used on the options page. Copyright 2023 Fonticons, Inc. Licensed under [SIL OFL 1.1, CC BY 4.0 and MIT](https://fontawesome.com/license/free).

## License

[BSD 3-Clause](LICENSE)
