const ARCHIVE_ROOT_URL = "https://raw.githubusercontent.com/RobloxAPI/build-archive/refs/heads/master";
const VERSION_HISTORY_URL = "https://raw.githubusercontent.com/MaximumADHD/Roblox-Client-Tracker/refs/heads/roblox/version-history.json";
const DEPLOY_HISTORY_URL = "https://setup.rbxcdn.com/DeployHistory.txt";
const CDN_ROOT_URL = "https://setup.rbxcdn.com";

// app/public is Vite's publicDir, so its contents are served from the site root. BASE_URL ends with "/".
const LOCAL_ARCHIVE_URL = `${import.meta.env.BASE_URL}archives`;

// Builds discovered through the version history continue the remote archive's production group.
const LIVE_GROUP = "production";

export const DUMP_FILE = "API-Dump.json";
export const FULL_DUMP_FILE = "Full-API-Dump.json";
export const V2_DUMP_FILE = "API-Dump-2.json";
export const REFLECTION_FILE = "ReflectionMetadata.xml";

// local: app/public/archives, archive: RobloxAPI/build-archive, live: version history + Roblox's CDN.
export type BuildSource = "local" | "archive" | "live";

export interface BuildRecord {
    GUID: string,
    Date?: string,
    Group: string,
    Version: string,
    Source: BuildSource,
}

export interface BuildMetadata {
    Files: string[],
    Builds: BuildRecord[],
}

export interface BuildHistoryEntry {
    build: BuildRecord,
    // The build this one is diffed against, or null if it starts its lineage.
    previous: BuildRecord | null,
    // An earlier compatible comparison ending at the same build as the start of this lineage.
    bridge: { previous: BuildRecord, build: BuildRecord } | null,
    // The year the build is listed under. Undated builds inherit it from the closest older dated build.
    year: number | null,
    isLatestPatch: boolean,
}

async function fetchJson<T>(url: string): Promise<T> {
    const response = await fetch(url);

    if (!response.ok)
        throw new Error(`HTTP ${response.status} for ${url}`);

    return await response.json() as T;
}

// Remote sources can disappear at any time, so a failed source is logged and contributes nothing.
async function tryFetch<T>(label: string, fallback: T, task: () => Promise<T>): Promise<T> {
    try {
        return await task();
    } catch (error) {
        console.warn(`Could not load ${label}:`, error);
        return fallback;
    }
}

async function fetchGroupBuilds(root: string, source: BuildSource): Promise<BuildRecord[][]> {
    const groups = await fetchJson<string[]>(`${root}/groups.json`);

    return await Promise.all(groups.map(group => tryFetch(`${root}/${group}`, [], async () => {
        const metadata = await fetchJson<BuildMetadata>(`${root}/${group}/metadata.json`);
        return metadata.Builds.map(record => ({ ...record, Group: group, Source: source }));
    })));
}

export interface DeployHistoryIndex {
    byGuid: Map<string, string>,
    byVersion: Map<string, string>,
}

const DEPLOY_LINE = /^New (\w+) (version-[0-9a-f]+|version-hidden) at (\d+)\/(\d+)\/(\d+) (\d+):(\d+):(\d+) (AM|PM)(?:, file version: (\d+), (\d+), (\d+), (\d+))?/;
const STUDIO_BINARIES = new Set(["Studio", "Studio64"]);

const PACIFIC_TIME = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
});

function pacificOffset(time: number): number {
    const parts: Record<string, number> = {};

    for (const { type, value } of PACIFIC_TIME.formatToParts(time))
        parts[type] = Number(value);

    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - time;
}

function pacificToIso(year: number, month: number, day: number, hour: number, minute: number, second: number): string {
    const wallTime = Date.UTC(year, month - 1, day, hour, minute, second);

    // The second pass corrects the offset when the first estimate lands across a DST transition.
    let time = wallTime - pacificOffset(wallTime);
    time = wallTime - pacificOffset(time);

    return new Date(time).toISOString();
}

// DeployHistory.txt logs deployments in Pacific time. Recent entries hide their GUIDs, so Studio deployments are
// also indexed by version number.
export function parseDeployHistory(text: string): DeployHistoryIndex {
    const index: DeployHistoryIndex = { byGuid: new Map(), byVersion: new Map() };

    for (const line of text.split(/\r?\n/)) {
        const match = DEPLOY_LINE.exec(line.trim());

        if (!match)
            continue;

        const [, binary, guid, month, day, year, hour, minute, second, meridiem, ...fileVersion] = match;
        const hour24 = Number(hour) % 12 + (meridiem === "PM" ? 12 : 0);
        const date = pacificToIso(Number(year), Number(month), Number(day), hour24, Number(minute), Number(second));

        // Later deployments of the same build overwrite earlier ones, like duplicate records in the build archive.
        if (guid !== "version-hidden")
            index.byGuid.set(guid, date);

        if (STUDIO_BINARIES.has(binary) && fileVersion[0] !== undefined) {
            index.byVersion.set(fileVersion.join("."), date);
        }
    }

    return index;
}

async function fetchDeployHistory(): Promise<DeployHistoryIndex> {
    const response = await fetch(DEPLOY_HISTORY_URL);

    if (!response.ok)
        throw new Error(`HTTP ${response.status} for ${DEPLOY_HISTORY_URL}`);

    return parseDeployHistory(await response.text());
}

function compareVersions(a: string, b: string): number {
    const x = a.split(".").map(Number);
    const y = b.split(".").map(Number);

    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const delta = (x[i] ?? 0) - (y[i] ?? 0);

        if (delta !== 0) {
            return delta;
        }
    }

    return 0;
}

function releaseKey(build: BuildRecord): string {
    const match = /^(\d+\.\d+\.\d+)\.\d+$/.exec(build.Version);
    return match ? match[1] : build.GUID;
}

// Undated builds sort right after the newest dated build with a lower version, so they stay in release order.
function computeSortTimes(records: BuildRecord[]): Map<BuildRecord, number> {
    const times = new Map<BuildRecord, number>();
    let latest = -Infinity;

    for (const record of [...records].sort((a, b) => compareVersions(a.Version, b.Version))) {
        const time = record.Date ? new Date(record.Date).getTime() : NaN;

        if (Number.isFinite(time)) {
            latest = Math.max(latest, time);
            times.set(record, time);
        } else {
            times.set(record, latest);
        }
    }

    return times;
}

// Each local group's dumps were generated differently from the remote archive's, so every local group is diffed only
// against its own history. Remote groups (legacy, production) and live builds share a generator and form one lineage.
export async function fetchBuildHistory(): Promise<BuildHistoryEntry[]> {
    const [localLineages, archiveLineages, versionHistory] = await Promise.all([
        tryFetch("local archives", [], () => fetchGroupBuilds(LOCAL_ARCHIVE_URL, "local")),
        tryFetch("the build archive", [], () => fetchGroupBuilds(`${ARCHIVE_ROOT_URL}/data`, "archive")),
        tryFetch("the version history", {}, () => fetchJson<Record<string, string>>(VERSION_HISTORY_URL)),
    ]);

    const remoteBuilds = new Map<string, BuildRecord>();
    archiveLineages.flat().forEach(record => remoteBuilds.set(record.GUID, record));

    const missing = Object.entries(versionHistory).filter(([, guid]) => !remoteBuilds.has(guid));

    if (missing.length > 0) {
        const deployHistory = await tryFetch("the deploy history", null, fetchDeployHistory);

        for (const [version, guid] of missing) {
            const date = deployHistory?.byGuid.get(guid) ?? deployHistory?.byVersion.get(version);
            remoteBuilds.set(guid, { GUID: guid, Date: date, Group: LIVE_GROUP, Version: version, Source: "live" });
        }
    }

    // Every lineage keeps its own copy of any overlapping build, so the first remote build after the overlap
    // diffs against the remote copy instead of a local dump.
    const lineages = [...localLineages, [...remoteBuilds.values()]];
    const times = computeSortTimes(lineages.flat());

    const byTime = (a: BuildRecord, b: BuildRecord) =>
        (times.get(a)! - times.get(b)!) || compareVersions(a.Version, b.Version);

    const previousOf = new Map<BuildRecord, BuildRecord | null>();

    for (const lineage of lineages)
        lineage.sort(byTime).forEach((record, i) => previousOf.set(record, i > 0 ? lineage[i - 1] : null));

    // Each GUID is listed once. Earlier lineages take priority, so an overlapping build ends the local lineage.
    const listed = new Map<string, BuildRecord>();

    for (const lineage of [...lineages].reverse())
        lineage.forEach(record => listed.set(record.GUID, record));

    const latestPatches = new Map<string, BuildRecord>();

    for (const build of [...listed.values()].sort(byTime)) {
        const key = releaseKey(build);
        const latest = latestPatches.get(key);

        if (!latest || compareVersions(build.Version, latest.Version) >= 0)
            latestPatches.set(key, build);
    }

    const visibleGuids = new Set([...latestPatches.values()].map(build => build.GUID));

    return [...listed.values()]
        .sort(byTime)
        .map(build => {
            const time = times.get(build)!;
            let previous = previousOf.get(build) ?? null;
            let firstHidden: BuildRecord | null = null;

            while (previous && !visibleGuids.has(previous.GUID)) {
                firstHidden = previous;
                previous = previousOf.get(previous) ?? null;
            }

            let bridge: BuildHistoryEntry["bridge"] = null;
            const overlap = !previous && firstHidden ? listed.get(firstHidden.GUID) : undefined;

            if (overlap && overlap !== firstHidden) {
                let earlier = previousOf.get(overlap) ?? null;
                let firstEarlier: BuildRecord | null = null;

                while (earlier && !visibleGuids.has(earlier.GUID)) {
                    firstEarlier = earlier;
                    earlier = previousOf.get(earlier) ?? null;
                }

                const baseline = earlier ?? firstEarlier;

                if (baseline)
                    bridge = { previous: baseline, build: overlap };
            }

            return {
                build,
                // If this lineage starts with hidden patches, its earliest build is still a valid comparison baseline.
                previous: previous ?? firstHidden,
                bridge,
                year: Number.isFinite(time) ? new Date(time).getFullYear() : null,
                isLatestPatch: visibleGuids.has(build.GUID),
            };
        });
}

async function fetchIfOk(url: string): Promise<Response | null> {
    try {
        const response = await fetch(url);
        return response.ok ? response : null;
    } catch {
        return null;
    }
}

export interface BuildDumpResponse {
    response: Response,
    // Whether the response is a full dump, which includes non-public APIs.
    full: boolean,
}

export async function fetchBuildDump(build: BuildRecord, preferFull: boolean): Promise<BuildDumpResponse> {
    if (build.Source === "local")
        return { response: await fetch(`${LOCAL_ARCHIVE_URL}/${build.Group}/builds/${build.GUID}/${DUMP_FILE}`), full: false };

    if (build.Source === "archive") {
        for (const file of preferFull ? [FULL_DUMP_FILE, DUMP_FILE] : [DUMP_FILE]) {
            const response = await fetchIfOk(`${ARCHIVE_ROOT_URL}/data/${build.Group}/builds/${build.GUID}/${file}`);

            if (response) {
                return { response, full: file === FULL_DUMP_FILE };
            }
        }
    }

    // Builds the archive can't provide are fetched from Roblox's CDN, falling back to the other dump kind if needed.
    const cdnFiles = preferFull ? [FULL_DUMP_FILE, DUMP_FILE] : [DUMP_FILE, FULL_DUMP_FILE];

    for (const file of cdnFiles) {
        const response = await fetchIfOk(`${CDN_ROOT_URL}/${build.GUID}-${file}`);

        if (response) {
            return { response, full: file === FULL_DUMP_FILE };
        }
    }

    // Neither exists, so return the failed request for its status.
    return { response: await fetch(`${CDN_ROOT_URL}/${build.GUID}-${cdnFiles[0]}`), full: cdnFiles[0] === FULL_DUMP_FILE };
}

// v2 dumps only exist for newer builds, so this resolves to null when neither the archive nor the CDN has one.
export async function fetchBuildDumpV2(build: BuildRecord): Promise<Response | null> {
    if (build.Source === "local")
        return null;

    if (build.Source === "archive") {
        const response = await fetchIfOk(`${ARCHIVE_ROOT_URL}/data/${build.Group}/builds/${build.GUID}/${V2_DUMP_FILE}`);

        if (response) {
            return response;
        }
    }

    return await fetchIfOk(`${CDN_ROOT_URL}/${build.GUID}-${V2_DUMP_FILE}`);
}

// Retrieve defaults without changing which APIs are included in a partial-dump comparison.
export async function fetchFullBuildDump(build: BuildRecord): Promise<Response | null> {
    if (build.Source === "local")
        return null;

    const fetchOptional = async (url: string, cdn: boolean): Promise<Response | null> => {
        let response: Response;

        try {
            response = await fetch(url);
        } catch (error) {
            console.warn(`Could not load ${FULL_DUMP_FILE} for ${build.GUID}:`, error);
            return null;
        }

        if (response.status === 404 || (cdn && response.status === 403))
            return null;
        if (!response.ok) {
            console.warn(`Could not load ${FULL_DUMP_FILE} for ${build.GUID}: HTTP ${response.status} for ${url}`);
            return null;
        }

        return response;
    };

    if (build.Source === "archive") {
        const response = await fetchOptional(`${ARCHIVE_ROOT_URL}/data/${build.Group}/builds/${build.GUID}/${FULL_DUMP_FILE}`, false);

        if (response)
            return response;
    }

    return await fetchOptional(`${CDN_ROOT_URL}/${build.GUID}-${FULL_DUMP_FILE}`, true);
}

export async function fetchReflectionMetadata(build: BuildRecord): Promise<Response | null> {
    // The CDN returns 403 for missing files, so it cannot reliably distinguish absent metadata.
    if (build.Source === "live")
        return null;

    const url = build.Source === "local"
        ? `${LOCAL_ARCHIVE_URL}/${build.Group}/builds/${build.GUID}/${REFLECTION_FILE}`
        : `${ARCHIVE_ROOT_URL}/data/${build.Group}/builds/${build.GUID}/${REFLECTION_FILE}`;
    const response = await fetch(url);

    if (response.status === 404)
        return null;
    if (!response.ok)
        throw new Error(`Could not download ${REFLECTION_FILE} for ${build.GUID} (HTTP ${response.status}).`);

    return response;
}
