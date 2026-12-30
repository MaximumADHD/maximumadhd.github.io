// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../Components/App';
import { parseBuild } from '../archiveJobs';
import { fetchBuildHistory } from '../buildArchives';
import type { BuildHistoryEntry, BuildRecord } from '../buildArchives';

vi.mock('../archiveJobs', () => ({
    parseBuild: vi.fn(),
    formatBuildDate: vi.fn(() => null),
}));
vi.mock('../buildArchives', () => ({
    fetchBuildHistory: vi.fn(),
}));
vi.mock('../Components/BuildEntry', () => ({
    BuildEntry: () => null,
}));
vi.mock('../Components/DumpView', () => ({
    DumpView: () => <div>Loaded API dump</div>,
}));

const older: BuildRecord = {
    GUID: 'version-older', Version: '0.750.0.1', Group: 'production', Source: 'archive',
};
const latest: BuildRecord = {
    GUID: 'version-latest', Version: '0.751.0.2', Group: 'production', Source: 'live',
};
const entry = (build: BuildRecord): BuildHistoryEntry => ({
    build, previous: null, bridge: null, year: 2026, isLatestPatch: true,
});

beforeEach(() => {
    vi.mocked(fetchBuildHistory).mockResolvedValue([entry(older), entry(latest)]);
    vi.mocked(parseBuild).mockResolvedValue({ Classes: new Map(), Enums: new Map() });
});

afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', '/');
    vi.resetAllMocks();
});

describe('dump query parameter', () => {
    it('links to the stable latest alias from the archive', async () => {
        render(<App />);
        const link = await screen.findByRole('link', { name: 'View the latest API Dump' });
        expect(link.getAttribute('href')).toBe('?dump=latest');
        expect(screen.getByText('(0.751.0.2)')).toBeTruthy();
    });

    it('loads the newest build for latest', async () => {
        window.history.replaceState(null, '', '?dump=latest');
        render(<App />);

        expect(await screen.findByRole('heading', { name: 'API Dump for 0.751.0.2' })).toBeTruthy();
        expect(await screen.findByText('Loaded API dump')).toBeTruthy();
        expect(parseBuild).toHaveBeenCalledWith(latest);
        expect(screen.getByText('version-latest')).toBeTruthy();
    });

    it('still loads an explicit build GUID', async () => {
        window.history.replaceState(null, '', '?dump=version-older');
        render(<App />);

        expect(await screen.findByRole('heading', { name: 'API Dump for 0.750.0.1' })).toBeTruthy();
        expect(parseBuild).toHaveBeenCalledWith(older);
    });

    it('reports when there are no builds for latest', async () => {
        vi.mocked(fetchBuildHistory).mockResolvedValue([]);
        window.history.replaceState(null, '', '?dump=latest');
        render(<App />);

        expect(await screen.findByText('No archived builds are available.')).toBeTruthy();
        expect(parseBuild).not.toHaveBeenCalled();
    });
});
