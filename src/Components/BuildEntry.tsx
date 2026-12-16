import { useState } from 'react';
import type { ReactNode } from 'react';
import type { BuildRecord } from '../buildArchives';
import type { Database } from '../apiDumpV1';
import type { Diff } from '../differ';
import { compareBuilds, formatBuildDate, parseBuild } from '../archiveJobs';
import { DiffView } from './DiffView';
import { DumpView } from './DumpView';

// The first build of a lineage has nothing to diff against, so it shows its full dump instead.
type EntryState =
    { status: 'idle' } |
    { status: 'loading' } |
    { status: 'diff'; diffs: Diff[] } |
    { status: 'dump'; database: Database } |
    { status: 'error'; error: string };

interface BuildEntryProps {
    build: BuildRecord;
    previous: BuildRecord | null;
}

export function BuildEntry({ build, previous }: BuildEntryProps): ReactNode {
    const [state, setState] = useState<EntryState>({ status: 'idle' });

    function load() {
        if (state.status !== 'idle' && state.status !== 'error')
            return;

        setState({ status: 'loading' });

        const task: Promise<EntryState> = previous
            ? compareBuilds(previous, build).then(diffs => ({ status: 'diff', diffs }))
            : parseBuild(build).then(database => ({ status: 'dump', database }));

        task
            .then(setState)
            .catch(error => setState({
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
            <p className="help">Whoa, you've reached the earliest available build in the archive!<br/>Maybe we'll find earlier builds someday... if they haven't succumbed to hard-drive failure yet 🙏<br/>Here's what Roblox's API looked like at this stage:</p>
            <div className="diff-output"><DumpView database={state.database} /></div>
        </>;
    else if (state.diffs.length === 0)
        content = <p className="help">No API changes since {previous?.Version}.</p>;
    else
        content = <div className="diff-output"><DiffView diffs={state.diffs} /></div>;

    return <details
        className="build-entry"
        onToggle={event => {
            if (event.currentTarget.open)
                load();
        }}
    >
        <summary>
            <div className="build-header">
                <div className="build-title">
                    <span className="build-version">{build.Version}</span>
                    {state.status === 'loading' && <span
                        className="inline-spinner"
                        role="status"
                        aria-label={previous ? `Comparing with ${previous.Version}` : 'Loading the API dump'}
                    />}
                </div>
                <div><span className="build-label">Uploaded:</span> {formatBuildDate(build) ?? <i>Date not available</i>}</div>
                <div className="build-label">GUID: <i>{build.GUID}</i></div>
                <div><a href={`?dump=${encodeURIComponent(build.GUID)}`}>View Full API Dump</a></div>
            </div>
        </summary>

        {content}
    </details>;
}
