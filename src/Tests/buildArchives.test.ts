import { describe, expect, it, vi } from 'vitest';
import { fetchBuildDump, parseDeployHistory } from '../buildArchives';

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
