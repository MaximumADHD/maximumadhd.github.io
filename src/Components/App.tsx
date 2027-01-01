import { Fragment, useEffect, useRef, useState, useMemo } from 'react';
import { fetchBuildHistory } from '../buildArchives';
import type { BuildHistoryEntry } from '../buildArchives';
import { BuildEntry } from './BuildEntry';
import { BuildDumpPage } from './BuildDumpPage';
import { clearUrlVersion, setUrlYear, urlYear } from '../urlState';
import '../app.css';

// Oldest build we currently have archived.
const MIN_YEAR = 2007;

export default function App() {
    const currentYear = useMemo(() => new Date().getFullYear(), []);
    const dumpGuid = useMemo(() => new URLSearchParams(window.location.search).get('dump'), []);
    const promiseBuilds = useMemo(() => fetchBuildHistory(), []);

    const [history, setHistory] = useState<BuildHistoryEntry[]>([]);
    const [year, setYear] = useState(() => {
        const linked = urlYear();
        return linked && linked >= MIN_YEAR && linked <= currentYear ? linked : currentYear;
    });

    useEffect(() => {
        if (!dumpGuid)
            setUrlYear(year);
    }, [year, dumpGuid]);

    useEffect(() => {
        let cancelled = false;

        promiseBuilds.then(entries => {
            if (!cancelled) {
                setHistory(entries);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [promiseBuilds]);

    // Predecessors come from the build's whole lineage, so the first build of a year still diffs against the prior year.
    // Builds with no known year are listed under the current one.
    const builds = useMemo(() => history
        .filter(entry => entry.isLatestPatch && (entry.year ?? currentYear) === year)
        .reverse(), [history, year, currentYear]);

    // History is sorted oldest-first.
    const latest = history.at(-1)?.build;

    const worker = useRef<Worker | null>(null);
    useEffect(() => () => worker.current?.terminate(), []);

    if (dumpGuid)
        return <BuildDumpPage guid={dumpGuid} promiseBuilds={promiseBuilds} />;

    return <main>
        <hr/>

        <header className="archive-header">
            <h1>📚 The Roblox API Archive 📚</h1>
    
            {latest && <div>
                <a href="?dump=latest">View the latest API Dump</a>
                {' '}<span className="build-label">({latest.Version})</span>
            </div>}

            <label>
                <span className="build-label">Select archive year: </span>

                <select value={year} onChange={e => {
                    let newYear = Number(e.target.value)
                    setYear(newYear)
                    clearUrlVersion()
                }}>
                    {Array.from({ length: currentYear - MIN_YEAR + 1 }, (_, i) => currentYear - i).map(y => (
                        <option key={y} value={y}>{y}</option>
                    ))}
                </select>
            </label>
        </header>

        <hr/>

        {builds.length === 0 ? <h2>Happy new year! No builds have been uploaded yet, select a previous year to view recent builds.</h2> : builds.map(({ build, previous, bridge }) => (
            <Fragment key={build.GUID}>
                <BuildEntry build={build} previous={previous} bridge={bridge} />
                <hr/>
            </Fragment>
        ))}
    </main>
}
