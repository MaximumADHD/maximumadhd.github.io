# MaximumADHD's Roblox API Archive

A website for browsing the history of Roblox's engine API, live at
**[maximumadhd.github.io](https://maximumadhd.github.io/)**.

- **See what changed in each release.** The latest patch of each Roblox Studio
  release is listed by year. Open one to see everything added, removed, or
  changed since the previous listed build in its lineage. When lineages overlap,
  changes can be shown in separate segments through the shared build.
- **Browse a full API dump.** Each listed build links to its complete API: classes,
  members, enums, tags, security levels, and more.
- **Hover for docs.** Classes and members use their build's reflection
  summaries when metadata is available; otherwise, summaries come from
  Roblox's creator docs.

Everything runs in the browser. New Roblox builds show up on their own, without
the site needing to be rebuilt or redeployed.

The address bar tracks the year you're viewing and the build you last opened,
such as `?year=2015#VERSION_NUMBER`, so you can bookmark or share that spot.

Use [`?dump=latest`](https://maximumadhd.github.io/?dump=latest) for a permanent
link to the newest available build's API dump.

## Where the data comes from

| Data | Source |
| --- | --- |
| Builds from 2007 to 2011 | Local archive in [`public/archives`](public/archives) |
| Archived builds | [RobloxAPI/build-archive](https://github.com/RobloxAPI/build-archive) |
| Newer builds | [Roblox-Client-Tracker's `version-history.json`](https://github.com/MaximumADHD/Roblox-Client-Tracker/blob/roblox/version-history.json) |
| API dumps for newer builds | Roblox's CDN (`setup.rbxcdn.com/{GUID}-Full-API-Dump.json`, or `{GUID}-API-Dump.json` if there's no full dump) |
| Upload dates for newer builds | Roblox's [`DeployHistory.txt`](https://setup.rbxcdn.com/DeployHistory.txt) |
| Class security and simulation access | v2 API dumps (`API-Dump-2.json`), when available |
| Property defaults | Full or v2 API dumps, when available |
| Historical summaries | Each build's `ReflectionMetadata.xml`, when available |
| Docs summaries | [Roblox-Client-Tracker's docs export](https://github.com/MaximumADHD/Roblox-Client-Tracker/blob/roblox/api-docs/mini/en-us.json) |

The build archive is no longer kept up to date, so builds it's missing come
from the version history and the CDN instead. If a build's upload date can't be
found, it's shown as unavailable.

## Running it locally

You'll need [Node.js](https://nodejs.org/) 22.18 or later.

```sh
npm ci        # install dependencies
npm run dev   # start a dev server at http://127.0.0.1:5173
```

Other commands:

```sh
npm test       # run the tests
npm run build  # make a production build in dist/
```

In VS Code, press **Ctrl+Shift+B** and pick **Website: test locally**. That runs
the tests and a production build, then starts the dev server. The **Website:
tests**, **Website: build**, and **Website: dev server** tasks are also
available from **Tasks: Run Task**.

## Deploying

Every push to `master` runs [`pages.yml`](.github/workflows/pages.yml). It runs
the tests, builds the site, and deploys `dist/` to GitHub Pages. You can also
run it by hand from the **Actions** tab.

The repository's Pages settings need **Source** set to **GitHub Actions**.

Anything in [`public/`](public) is copied into the site as-is. That includes the
local archive, `.well-known`, and redirect pages that send the old
`Roblox-API-Dump.html`, `Roblox-API-History.html`, and `archive/*.html` URLs to
the new site.

## Project layout

| Path | What's there |
| --- | --- |
| `src/Components/` | The React UI: build list, diffs, dump view, and tooltips |
| `src/buildArchives.ts` | Gathers builds from every source and pairs each with its predecessor |
| `src/archiveJobs.ts` | Downloads dumps and hands them to the workers |
| `src/apiDumpV1.ts` | Parses v1 API dumps |
| `src/apiDumpV2.ts` | Adds the extra data from v2 API dumps |
| `src/differ.ts` | Compares two parsed dumps |
| `src/format.ts` | Turns API descriptors into text |
| `src/creatorDocs.ts` | Looks up docs summaries |
| `src/Workers/` | Web Workers that parse and compare dumps off the main thread |
| `src/Tests/` | Tests |
| `public/archives/` | The local build archive |

## Adding a local archive group

[`public/archives/groups.json`](public/archives/groups.json) lists the local
archive groups. Each group is a folder next to it:

```text
public/archives/
├── groups.json             ["retro"]
└── retro/
    ├── metadata.json       { "Files": […], "Builds": [{ "GUID", "Date", "Version" }, …] }
    └── builds/
        └── {GUID}/
            └── API-Dump.json
```

A local group's builds are only compared with each other, because their dumps
can be made differently from the remote archive's.

## How builds are compared

The comparison is a port of the differ in
[Roblox-API-Dump-Tool](https://github.com/MaximumADHD/Roblox-API-Dump-Tool), so
its results generally match the desktop tool's. Historical tag spellings are
normalized, and newly added deprecated camelCase members retain their
`Deprecated` tag.

- Two builds are only compared when both have the same kind of dump. A full
  dump includes non-public APIs, so comparing it with a public-only dump would
  report them as removed. When one side only has a full dump, the other side is
  loaded as a full dump too. A full dump identical to its partial counterpart
  is treated as partial to avoid reporting unrelated non-public APIs as added.
- Class security and simulation access only come from v2 dumps. They're only
  compared when both builds have one, so older builds don't show false changes.
- Legacy-group dumps' old `Content` datatype is interpreted as `ContentId`,
  distinguishing it from the newer `Content` datatype.
- Property defaults are compared only when both values are available and the
  property is writable in both builds. Numbers, booleans, enums, and null
  instance references are compared using their types; Color3 values are shown as
  hex colors with swatches. V2 defaults take precedence
  over full-dump defaults when available; XML-encoded `Content` defaults are
  shown as URI strings or `null`. Full dumps may be loaded separately
  for defaults without adding their non-public APIs to a partial-dump
  comparison.
- When reflection metadata is present, its summaries are shown instead of current
  creator docs, which can describe a different version; entries without a
  reflection summary do not fall back to those current docs. Deprecation tags
  come from the API dump, not reflection metadata.
- Each build's diff is computed in your browser when you open it.
