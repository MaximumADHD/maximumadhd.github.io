import { describe, expect, it } from 'vitest';
import { isHidden, parseDatabase } from '../apiDumpV1';
import { enrichDatabase } from '../apiDumpV2';
import { compareDatabases, diffText } from '../differ';

const v1 = () => parseDatabase({
    Classes: [{
        Name: 'Part',
        Superclass: '<<<ROOT>>>',
        Members: [{
            MemberType: 'Function',
            Name: 'Step',
            Parameters: [],
            ReturnType: { Name: 'null', Category: 'Primitive' },
        }],
    }],
    Enums: [],
});

const v2 = (security: string, simulationAccess: boolean) => ({
    classes: [{
        name: 'Part',
        security,
        members: [{ name: 'Step', memberType: 'Function', simulationAccess }],
    }],
});

function enriched(security: string, simulationAccess: boolean) {
    const database = v1();
    enrichDatabase(database, v2(security, simulationAccess));
    return database;
}

describe('enrichDatabase', () => {
    it('fills in class security and simulation access', () => {
        const part = enriched('RobloxEngine', true).Classes.get('Part')!;

        expect(part.Security).toBe('RobloxSecurity');
        expect(part.SecurityKnown).toBe(true);
        expect(part.Members[0].SimulationAccess).toBe(true);
    });

    it('hides members of high security classes', () => {
        expect(isHidden(enriched('RobloxScript', false).Classes.get('Part')!.Members[0])).toBe(true);
        expect(isHidden(enriched('Plugin', false).Classes.get('Part')!.Members[0])).toBe(false);
    });

    it('diffs v2 data only when both dumps have it', () => {
        const lines = (a: ReturnType<typeof v1>, b: ReturnType<typeof v1>) =>
            compareDatabases(a, b).map(diff => diffText(diff));

        expect(lines(enriched('None', false), enriched('Plugin', true)).join('\n'))
            .toMatch(/security of Class Part[\s\S]*\{🔒Plugin\}[\s\S]*simulation access of Function Part:Step[\s\S]*\{🚀SimAccess\}/);

        expect(lines(v1(), enriched('Plugin', true))).toEqual([]);
    });
});
