import { describe, expect, it, vi } from 'vitest';
import { fetchBuildDump, fetchBuildHistory, fetchFullBuildDump, parseDeployHistory } from '../buildArchives';

describe('fetchBuildHistory', () => {
    it('uses the earliest hidden patch when a lineage starts within a release', async () => {
        const older = { GUID: 'version-older', Version: '0.45.0.316', Date: '2011-08-31T18:33:16Z' };
        const overlap = { GUID: 'version-87de5333d4254860', Version: '0.47.0.380', Date: '2011-10-22T07:37:05Z' };
        const intermediate = { GUID: 'version-intermediate', Version: '0.47.0.385', Date: '2011-10-28T00:00:00Z' };
        const latest = { GUID: 'version-55bff205328042f4', Version: '0.47.0.391', Date: '2011-11-03T02:03:45Z' };
        const next = { GUID: 'version-next', Version: '0.48.0.416', Date: '2011-11-16T01:49:43Z' };

        vi.stubGlobal('fetch', async (url: string) => {
            if (url.endsWith('/archives/groups.json'))
                return Response.json(['retro']);
            if (url.endsWith('/archives/retro/metadata.json'))
                return Response.json({ Builds: [older, overlap] });
            if (url.endsWith('/data/groups.json'))
                return Response.json(['legacy']);
            if (url.endsWith('/data/legacy/metadata.json'))
                return Response.json({ Builds: [overlap, intermediate, latest, next] });
            if (url.endsWith('/version-history.json'))
                return Response.json({});
            throw new Error(`Unexpected URL: ${url}`);
        });

        try {
            const history = await fetchBuildHistory();
            const byGuid = new Map(history.map(entry => [entry.build.GUID, entry]));

            expect(byGuid.get(overlap.GUID)?.isLatestPatch).toBe(false);
            expect(byGuid.get(intermediate.GUID)?.isLatestPatch).toBe(false);
            expect(byGuid.get(latest.GUID)?.isLatestPatch).toBe(true);
            expect(byGuid.get(latest.GUID)?.previous).toMatchObject({
                GUID: overlap.GUID, Source: 'archive', Group: 'legacy',
            });
            expect(byGuid.get(latest.GUID)?.bridge).toMatchObject({
                previous: { GUID: older.GUID, Source: 'local', Group: 'retro' },
                build: { GUID: overlap.GUID, Source: 'local', Group: 'retro' },
            });
            expect(byGuid.get(next.GUID)?.previous?.GUID).toBe(latest.GUID);
            expect(byGuid.get(next.GUID)?.bridge).toBeNull();
            expect(byGuid.get(older.GUID)?.previous).toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('lists the latest patch of each release and compares against the previous listed build in its lineage', async () => {
        const older = { GUID: 'version-older', Version: '0.9.1.0', Date: '2024-12-01T00:00:00Z' };
        const overlap = { GUID: 'version-overlap', Version: '0.10.0.1', Date: '2024-12-02T00:00:00Z' };
        const latestPatch = { GUID: 'version-latest-patch', Version: '0.10.0.10', Date: '2024-12-03T00:00:00Z' };
        const olderPatch = { GUID: 'version-older-patch', Version: '0.10.0.9', Date: '2025-01-01T00:00:00Z' };
        const next = { GUID: 'version-next', Version: '0.11.0.1', Date: '2025-01-02T00:00:00Z' };
        const separate = { GUID: 'version-separate', Version: '0.8.2.0', Date: '2024-11-01T00:00:00Z' };

        vi.stubGlobal('fetch', async (url: string) => {
            let data: unknown;

            if (url.endsWith('/archives/groups.json'))
                data = ['retro', 'other'];
            else if (url.endsWith('/archives/retro/metadata.json'))
                data = { Builds: [older, overlap] };
            else if (url.endsWith('/archives/other/metadata.json'))
                data = { Builds: [separate] };
            else if (url.endsWith('/data/groups.json'))
                data = ['production'];
            else if (url.endsWith('/data/production/metadata.json'))
                data = { Builds: [older, overlap, latestPatch, olderPatch, next] };
            else if (url.endsWith('/version-history.json'))
                data = {};
            else
                throw new Error(`Unexpected URL: ${url}`);

            return Response.json(data);
        });

        try {
            const history = await fetchBuildHistory();
            const byGuid = new Map(history.map(entry => [entry.build.GUID, entry]));

            expect(history.filter(entry => entry.isLatestPatch).map(entry => entry.build.GUID)).toEqual([
                separate.GUID, older.GUID, latestPatch.GUID, next.GUID,
            ]);
            expect(byGuid.get(overlap.GUID)?.isLatestPatch).toBe(false);
            expect(byGuid.get(olderPatch.GUID)?.isLatestPatch).toBe(false);
            expect(byGuid.get(latestPatch.GUID)?.year).toBe(2024);
            expect(byGuid.get(latestPatch.GUID)?.previous).toMatchObject({ GUID: older.GUID, Source: 'archive' });
            expect(byGuid.get(next.GUID)?.previous?.GUID).toBe(latestPatch.GUID);
            expect(byGuid.get(separate.GUID)?.previous).toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('fetchBuildDump', () => {
    it('falls back to the partial CDN dump when the full one is missing', async () => {
        const requested: string[] = [];

        vi.stubGlobal('fetch', async (url: string) => {
            requested.push(url);
            return new Response('{}', { status: url.endsWith('-Full-API-Dump.json') ? 404 : 200 });
        });

        const build = { GUID: 'version-abc', Group: 'production', Version: '0.751.0.1', Source: 'live' as const };
        const { response, full } = await fetchBuildDump(build, true);

        expect(response.ok).toBe(true);
        expect(full).toBe(false);
        expect(requested.at(-1)).toBe('https://setup.rbxcdn.com/version-abc-API-Dump.json');

        vi.unstubAllGlobals();
    });
});

describe('fetchFullBuildDump', () => {
    it('retrieves only a full dump, falling back from the archive to the CDN', async () => {
        const requested: string[] = [];
        vi.stubGlobal('fetch', async (url: string) => {
            requested.push(url);
            return new Response('{}', { status: url.includes('raw.githubusercontent.com') ? 404 : 200 });
        });

        try {
            const build = { GUID: 'version-abc', Group: 'production', Version: '0.751.0.1', Source: 'archive' as const };
            expect((await fetchFullBuildDump(build))?.ok).toBe(true);
            expect(requested).toHaveLength(2);
            expect(requested[0]).toContain('/builds/version-abc/Full-API-Dump.json');
            expect(requested[1]).toBe('https://setup.rbxcdn.com/version-abc-Full-API-Dump.json');
            expect(await fetchFullBuildDump({ ...build, Source: 'local' })).toBeNull();
            expect(requested).toHaveLength(2);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('parseDeployHistory', () => {
    const index = parseDeployHistory([
        'New Studio64 version-cc27b8b032184fd9 at 7/1/2025 10:53:13 AM, file version: 0, 680, 0, 6800701, git hash: 0.680.0.6800701 ...',
        'New Studio64 version-hidden at 11/30/2026 3:26:39 PM, file version: 0, 749, 0, 7491426, git hash: 0.749.0.7491426 ...',
        'New Studio64 version-hidden at 11/30/2026 3:28:11 PM, file version: 0, 749, 0, 7491426, git hash: 0.749.0.7491426 ...',
        'New WindowsPlayer version-hidden at 12/15/2026 1:36:54 PM, file version: 0, 751, 0, 7511591, git hash: 0.751.0.7511591 ...',
        'New Client version-133721681a5245bb at 11/10/2009 12:39:38 AM... Done!',
    ].join('\r\n'));

    it('converts Pacific deploy times to UTC across DST', () => {
        expect(index.byGuid.get('version-cc27b8b032184fd9')).toBe('2025-07-01T17:53:13.000Z');
        expect(index.byGuid.get('version-133721681a5245bb')).toBe('2009-11-10T08:39:38.000Z');
    });

    it('indexes hidden Studio deployments by version, keeping the latest', () => {
        expect(index.byGuid.has('version-hidden')).toBe(false);
        expect(index.byVersion.get('0.749.0.7491426')).toBe('2026-11-30T23:28:11.000Z');
        expect(index.byVersion.has('0.751.0.7511591')).toBe(false);
    });
});
