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
    it('ignores the machine-dependent NetworkSettings default without suppressing other changes', () => {
        const make = (value: string, category: string) => {
            const property = (name: string) => ({
                MemberType: 'Property',
                Name: name,
                Category: name === 'EmulatedTotalMemoryInMb' ? category : 'Data',
                Security: { Read: 'None', Write: 'None' },
                ValueType: { Category: 'Primitive', Name: 'int' },
                Default: value,
            });

            return parseDatabase({
                Classes: [
                    { Name: 'NetworkSettings', Superclass: '<<<ROOT>>>', Members: [
                        property('EmulatedTotalMemoryInMb'), property('OtherProperty'),
                    ] },
                    { Name: 'OtherSettings', Superclass: '<<<ROOT>>>', Members: [
                        property('EmulatedTotalMemoryInMb'),
                    ] },
                ],
                Enums: [],
            });
        };

        const diffs = compareDatabases(make('1024', 'Data'), make('2048', 'Behavior'));
        const target = diffs.find(diff =>
            diff.Target.DescriptorType === 'Property'
            && diff.Target.Parent.Name === 'NetworkSettings'
            && diff.Target.Name === 'EmulatedTotalMemoryInMb');

        expect(target?.Field).toBe('category');
        expect(diffs.filter(diff => diff.Field.includes('default value')).map(diff =>
            diff.Target.DescriptorType === 'Property' ? `${diff.Target.Parent.Name}.${diff.Target.Name}` : '',
        ).sort()).toEqual(['NetworkSettings.OtherProperty', 'OtherSettings.EmulatedTotalMemoryInMb']);
        expect(compareDatabases(make('1024', 'Data'), make('2048', 'Data')).some(diff =>
            diff.Target.DescriptorType === 'Property'
            && diff.Target.Parent.Name === 'NetworkSettings'
            && diff.Target.Name === 'EmulatedTotalMemoryInMb')).toBe(false);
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

    it('shows enum defaults as enum items and null instance defaults as nil', () => {
        const enums = compareDatabases(
            typedDatabase('Plastic', 'Material', 'Enum'),
            typedDatabase('Wood', 'Material', 'Enum'),
        );
        expect(diffText(enums[0])).toContain('Enum.Material.Plastic');
        expect(diffText(enums[0])).toContain('Enum.Material.Wood');
        expect(renderToStaticMarkup(createElement(DiffView, { diffs: enums }))).toContain('Enum.Material.Wood');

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

    it('uses v2 defaults over separately loaded full dumps in comparisons', async () => {
        const v2 = (defaultValue: string) => ({
            classes: [{
                name: 'Part',
                members: [{ name: 'Name', memberType: 'Property', type: { defaultValue } }],
            }],
        });
        const changes = await compareFiles({
            oldFile: file('old-API-Dump.json', dump()),
            newFile: file('new-API-Dump.json', dump()),
            oldFullFile: file('old-Full-API-Dump.json', dump('full-old')),
            newFullFile: file('new-Full-API-Dump.json', dump('full-new')),
            oldV2File: file('old-API-Dump-2.json', v2('v2-old')),
            newV2File: file('new-API-Dump-2.json', v2('v2-new')),
        });

        expect(changes).toHaveLength(1);
        expect(diffText(changes[0])).toContain('"v2-old"');
        expect(diffText(changes[0])).toContain('"v2-new"');
        expect(diffText(changes[0])).not.toContain('full-');
    });

    it('uses separate full dumps for defaults without adding their private properties to the diff', async () => {
        const changes = await compareFiles({
            oldFile: file('old-API-Dump.json', dump()),
            newFile: file('new-API-Dump.json', dump()),
            oldFullFile: file('old-Full-API-Dump.json', dump('old', true)),
            newFullFile: file('new-Full-API-Dump.json', dump('new', true)),
        });

        expect(changes).toHaveLength(1);
        expect(changes[0].Field).toBe('default value');
        expect(changes[0].Target.Name).toBe('Name');
        expect(diffText(changes[0])).toContain('"old"');
        expect(diffText(changes[0])).toContain('"new"');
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
