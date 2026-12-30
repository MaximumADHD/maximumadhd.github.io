import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseDatabase } from '../apiDumpV1';
import { enrichDatabase } from '../apiDumpV2';
import { compareBuilds } from '../archiveJobs';
import { DiffView } from '../Components/DiffView';
import { compareDatabases, diffText } from '../differ';
import { compareFiles } from '../worker';
import type { CompareRequest, CompareResponse } from '../worker';

function dump(defaultValue?: string, extra = false) {
    const property = (name: string, value?: string) => ({
        MemberType: 'Property',
        Name: name,
        Category: 'Data',
        Security: { Read: 'None', Write: 'None' },
        ValueType: { Category: 'Primitive', Name: 'string' },
        ...(value === undefined ? {} : { Default: value }),
    });

    return {
        Classes: [{
            Name: 'Part',
            Superclass: '<<<ROOT>>>',
            Members: [property('Name', defaultValue), ...(extra ? [property('Private', 'secret')] : [])],
        }],
        Enums: [],
    };
}

function withV2(defaultValue?: string, fullDefault?: string) {
    const database = parseDatabase(dump(fullDefault));
    enrichDatabase(database, {
        classes: [{
            name: 'Part',
            members: [{
                name: 'Name',
                memberType: 'Property',
                type: { type: 'string', defaultValue },
            }],
        }],
    });
    return database;
}

function typedDatabase(defaultValue: string | undefined, type: string, category = 'Primitive',
    options: { tags?: string[]; write?: string } = {}) {
    const raw = dump(defaultValue);
    const descriptor = raw.Classes[0];
    const property = descriptor.Members[0];

    return parseDatabase({
        ...raw,
        Classes: [{
            ...descriptor,
            Members: [{
                ...property,
                ValueType: { Category: category, Name: type },
                Tags: options.tags ?? [],
                Security: { Read: 'None', Write: options.write ?? 'None' },
            }],
        }],
    });
}

function file(name: string, value: unknown): File {
    return new File([JSON.stringify(value)], name, { type: 'application/json' });
}

describe('property default diffs', () => {
    it('ignores the machine-dependent NetworkSettings.EmulatedTotalMemoryInMB default without suppressing other changes', () => {
        const name = 'EmulatedTotalMemoryInMB';
        const make = (value: string, category: string) => {
            const property = (propertyName: string) => ({
                MemberType: 'Property',
                Name: propertyName,
                Category: propertyName === name ? category : 'Data',
                Security: { Read: 'None', Write: 'None' },
                ValueType: { Category: 'Primitive', Name: 'int' },
                Default: value,
            });

            return parseDatabase({
                Classes: [
                    { Name: 'NetworkSettings', Superclass: '<<<ROOT>>>', Members: [
                        property(name), property('OtherProperty'),
                    ] },
                    { Name: 'OtherSettings', Superclass: '<<<ROOT>>>', Members: [
                        property(name),
                    ] },
                ],
                Enums: [],
            });
        };

        const diffs = compareDatabases(make('1024', 'Data'), make('2048', 'Behavior'));
        const target = diffs.find(diff =>
            diff.Target.DescriptorType === 'Property'
            && diff.Target.Parent.Name === 'NetworkSettings'
            && diff.Target.Name === name);

        expect(target?.Field).toBe('category');
        expect(diffs.filter(diff => diff.Field.includes('default value')).map(diff =>
            diff.Target.DescriptorType === 'Property' ? `${diff.Target.Parent.Name}.${diff.Target.Name}` : '',
        ).sort()).toEqual(['NetworkSettings.OtherProperty', `OtherSettings.${name}`]);
        expect(compareDatabases(make('1024', 'Data'), make('2048', 'Data')).some(diff =>
            diff.Target.DescriptorType === 'Property'
            && diff.Target.Parent.Name === 'NetworkSettings'
            && diff.Target.Name === name)).toBe(false);
    });

    it('renders numeric and boolean defaults using their declared types', () => {
        const numeric = compareDatabases(typedDatabase('1', 'float'), typedDatabase('2.5', 'float'));
        expect(numeric[0].From[0]).toEqual({ Type: 'number', Value: 1 });
        expect(numeric[0].To[0]).toEqual({ Type: 'number', Value: 2.5 });
        expect(diffText(numeric[0])).toContain('from 1 to 2.5');
        expect(renderToStaticMarkup(createElement(DiffView, { diffs: numeric }))).toContain('class="Int32">2.5');
        expect(compareDatabases(typedDatabase('1.0', 'float'), typedDatabase('1', 'float'))).toEqual([]);

        const newer = typedDatabase(undefined, 'bool');
        enrichDatabase(newer, {
            classes: [{ name: 'Part', members: [{ name: 'Name', memberType: 'Property', type: { defaultValue: 'true' } }] }],
        });
        const boolean = compareDatabases(typedDatabase('false', 'bool'), newer);
        expect(boolean[0].From[0]).toEqual({ Type: 'boolean', Value: false });
        expect(boolean[0].To[0]).toEqual({ Type: 'boolean', Value: true });
        expect(renderToStaticMarkup(createElement(DiffView, { diffs: boolean }))).toContain('class="boolean">true');

        const strings = compareDatabases(typedDatabase('1', 'string'), typedDatabase('2', 'string'));
        expect(strings[0].From[0]).toEqual({ Type: 'Default', Value: '1' });
        expect(diffText(strings[0])).toContain('"1"');
    });

    it('renders Color3 defaults as hex colors with swatches', () => {
        const newer = typedDatabase(undefined, 'Color3', 'DataType');
        enrichDatabase(newer, {
            classes: [{ name: 'Part', members: [{ name: 'Name', memberType: 'Property', type: { defaultValue: '0.5, 0.5, 0.5' } }] }],
        });
        const changes = compareDatabases(typedDatabase('0.7, 0.7, 0.7', 'Color3', 'DataType'), newer);

        expect(changes).toHaveLength(1);
        expect(diffText(changes[0])).toContain('#B3B3B3');
        expect(diffText(changes[0])).toContain('#808080');
        const markup = renderToStaticMarkup(createElement(DiffView, { diffs: changes }));
        expect(markup).toContain('class="ColorSwatch" style="background-color:#B3B3B3"');
        expect(markup).toContain('class="ColorSwatch" style="background-color:#808080"');
        expect(markup).toContain('<span class="String">#808080</span>');

        const endpoints = compareDatabases(
            typedDatabase('0, .5, 1', 'Color3', 'DataType'),
            typedDatabase('1e0, 0, 0', 'Color3', 'DataType'),
        );
        expect(diffText(endpoints[0])).toContain('#0080FF');
        expect(diffText(endpoints[0])).toContain('#FF0000');
    });

    it('preserves Color3 precision when distinct values round to the same hex', () => {
        expect(compareDatabases(
            typedDatabase('0.5000, 0, 0', 'Color3', 'DataType'),
            typedDatabase('0.5, 0, 0', 'Color3', 'DataType'),
        )).toEqual([]);

        const changes = compareDatabases(
            typedDatabase('0.5001, 0, 0', 'Color3', 'DataType'),
            typedDatabase('0.5002, 0, 0', 'Color3', 'DataType'),
        );
        expect(changes).toHaveLength(1);
        expect(diffText(changes[0])).toContain('#800000 (0.5001, 0, 0)');
        expect(diffText(changes[0])).toContain('#800000 (0.5002, 0, 0)');
        expect(renderToStaticMarkup(createElement(DiffView, { diffs: changes }))).toContain('(0.5002, 0, 0)');
    });

    it('preserves malformed and out-of-range Color3 defaults without clamping', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            for (const value of ['1.1, 0, 0', '0, nope, 0', '0, 0']) {
                const changes = compareDatabases(
                    typedDatabase(value, 'Color3', 'DataType'), typedDatabase('0, 0, 0', 'Color3', 'DataType'),
                );
                expect(changes[0].From[0]).toEqual({ Type: 'Default', Value: value });
            }
            expect(warn).toHaveBeenCalledTimes(3);
            expect(compareDatabases(typedDatabase('0, 0, 0', 'string'), typedDatabase('1, 1, 1', 'string'))[0].From[0])
                .toEqual({ Type: 'Default', Value: '0, 0, 0' });
        } finally {
            warn.mockRestore();
        }
    });

    it('retains precision for large integers and handles infinite numeric defaults', () => {
        const changes = compareDatabases(
            typedDatabase('9007199254740992', 'int64'),
            typedDatabase('9007199254740993', 'int64'),
        );
        expect(changes[0].From[0]).toEqual({ Type: 'number', Value: 9007199254740992n });
        expect(changes[0].To[0]).toEqual({ Type: 'number', Value: 9007199254740993n });
        expect(diffText(changes[0])).toContain('9007199254740993');
        expect(renderToStaticMarkup(createElement(DiffView, { diffs: changes }))).toContain('9007199254740993');

        const infinite = compareDatabases(typedDatabase('0', 'float'), typedDatabase('INF', 'float'));
        expect(infinite[0].To[0]).toEqual({ Type: 'number', Value: Infinity });
        expect(diffText(infinite[0])).toContain('Infinity');
    });

    it('compares enum defaults and null instance defaults using their types', () => {
        const enums = compareDatabases(
            typedDatabase('Plastic', 'Material', 'Enum'),
            typedDatabase('Wood', 'Material', 'Enum'),
        );
        expect(diffText(enums[0])).toContain('Enum.Material.Plastic');
        expect(diffText(enums[0])).toContain('Enum.Material.Wood');
        expect(renderToStaticMarkup(createElement(DiffView, { diffs: enums })))
            .toContain('<span class="String">&quot;Wood&quot;</span>');

        const instances = compareDatabases(
            typedDatabase('nullptr', 'Instance', 'Class'),
            typedDatabase('Workspace', 'Instance', 'Class'),
        );
        expect(instances[0].From[0]).toEqual({ Type: 'nil', Value: null });
        expect(diffText(instances[0])).toContain('nil');
    });

    it('ignores defaults when either version is read-only, without hiding other changes', () => {
        const writable = typedDatabase('old', 'string');
        const oldReadOnly = typedDatabase('old', 'string', 'Primitive', { tags: ['ReadOnly'] });
        const newReadOnly = typedDatabase('new', 'string', 'Primitive', { tags: ['ReadOnly'] });
        const readOnlySecurity = typedDatabase('new', 'string', 'Primitive', { write: 'NotAccessibleSecurity' });
        const writableNew = typedDatabase('new', 'string');

        expect(compareDatabases(oldReadOnly, newReadOnly)).toEqual([]);
        for (const changes of [
            compareDatabases(writable, newReadOnly),
            compareDatabases(oldReadOnly, writableNew),
            compareDatabases(writable, readOnlySecurity),
        ]) {
            expect(changes.length).toBeGreaterThan(0);
            expect(changes.some(change => change.Field.includes('default value'))).toBe(false);
        }
        expect(compareDatabases(writable, writableNew)[0].Field).toBe('default value');
    });

    it('compares full and v2 defaults, including empty strings and escaped text', () => {
        const changes = compareDatabases(parseDatabase(dump('')), withV2('new\n"value'));
        expect(changes).toHaveLength(1);
        expect(changes[0].Field).toBe('default value');
        expect(diffText(changes[0])).toContain('from: ""');
        expect(diffText(changes[0])).toContain('to: "new\\n\\"value"');
        expect(renderToStaticMarkup(createElement(DiffView, { diffs: changes }))).toContain('new\\n');
        expect(compareDatabases(withV2('same'), parseDatabase(dump('same')))).toEqual([]);
    });

    it('prefers available v2 defaults and falls back to full-dump defaults', () => {
        const unavailable = '__api_dump_class_not_creatable__';
        expect(compareDatabases(parseDatabase(dump()), withV2('value'))).toEqual([]);
        expect(compareDatabases(parseDatabase(dump(unavailable)), withV2('value'))).toEqual([]);
        expect(compareDatabases(withV2('value', unavailable), parseDatabase(dump('value')))).toEqual([]);
        expect(compareDatabases(withV2('v2', 'full'), parseDatabase(dump('v2')))).toEqual([]);
        expect(compareDatabases(withV2('', 'full'), parseDatabase(dump('')))).toEqual([]);
        expect(compareDatabases(withV2(undefined, 'full'), parseDatabase(dump('full')))).toEqual([]);
        expect(compareDatabases(withV2(unavailable, 'full'), parseDatabase(dump('full')))).toEqual([]);
    });

    it('renders v2 Content XML defaults as compact values in comparisons', async () => {
        const contentDump = (value?: string) => {
            const raw = dump(value);
            return {
                ...raw,
                Classes: [{
                    ...raw.Classes[0],
                    Members: [{
                        ...raw.Classes[0].Members[0],
                        ValueType: { Category: 'DataType', Name: 'Content' },
                    }],
                }],
            };
        };
        const xml = (uri: string) => `<Content name="Name">\n\t<uri>${uri}</uri>\n</Content>`;
        const v2 = (defaultValue: string) => ({
            classes: [{
                name: 'Part',
                members: [{ name: 'Name', memberType: 'Property', type: { defaultValue } }],
            }],
        });
        const changes = await compareFiles({
            old: {
                file: file('old-API-Dump.json', contentDump()),
                fullFile: file('old-Full-API-Dump.json', contentDump('full-old')),
                v2File: file('old-API-Dump-2.json', v2(xml('rbxassetid://123'))),
            },
            new: {
                file: file('new-API-Dump.json', contentDump()),
                fullFile: file('new-Full-API-Dump.json', contentDump('full-new')),
                v2File: file('new-API-Dump-2.json', v2(xml('rbxassetid://456'))),
            },
        });

        expect(changes).toHaveLength(1);
        const text = diffText(changes[0]);
        expect(text).toContain('Content.fromUri("rbxassetid://123")');
        expect(text).toContain('Content.fromUri("rbxassetid://456")');
        expect(text).not.toContain('<Content');
        expect(text).not.toContain('full-');
        const markup = renderToStaticMarkup(createElement(DiffView, { diffs: changes }));
        expect(markup).toContain('<span class="String">&quot;rbxassetid://123&quot;</span>');
        expect(markup).toContain('<span class="String">&quot;rbxassetid://456&quot;</span>');
        expect(markup).not.toContain('&lt;Content');

        const fallback = await compareFiles({
            old: {
                file: file('old-API-Dump.json', contentDump()),
                fullFile: file('old-Full-API-Dump.json', contentDump(xml('rbxassetid://123'))),
                v2File: file('old-API-Dump-2.json', v2('__api_dump_no_string_value__')),
            },
            new: { file: file('new-Full-API-Dump.json', contentDump(xml('rbxassetid://456'))) },
        });
        expect(diffText(fallback[0])).toContain('Content.fromUri("rbxassetid://123")');
        expect(diffText(fallback[0])).toContain('Content.fromUri("rbxassetid://456")');
    });

    it('collapses equivalent Content XML safely and preserves unrecognized or non-Content values', () => {
        const original = '<Content name="Name">\n\t<uri>rbxasset://image?a=1&amp;b=2</uri>\n</Content>';
        const equivalent = "<Content name='Other'><uri>rbxasset://image?a=1&#38;b=2</uri></Content>";
        expect(compareDatabases(typedDatabase(original, 'Content', 'DataType'),
            typedDatabase(equivalent, 'Content', 'DataType'))).toEqual([]);

        const changes = compareDatabases(
            typedDatabase('<Content name="Name"><null /></Content>', 'Content', 'DataType'),
            typedDatabase(original, 'Content', 'DataType'),
        );
        expect(diffText(changes[0])).toContain('Content.none');
        expect(diffText(changes[0])).toContain('Content.fromUri("rbxasset://image?a=1&b=2")');
        const markup = renderToStaticMarkup(createElement(DiffView, { diffs: changes }));
        expect(markup).toContain('<span class="String">null</span>');
        expect(markup).toContain('<span class="String">&quot;rbxasset://image?a=1&amp;b=2&quot;</span>');

        const unknown = '<Content name="Name"><object>reference</object></Content>';
        const fallback = compareDatabases(
            typedDatabase(unknown, 'Content', 'DataType'), typedDatabase(original, 'Content', 'DataType'),
        );
        expect(fallback[0].From[0]).toEqual({ Type: 'Default', Value: unknown });
        const invalid = '<Content><uri>rbxasset://image?x=&#0;</uri></Content>';
        const malformed = compareDatabases(
            typedDatabase(invalid, 'Content', 'DataType'), typedDatabase(original, 'Content', 'DataType'),
        );
        expect(malformed[0].From[0]).toEqual({ Type: 'Default', Value: invalid });
        expect(compareDatabases(typedDatabase(original, 'string'), typedDatabase(equivalent, 'string')))
            .toHaveLength(1);
    });

    it('uses v2 defaults over separately loaded full dumps in comparisons', async () => {
        const v2 = (defaultValue: string) => ({
            classes: [{
                name: 'Part',
                members: [{ name: 'Name', memberType: 'Property', type: { defaultValue } }],
            }],
        });
        const changes = await compareFiles({
            old: {
                file: file('old-API-Dump.json', dump()),
                fullFile: file('old-Full-API-Dump.json', dump('full-old')),
                v2File: file('old-API-Dump-2.json', v2('v2-old')),
            },
            new: {
                file: file('new-API-Dump.json', dump()),
                fullFile: file('new-Full-API-Dump.json', dump('full-new')),
                v2File: file('new-API-Dump-2.json', v2('v2-new')),
            },
        });

        expect(changes).toHaveLength(1);
        expect(diffText(changes[0])).toContain('"v2-old"');
        expect(diffText(changes[0])).toContain('"v2-new"');
        expect(diffText(changes[0])).not.toContain('full-');
    });

    it('uses separate full dumps for defaults without adding their private properties to the diff', async () => {
        const changes = await compareFiles({
            old: {
                file: file('old-API-Dump.json', dump()),
                fullFile: file('old-Full-API-Dump.json', dump('old', true)),
            },
            new: {
                file: file('new-API-Dump.json', dump()),
                fullFile: file('new-Full-API-Dump.json', dump('new', true)),
            },
        });

        expect(changes).toHaveLength(1);
        expect(changes[0].Field).toBe('default value');
        expect(changes[0].Target.Name).toBe('Name');
        expect(diffText(changes[0])).toContain('"old"');
        expect(diffText(changes[0])).toContain('"new"');
    });

    it.each([false, true])('compares matching dump coverage when the older full dump is genuine: %s', async (genuineFull) => {
        const content = (value?: string, names: string[] = []) => {
            const raw = dump(value);
            return {
                ...raw,
                Classes: [{
                    ...raw.Classes[0],
                    Members: [
                        { ...raw.Classes[0].Members[0], ValueType: { Category: 'DataType', Name: 'Color3' } },
                        ...names.map(name => ({
                            ...raw.Classes[0].Members[0], Name: name, Tags: ['NotScriptable'],
                        })),
                    ],
                }],
            };
        };
        const oldPartial = content();
        const newPartial = content();
        const oldFull = genuineFull ? content('0.7, 0.7, 0.7', ['ExistingPrivate']) : oldPartial;
        const newFull = content('0.5, 0.5, 0.5', ['ExistingPrivate', 'NewPrivate']);
        const v2 = (value: string) => ({
            classes: [{
                name: 'Part',
                members: [{ name: 'Name', memberType: 'Property', type: { defaultValue: value } }],
            }],
        });
        const requests: CompareRequest[] = [];

        vi.stubGlobal('fetch', async (url: string) => {
            const old = url.includes('version-old');
            if (url.endsWith('API-Dump-2.json'))
                return Response.json(v2(old ? '0.7, 0.7, 0.7' : '0.5, 0.5, 0.5'));
            if (url.endsWith('Full-API-Dump.json'))
                return Response.json(old ? oldFull : newFull);
            if (url.endsWith('API-Dump.json'))
                return Response.json(old ? oldPartial : newPartial);
            return new Response(null, { status: 404 });
        });
        vi.stubGlobal('Worker', class {
            onmessage: ((event: MessageEvent<CompareResponse>) => void) | null = null;

            postMessage(request: CompareRequest) {
                requests.push(request);
                compareFiles(request).then(diffs =>
                    this.onmessage?.(new MessageEvent('message', { data: { ok: true, diffs } })));
            }

            terminate() {}
        });

        try {
            const build = { Group: 'production', Version: '0.1.0.1' };
            const changes = await compareBuilds(
                { ...build, GUID: 'version-old', Source: genuineFull ? 'live' : 'archive' },
                { ...build, GUID: 'version-new', Source: genuineFull ? 'archive' : 'live' },
            );
            const color = changes.find(change => change.Target.Name === 'Name');
            expect(color?.Field).toContain('default value');
            expect(diffText(color!)).toContain('#B3B3B3');
            expect(diffText(color!)).toContain('#808080');
            expect(changes.some(change => change.Type === 'Added' && change.Target.Name === 'ExistingPrivate')).toBe(false);
            expect(changes.some(change => change.Type === 'Added' && change.Target.Name === 'NewPrivate')).toBe(genuineFull);
            expect(requests[0].old.file.name.endsWith('Full-API-Dump.json')).toBe(genuineFull);
            expect(requests[0].new.file.name.endsWith('Full-API-Dump.json')).toBe(genuineFull);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('reports an error when compatible dump coverage is unavailable', async () => {
        vi.stubGlobal('fetch', async (url: string) => {
            if (url.includes('version-old') && url.endsWith('/API-Dump.json'))
                return Response.json(dump());
            if (url.includes('version-new') && url.endsWith('-Full-API-Dump.json'))
                return Response.json(dump('new', true));
            return new Response(null, { status: 404 });
        });

        try {
            const build = { Group: 'production', Version: '0.1.0.1' };
            await expect(compareBuilds(
                { ...build, GUID: 'version-old', Source: 'archive' },
                { ...build, GUID: 'version-new', Source: 'live' },
            )).rejects.toThrow('Cannot compare full and partial API dumps');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('fetches full dumps for a partial-archive comparison and passes them to the worker', async () => {
        const requested: string[] = [];
        vi.stubGlobal('fetch', async (url: string) => {
            requested.push(url);

            if (url.endsWith('/Full-API-Dump.json'))
                return Response.json(dump(url.includes('version-old') ? 'old' : 'new', true));
            if (url.endsWith('/API-Dump.json'))
                return Response.json(dump());

            return new Response(null, { status: 404 });
        });

        vi.stubGlobal('Worker', class {
            onmessage: ((event: MessageEvent<CompareResponse>) => void) | null = null;

            postMessage(request: CompareRequest) {
                compareFiles(request).then(diffs =>
                    this.onmessage?.(new MessageEvent('message', { data: { ok: true, diffs } })));
            }

            terminate() {}
        });

        try {
            const build = { Group: 'production', Version: '0.1.0.1', Source: 'archive' as const };
            const changes = await compareBuilds(
                { ...build, GUID: 'version-old' },
                { ...build, GUID: 'version-new' },
            );

            expect(changes).toHaveLength(1);
            expect(changes[0].Field).toBe('default value');
            expect(requested.filter(url => url.endsWith('/Full-API-Dump.json'))).toHaveLength(2);
            expect(diffText(changes[0])).toContain('"old"');
            expect(diffText(changes[0])).toContain('"new"');
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
