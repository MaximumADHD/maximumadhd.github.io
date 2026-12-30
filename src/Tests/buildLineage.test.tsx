// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { parseDatabase } from '../apiDumpV1';
import { compareBuilds } from '../archiveJobs';
import { BuildEntry } from '../Components/BuildEntry';
import type { BuildRecord } from '../buildArchives';
import type { Diff } from '../differ';

vi.mock('../archiveJobs', () => ({
    compareBuilds: vi.fn(),
    parseBuild: vi.fn(),
    formatBuildDate: vi.fn(() => null),
}));
vi.mock('../Components/DiffView', () => ({
    DiffView: ({ diffs }: { diffs: Diff[] }) => <div>Changes: {diffs.length}</div>,
}));
vi.mock('../Components/DumpView', () => ({
    DumpView: () => <div>Full dump</div>,
}));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

const record = (GUID: string, Version: string, Source: BuildRecord['Source']): BuildRecord =>
    ({ GUID, Version, Source, Group: Source === 'local' ? 'retro' : 'legacy' });

it('shows changes before an overlapping hidden patch as well as the later comparison', async () => {
    const older = record('version-older', '0.45.0.316', 'local');
    const localOverlap = record('version-overlap', '0.47.0.380', 'local');
    const remoteOverlap = record('version-overlap', '0.47.0.380', 'archive');
    const latest = record('version-latest', '0.47.0.391', 'archive');
    const target = parseDatabase({
        Classes: [{ Name: 'Part', Superclass: '<<<ROOT>>>', Members: [] }],
        Enums: [],
    }).Classes.get('Part')!;
    const diff: Diff = {
        Type: 'Added', Target: target, Field: 'Class', Detailed: true,
        From: [], To: [], Children: [], Parented: false, Disposed: false,
    };

    vi.mocked(compareBuilds).mockImplementation(async old => old.Source === 'local' ? [diff] : []);
    const { container } = render(<BuildEntry
        build={latest}
        previous={remoteOverlap}
        bridge={{ previous: older, build: localOverlap }}
    />);

    fireEvent.click(container.querySelector('summary')!);

    expect(await screen.findByText('Changes: 1')).toBeTruthy();
    expect(screen.queryByText('No API changes since 0.47.0.380.')).toBeNull();
    expect(compareBuilds).toHaveBeenCalledWith(older, localOverlap);
    expect(compareBuilds).toHaveBeenCalledWith(remoteOverlap, latest);
    expect(screen.queryByText(/earliest available build/)).toBeNull();
});

it('shows the earlier baseline when neither comparison has changes', async () => {
    const older = record('version-older', '0.45.0.316', 'local');
    const localOverlap = record('version-overlap', '0.47.0.380', 'local');
    const remoteOverlap = record('version-overlap', '0.47.0.380', 'archive');
    const latest = record('version-latest', '0.47.0.391', 'archive');
    vi.mocked(compareBuilds).mockResolvedValue([]);

    const { container } = render(<BuildEntry
        build={latest}
        previous={remoteOverlap}
        bridge={{ previous: older, build: localOverlap }}
    />);
    fireEvent.click(container.querySelector('summary')!);

    expect(await screen.findByText('No API changes since 0.45.0.316.')).toBeTruthy();
    expect(screen.queryByText('No API changes since 0.47.0.380.')).toBeNull();
});
