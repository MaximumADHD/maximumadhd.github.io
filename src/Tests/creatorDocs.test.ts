import { describe, expect, it, vi } from 'vitest';
import { docsKeyFromUrl, docsMarkdown, fetchDocsSummary, memberDocsKey, parameterDocsKey } from '../creatorDocs';

const ENGINE = 'https://create.roblox.com/docs/reference/engine';

describe('docsKeyFromUrl', () => {
    it('maps engine reference links to docs keys', () => {
        expect(docsKeyFromUrl(`${ENGINE}/classes/Instance`)).toBe('@roblox/globaltype/Instance');
        expect(docsKeyFromUrl(`${ENGINE}/classes/Instance#Clone`)).toBe('@roblox/globaltype/Instance.Clone');
        expect(docsKeyFromUrl(`${ENGINE}/datatypes/Vector3`)).toBe('@roblox/globaltype/Vector3');
        expect(docsKeyFromUrl(`${ENGINE}/enums/AccessModifierType`)).toBe('@roblox/global/Enum.AccessModifierType');
        expect(docsKeyFromUrl('https://create.roblox.com/docs/luau/numbers')).toBeUndefined();
    });
});

describe('fetchDocsSummary', () => {
    it('resolves parameter docs by name', async () => {
        vi.stubGlobal('fetch', async () => new Response(JSON.stringify({
            '@roblox/globaltype/Instance.FindFirstChild': {
                params: [
                    { name: 'self', documentation: '@roblox/globaltype/Instance.FindFirstChild/param/0' },
                    { name: 'name', documentation: '@roblox/globaltype/Instance.FindFirstChild/param/1' },
                ],
            },
            '@roblox/globaltype/Instance.FindFirstChild/param/1': { documentation: 'The <code>Instance.Name</code> to search for.' },
        })));

        const member = memberDocsKey('Instance', 'FindFirstChild');

        expect(await fetchDocsSummary(parameterDocsKey(member, 'name'))).toBe('The `Instance.Name` to search for.');
        expect(await fetchDocsSummary(parameterDocsKey(member, 'recursive'))).toBeNull();

        vi.unstubAllGlobals();
    });
});

describe('docsMarkdown', () => {
    it('converts docs HTML to markdown', () => {
        expect(docsMarkdown('The <strong>X</strong> of a <code>Vector3</code>, see <a href="../x.md">this</a> &amp; more.'))
            .toBe('The **X** of a `Vector3`, see this & more.');
    });
});
