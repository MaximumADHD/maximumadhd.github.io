import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { BuildHistoryEntry, BuildRecord } from '../buildArchives';
import type { Database } from '../apiDumpV1';
import type { Diff } from '../differ';

import { compareBuilds, formatBuildDate, parseBuild } from '../archiveJobs';
import { clearUrlVersion, dumpHref, selectUrlVersion, urlVersion } from '../urlState';
import { DiffView } from './DiffView';
import { DumpView } from './DumpView';

// The first build of a lineage has nothing to diff against, so it shows its full dump instead.
type EntryState =
    { status: 'idle' } |
    { status: 'loading' } |
    { status: 'diff'; diffs: Diff[]; bridgeDiffs: Diff[] | null } |
    { status: 'dump'; database: Database } |
    { status: 'error'; error: string };

interface BuildEntryProps {
    build: BuildRecord;
    previous: BuildRecord | null;
    bridge: BuildHistoryEntry['bridge'];
}

export function BuildEntry({ build, previous, bridge }: BuildEntryProps): ReactNode {
    const [state, setState] = useState<EntryState>({ status: 'idle' });
    const details = useRef<HTMLDetailsElement>(null);

    // Open the build named by the URL. Opening it fires onToggle, which loads it.
    useEffect(() => {
        if (details.current && urlVersion() === build.Version) {
            details.current.open = true;
            details.current.scrollIntoView?.();
        }
    }, [build.Version]);

    function load() {
        if (state.status !== 'idle' && state.status !== 'error')
            return;

        setState({ status: 'loading' });

        const task: Promise<EntryState> = previous
            ? Promise.all([
                compareBuilds(previous, build),
                bridge ? compareBuilds(bridge.previous, bridge.build) : Promise.resolve(null),
            ]).then(([diffs, bridgeDiffs]) => ({ status: 'diff', diffs, bridgeDiffs }))
            : parseBuild(build).then(database => ({ status: 'dump', database }));

        task.then(setState).catch(error => setState({
            status: 'error',
            error: error instanceof Error ? error.message : String(error),
        }));
    }

    let content: ReactNode;

    if (state.status === 'loading' || state.status === 'idle')
        content = null;
    else if (state.status === 'error')
        content = <p className="error">{state.error}</p>;
    else if (state.status === 'dump')
        content = <>
            <p className="help">This is the earliest available build in its archive lineage, so there is no earlier compatible build to compare against.<br/>Here's what Roblox's API looked like at this stage:</p>
            <div className="diff-output"><DumpView database={state.database} /></div>
        </>;
    else if (bridge && state.bridgeDiffs) {
        content = state.bridgeDiffs.length === 0 && state.diffs.length === 0
            ? <p className="help">No API changes since {bridge.previous.Version}.</p>
            : <>
                {state.bridgeDiffs.length > 0 && <>
                    <div className="diff-output"><DiffView diffs={state.bridgeDiffs} /></div>
                </>}
                {state.diffs.length > 0 && <>
                    <p className="help">Changes since {previous?.Version}:</p>
                    <div className="diff-output"><DiffView diffs={state.diffs} /></div>
                </>}
            </>;
    } else if (state.diffs.length === 0)
        content = <p className="help">No API changes since {previous?.Version}.</p>;
    else
        content = <div className="diff-output"><DiffView diffs={state.diffs} /></div>;

    return <details
        className="build-entry"
        ref={details}
        onToggle={event => {
            if (event.currentTarget.open) {
                selectUrlVersion(build.Version);
                load();
            } else {
                clearUrlVersion(build.Version);
            }
        }}
    >
        <summary>
            <div className="build-header">
                <div className="build-title">
                    <span className="build-version">{build.Version}</span>
                    {state.status === 'loading' && <span
                        className="inline-spinner"
                        role="status"
                        aria-label={previous ? `Comparing with ${bridge?.previous.Version ?? previous.Version}` : 'Loading the API dump'}
                    />}
                </div>

                <div><span className="build-label">Uploaded:</span> {formatBuildDate(build) ?? <i>Date not available</i>}</div>
                <div className="build-label">GUID: <i>{build.GUID}</i></div>
                <div><a href={dumpHref(build.GUID, build.Version)} onClick={() => selectUrlVersion(build.Version)}>View Full API Dump</a></div>
            </div>
        </summary>

        {content}
    </details>;
}
