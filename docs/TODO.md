# TODO

## An old share link opens with today's defaults

`src/lib/share.js:encodeState` writes only the settings that differ from the defaults, and
`decodeState` hands back only what the token carried, for the caller to lay over the current
defaults. So when a release changes a default (a column count, the starting mode, a morph switch),
every link shared before it opens on the new value for that setting, not the view that was linked.
A decision first: whether a link promises the exact view, in which case it needs a defaults version
or a full snapshot, or the current-defaults behavior, in which case that should be written down.
Either way a link the app can't read is silently dropped to the defaults today; a small "this link
couldn't be read" notice would say so. (filed 2026-11-15 from automated review)
