import { DUMP_FILE, FULL_DUMP_FILE, V2_DUMP_FILE, fetchBuildDump, fetchBuildDumpV2, fetchFullBuildDump, fetchReflectionMetadata } from './buildArchives';
import { parseReflectionMetadata } from './rmd';
import type { BuildRecord } from './buildArchives';
import type { Database } from './apiDumpV1';
import type { Diff } from './differ';
import type { CompareRequest, CompareResponse, DumpResponse } from './worker';

interface FetchedDump {
    file: File;
    full: boolean;
}

// Live builds prefer full dumps, so they request full dumps from the archive builds they're compared with.
async function fetchDump(build: BuildRecord, preferFull: boolean = build.Source === 'live'): Promise<FetchedDump> {
    const { response, full } = await fetchBuildDump(build, preferFull);
    const name = full ? FULL_DUMP_FILE : DUMP_FILE;

    if (!response.ok)
        throw new Error(`Could not download ${name} for ${build.GUID} (HTTP ${response.status}).`);

    return { file: new File([await response.blob()], `${build.GUID}-${name}`), full };
}

async function fetchPartialDump(build: BuildRecord): Promise<FetchedDump | null> {
    const { response, full } = await fetchBuildDump(build, false);

    if (response.status === 403 || response.status === 404)
        return null;
    if (!response.ok)
        throw new Error(`Could not download ${DUMP_FILE} for ${build.GUID} (HTTP ${response.status}).`);
    if (full)
        return null;

    return { file: new File([await response.blob()], `${build.GUID}-${DUMP_FILE}`), full: false };
}

async function sameDump(a: FetchedDump, b: FetchedDump): Promise<boolean> {
    if (a.file.size !== b.file.size)
        return false;

    const [left, right] = await Promise.all([a.file.text(), b.file.text()]);
    return left === right;
}

async function fetchDumpV2(build: BuildRecord): Promise<File | null> {
    const response = await fetchBuildDumpV2(build);
    return response && new File([await response.blob()], `${build.GUID}-${V2_DUMP_FILE}`);
}

async function fetchDefaults(build: BuildRecord, dump: FetchedDump): Promise<File | null> {
    if (dump.full)
        return null;

    const response = await fetchFullBuildDump(build);
    return response && new File([await response.blob()], `${build.GUID}-${FULL_DUMP_FILE}`);
}

async function fetchReflection(build: BuildRecord) {
    const response = await fetchReflectionMetadata(build);
    return response ? parseReflectionMetadata(await response.text()) : null;
}

function runWorker<Response>(worker: Worker, message: unknown): Promise<Response> {
    return new Promise<Response>((resolve, reject) => {
        worker.onmessage = (event: MessageEvent<Response>) => resolve(event.data);
        worker.onerror = (event) => reject(new Error(event.message || 'The worker failed.'));
        worker.onmessageerror = () => reject(new Error('The worker result could not be read.'));
        worker.postMessage(message);
    }).finally(() => worker.terminate());
}

export async function compareBuilds(oldBuild: BuildRecord, newBuild: BuildRecord): Promise<Diff[]> {
    const preferFull = oldBuild.Source === 'live' || newBuild.Source === 'live';

    let [oldDump, newDump, oldV2File, newV2File, oldReflection, newReflection] = await Promise.all([
        fetchDump(oldBuild, preferFull),
        fetchDump(newBuild, preferFull),
        fetchDumpV2(oldBuild),
        fetchDumpV2(newBuild),
        fetchReflection(oldBuild),
        fetchReflection(newBuild),
    ]);

    // A full dump compared against a partial one reports omitted non-public APIs as removals,
    // so both sides use full dumps when possible, and otherwise both fall back to partial ones.
    if (oldDump.full !== newDump.full && !preferFull) {
        [oldDump, newDump] = await Promise.all([
            oldDump.full ? oldDump : fetchDump(oldBuild, true),
            newDump.full ? newDump : fetchDump(newBuild, true),
        ]);
    }

    // Some releases publish their partial dump under both filenames. Treat identical copies as partial
    // so they are not compared against a full dump containing additional non-public members.
    const [oldPartial, newPartial] = await Promise.all([
        oldDump.full ? fetchPartialDump(oldBuild) : Promise.resolve(oldDump),
        newDump.full ? fetchPartialDump(newBuild) : Promise.resolve(newDump),
    ]);

    if (oldDump.full && oldPartial && await sameDump(oldDump, oldPartial))
        oldDump = oldPartial;
    if (newDump.full && newPartial && await sameDump(newDump, newPartial))
        newDump = newPartial;

    if (oldDump.full !== newDump.full) {
        if (oldDump.full && oldPartial)
            oldDump = oldPartial;
        if (newDump.full && newPartial)
            newDump = newPartial;
        if (oldDump.full !== newDump.full)
            throw new Error(`Cannot compare full and partial API dumps for ${oldBuild.GUID} and ${newBuild.GUID}.`);
    }

    const [oldFullFile, newFullFile] = await Promise.all([
        fetchDefaults(oldBuild, oldDump),
        fetchDefaults(newBuild, newDump),
    ]);

    const response = await runWorker<CompareResponse>(
        new Worker(new URL('./Workers/compare.worker.ts', import.meta.url), { type: 'module' }),
        {
            old: {
                file: oldDump.file, v2File: oldV2File, fullFile: oldFullFile,
                reflection: oldReflection, legacyContentTypes: oldBuild.Group === 'legacy',
            },
            new: {
                file: newDump.file, v2File: newV2File, fullFile: newFullFile,
                reflection: newReflection, legacyContentTypes: newBuild.Group === 'legacy',
            },
        } satisfies CompareRequest,
    );

    if (!response.ok)
        throw new Error(response.error);

    return response.diffs;
}

export async function parseBuild(build: BuildRecord): Promise<Database> {
    const [{ file }, v2File, reflection] = await Promise.all([fetchDump(build), fetchDumpV2(build), fetchReflection(build)]);

    const response = await runWorker<DumpResponse>(
        new Worker(new URL('./Workers/dump.worker.ts', import.meta.url), { type: 'module' }),
        { file, v2File, reflection, legacyContentTypes: build.Group === 'legacy' },
    );

    if (!response.ok)
        throw new Error(response.error);

    return response.database;
}

export function formatBuildDate(build: BuildRecord): string | null {
    if (!build.Date)
        return null;

    return new Date(build.Date).toLocaleString(undefined, {
        dateStyle: 'full',
        timeStyle: 'short',
    });
}
