import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { BuildHistoryEntry, BuildRecord } from '../buildArchives';
import type { Database } from '../apiDumpV1';
import { formatBuildDate, parseBuild } from '../archiveJobs';
import { DumpView } from './DumpView';
import { BusySpinner } from './BusySpinner';
import { archiveHref } from '../urlState';

interface BuildDumpPageProps {
    // A build GUID, or "latest" for the newest build.
    guid: string;
    promiseBuilds: Promise<BuildHistoryEntry[]>;
}

const LATEST_DUMP = 'latest';

export function BuildDumpPage({ guid, promiseBuilds }: BuildDumpPageProps): ReactNode {
    const [build, setBuild] = useState<BuildRecord | null>(null);
    const [database, setDatabase] = useState<Database | null>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;

        promiseBuilds.then(entries => {
            // "latest" resolves to the newest build, since history is sorted oldest-first.
            const found = guid === LATEST_DUMP
                ? entries.at(-1)?.build
                : entries.find(entry => entry.build.GUID === guid)?.build;

            if (!found)
                throw new Error(guid === LATEST_DUMP
                    ? 'No archived builds are available.'
                    : `No archived build has the GUID ${guid}.`);

            if (!cancelled)
                setBuild(found);

            return parseBuild(found);
        }).then(result => {
            if (!cancelled) {
                setDatabase(result);
            }
        }).catch(error => {
            if (!cancelled) {
                setError(error instanceof Error ? error.message : String(error));
            }
        });

        return () => { cancelled = true; };
    }, [guid, promiseBuilds]);

    return <main>
        <p><a href={archiveHref()}>← Back to the archive</a></p>
        <h1>{build ? `API Dump for ${build.Version}` : 'API Dump'}</h1>

        <div className="build-details">
            {build && <div><span className="build-label">Uploaded:</span> {formatBuildDate(build) ?? <i>Date not available</i>}</div>}
            <div><span className="build-label">GUID:</span> <code>{build?.GUID ?? guid}</code></div>
        </div>

        {error ? <p className="error">{error}</p> : database
            ? <div className="diff-output"><DumpView database={database} /></div>
            : <BusySpinner label="Loading dump" />
        }
    </main>;
}
