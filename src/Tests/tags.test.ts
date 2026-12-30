import { describe, expect, it } from 'vitest';
import { parseDatabase } from '../apiDumpV1';
import { compareDatabases, diffText } from '../differ';

function member(name: string, tags: string[] = []) {
    return {
        MemberType: 'Function',
        Name: name,
        Tags: tags,
        Parameters: [],
        ReturnType: { Category: 'Primitive', Name: 'void' },
    };
}

function database(members: ReturnType<typeof member>[], classTags: string[] = []) {
    return parseDatabase({
        Classes: [{ Name: 'Instance', Superclass: '<<<ROOT>>>', Tags: classTags, Members: members }],
        Enums: [],
    });
}

describe('historical tags', () => {
    it('normalizes known tag casing across descriptors and preserves unknown tags', () => {
        const parsed = parseDatabase({
            Classes: [{
                Name: 'Instance',
                Superclass: '<<<ROOT>>>',
                Tags: ['preliminary', 'PRELIMINARY', 'backend', 'customTag'],
                Members: [
                    member('findFirstChild', ['noyield', 'NoYield', 'writeonly', 'deprecated']),
                    member('Other', ['readonly', 'notreplicated']),
                ],
            }],
            Enums: [{
                Name: 'Example',
                Tags: ['PRELIMINARY'],
                Items: [{ Name: 'Item', Value: 0, Tags: ['noyield'] }],
            }],
        });
        const instance = parsed.Classes.get('Instance')!;
        expect(instance.Tags).toEqual(['Preliminary', 'Backend', 'customTag']);
        expect(instance.Members[0].Tags).toEqual(['NoYield', 'WriteOnly', 'Deprecated']);
        expect(instance.Members[1].Tags).toEqual(['ReadOnly']);
        expect(parsed.Enums.get('Example')!.Tags).toEqual(['Preliminary']);
        expect(parsed.Enums.get('Example')!.Items[0].Tags).toEqual(['NoYield']);
    });

    it('does not report changes caused only by tag casing', () => {
        const before = database([member('findFirstChild', ['NoYield', 'Preliminary'])]);
        const after = database([member('findFirstChild', ['noyield', 'preliminary'])]);
        expect(compareDatabases(before, after)).toEqual([]);
    });
});

describe('added deprecated members', () => {
    it('keeps Deprecated for camelCase members while retaining existing behavior for other names and removals', () => {
        const before = database([]);
        const after = database([
            member('findFirstChild', ['deprecated']),
            member('children', ['Deprecated']),
            member('clone_', ['Duplicate', 'Deprecated']),
            member('FindFirstChild', ['Deprecated']),
            member('snake_case', ['Deprecated']),
            member('regular'),
        ]);
        const added = compareDatabases(before, after);
        const byName = new Map(added.map(diff => [diff.Target.Name, diff]));

        for (const name of ['findFirstChild', 'children', 'clone_']) {
            expect(byName.get(name)!.Target.Tags).toContain('Deprecated');
            expect(diffText(byName.get(name)!)).toContain('[Deprecated]');
        }
        for (const name of ['FindFirstChild', 'snake_case']) {
            expect(byName.get(name)!.Target.Tags).toContain('Preliminary');
            expect(byName.get(name)!.Target.Tags).not.toContain('Deprecated');
        }
        expect(byName.get('regular')!.Target.Tags).toEqual([]);

        const removed = compareDatabases(after, before);
        expect(removed.find(diff => diff.Target.Name === 'findFirstChild')!.Target.Tags).toContain('Preliminary');
    });

    it('keeps Deprecated on camelCase members added with a new class', () => {
        const empty = parseDatabase({ Classes: [], Enums: [] });
        const added = compareDatabases(empty, database([
            member('findFirstChild', ['Deprecated']),
            member('FindFirstChild', ['Deprecated']),
            member('regular'),
        ]));
        const children = added.find(diff => diff.Target.DescriptorType === 'Class')!.Children;
        expect(children.find(diff => diff.Target.Name === 'findFirstChild')!.Target.Tags).toContain('Deprecated');
        expect(children.find(diff => diff.Target.Name === 'FindFirstChild')!.Target.Tags).toContain('Preliminary');
    });
});
