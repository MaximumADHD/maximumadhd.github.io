import { describe, expect, it } from 'vitest';
import { parseDatabase } from '../apiDumpV1';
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
});
