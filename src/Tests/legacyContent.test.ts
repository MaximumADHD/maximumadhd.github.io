import { describe, expect, it, vi } from 'vitest';
import { compareBuilds, parseBuild } from '../archiveJobs';
import type { BuildRecord } from '../buildArchives';
import { compareFiles, parseFile } from '../worker';
import type { CompareRequest, CompareResponse, DumpRequest, DumpResponse } from '../worker';

function dump(contentName: string) {
    const content = { Category: 'DataType', Name: contentName };
    return {
        Classes: [{
            Name: 'Example',
            Superclass: '<<<ROOT>>>',
            Members: [
                { MemberType: 'Property', Name: 'Asset', Category: 'Data', ValueType: content, Security: 'None' },
                { MemberType: 'Property', Name: 'Object', Category: 'Data',
                    ValueType: { Category: 'Class', Name: 'Content' }, Security: 'None' },
                { MemberType: 'Event', Name: 'Updated', Security: 'None',
                    Parameters: [{ Name: 'asset', Type: content, Default: '' }] },
                { MemberType: 'Function', Name: 'Load', Security: 'None',
                    Parameters: [{ Name: 'asset', Type: content }],
                    ReturnType: { Category: 'Group', Name: 'Tuple', SubTypes: [
                        content, { Category: 'Group', Name: 'Tuple', SubTypes: [content] },
                    ] } },
            ],
        }],
        Enums: [],
    };
}

describe('legacy content types', () => {
    it('normalizes legacy builds in dumps and on either side of comparisons', async () => {
        const build = (group: string, guid: string): BuildRecord =>
            ({ GUID: guid, Version: '0.1.0.1', Group: group, Source: 'archive' });
        const legacy = build('legacy', 'version-legacy');
        const historical = build('production', 'version-content-id');
        const modern = build('production', 'version-content');

        vi.stubGlobal('fetch', async (url: string) => {
            if (url.endsWith('/API-Dump.json'))
                return Response.json(dump(url.includes(historical.GUID) ? 'ContentId' : 'Content'));
            return new Response(null, { status: 404 });
        });
        vi.stubGlobal('Worker', class {
            onmessage: ((event: MessageEvent<DumpResponse | CompareResponse>) => void) | null = null;

            postMessage(request: DumpRequest | CompareRequest) {
                const result = 'file' in request
                    ? parseFile(request).then(database => ({ ok: true as const, database }))
                    : compareFiles(request).then(diffs => ({ ok: true as const, diffs }));
                result.then(data => this.onmessage?.(new MessageEvent('message', { data })));
            }

            terminate() {}
        });

        try {
            const legacyDump = await parseBuild(legacy);
            const modernDump = await parseBuild(modern);
            const members = legacyDump.Classes.get('Example')!.Members;

            expect(members[0]).toMatchObject({ ValueType: { Category: 'DataType', Name: 'ContentId' } });
            expect(members[1]).toMatchObject({ ValueType: { Category: 'Class', Name: 'Content?' } });
            expect(members[2]).toMatchObject({ Parameters: [{ Type: { Name: 'ContentId?' } }] });
            expect(members[3]).toMatchObject({
                Parameters: [{ Type: { Name: 'ContentId' } }],
                ReturnType: { SubTypes: [
                    { Name: 'ContentId' }, { SubTypes: [{ Name: 'ContentId' }] },
                ] },
            });
            expect(modernDump.Classes.get('Example')!.Members[0]).toMatchObject({ ValueType: { Name: 'Content' } });

            expect(await compareBuilds(legacy, historical)).toEqual([]);
            expect(await compareBuilds(historical, legacy)).toEqual([]);
            const changes = await compareBuilds(legacy, modern);
            expect(changes.some(change => change.Target.Name === 'Asset' && change.Field === 'value type')).toBe(true);
            expect(changes.some(change => change.Target.Name === 'Load')).toBe(true);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
