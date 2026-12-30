import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseDatabase, type FunctionDescriptor } from '../apiDumpV1';
import { DiffView } from '../Components/DiffView';
import { compareDatabases, diffText } from '../differ';
import { descriptorText } from '../format';

describe('descriptorText', () => {
    it('prints Duplicate members without their underscore suffix', () => {
        const database = parseDatabase({
            Classes: [{
                Name: 'DataModel',
                Superclass: '<<<ROOT>>>',
                Members: [
                    { MemberType: 'Event', Name: 'Close_', Tags: ['Duplicate'], Parameters: [] },
                    { MemberType: 'Event', Name: 'Shutdown_', Parameters: [] },
                ],
            }],
            Enums: [],
        });

        const [duplicate, other] = database.Classes.get('DataModel')!.Members;

        expect(duplicate.Name).toBe('Close_');
        expect(descriptorText(duplicate)).toBe('Event DataModel.Close');
        expect(descriptorText(other)).toBe('Event DataModel.Shutdown_');
    });

    it('accepts unnamed parameters from API dumps', () => {
        const database = parseDatabase({
            Classes: [{
                Name: 'DataModel',
                Superclass: '<<<ROOT>>>',
                Members: [{
                    MemberType: 'Function',
                    Name: 'Ping',
                    Parameters: [{ Name: '', Type: { Name: 'string', Category: 'Primitive' } }],
                    ReturnType: { Name: 'void', Category: 'Primitive' },
                }],
            }],
            Enums: [],
        });

        const fn = database.Classes.get('DataModel')!.Members[0] as FunctionDescriptor;
        expect(fn.Parameters[0].Name).toBe('');
    });
});

describe('combined change formatting', () => {
    it.each([
        [false, false, 'read permissions and write permissions'],
        [true, false, 'read permissions, write permissions, and serialization'],
        [true, true, 'read permissions, write permissions, category, and serialization'],
    ])('formats multiple fields without duplicate commas', (load, category, expected) => {
        const database = (newer: boolean) => parseDatabase({
            Classes: [{
                Name: 'Decal',
                Superclass: '<<<ROOT>>>',
                Members: [{
                    MemberType: 'Property',
                    Name: 'LocalizedTextureContent',
                    Category: newer && category ? 'Behavior' : 'Data',
                    Security: {
                        Read: 'RobloxScriptSecurity',
                        Write: newer ? 'NotAccessibleSecurity' : 'RobloxScriptSecurity',
                    },
                    Serialization: { CanSave: false, CanLoad: newer && load },
                    ValueType: { Category: 'Primitive', Name: 'string' },
                }],
            }],
            Enums: [],
        });

        const diffs = compareDatabases(database(false), database(true));
        expect(diffs).toHaveLength(1);
        expect(diffs[0].Field).toBe(expected);
        expect(diffs[0].From).toHaveLength(2 + Number(load) + Number(category));
        expect(diffs[0].To).toHaveLength(diffs[0].From.length);
        expect(diffText(diffs[0])).toContain(`the ${expected} of Property Decal.LocalizedTextureContent`);
        expect(renderToStaticMarkup(createElement(DiffView, { diffs }))).toContain(expected);
    });
});
