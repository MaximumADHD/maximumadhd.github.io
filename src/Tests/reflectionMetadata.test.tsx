// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseDatabase } from '../apiDumpV1';
import { DescriptorView } from '../Components/DescriptorViews';
import { compareDatabases } from '../differ';
import { applyReflectionMetadata, parseReflectionMetadata } from '../rmd';

const archive = 'public/archives/retro/builds/version-0aaa070326033680';

function historicalDatabase() {
    return parseDatabase(JSON.parse(readFileSync(`${archive}/API-Dump.json`, 'utf8')));
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe('reflection metadata', () => {
    it('preserves dump tags while using archived summaries', () => {
        const database = historicalDatabase();
        const instance = database.Classes.get('Instance')!;
        const children = instance.Members.find(member => member.Name === 'children')!;
        const clone = instance.Members.find(member => member.Name === 'clone')!;

        children.Tags.push('Deprecated');
        applyReflectionMetadata(database, parseReflectionMetadata(readFileSync(`${archive}/ReflectionMetadata.xml`, 'utf8')));

        expect(children.Tags).toContain('Deprecated');
        expect(children.ReflectionSummary).toBeNull();
        expect(clone.ReflectionSummary).toBe("Returns a copy of this Object and all its children. The copy's Parent is nil");
        expect(database.Classes.get('Hopper')!.Tags).toContain('Deprecated');
    });

    it('ignores reflection deprecation changes but still diffs dump tags', () => {
        const database = historicalDatabase();
        const other = historicalDatabase();
        const metadata = parseReflectionMetadata(`<roblox><Item class="ReflectionMetadataClasses">
            <Item class="ReflectionMetadataClass"><Properties><string name="Name">Instance</string><bool name="Deprecated">true</bool></Properties>
                <Item class="ReflectionMetadataFunctions">
                    <Item class="ReflectionMetadataMember"><Properties>
                        <string name="Name">clone</string><bool name="Deprecated">true</bool>
                        <string name="summary">Use &lt;code&gt;Copy&lt;/code&gt; instead.</string>
                    </Properties></Item>
                </Item>
            </Item>
        </Item></roblox>`);
        applyReflectionMetadata(database, metadata);
        const clone = database.Classes.get('Instance')!.Members.find(member => member.Name === 'clone')!;
        expect(database.Classes.get('Instance')!.Tags).not.toContain('Deprecated');
        expect(clone.Tags).not.toContain('Deprecated');
        expect(clone.ReflectionSummary).toBe('Use `Copy` instead.');
        expect(database.Classes.get('Hopper')!.Tags).toContain('Service');
        expect(database.Classes.get('Hopper')!.Tags).toEqual(other.Classes.get('Hopper')!.Tags);
        expect(compareDatabases(database, other)).toEqual([]);

        clone.Tags.push('Deprecated');
        expect(compareDatabases(other, database).some(diff =>
            diff.Type === 'Added' && diff.Context?.Type === 'Tags' && diff.Context.Value.includes('Deprecated'))).toBe(true);
        expect(compareDatabases(database, other).some(diff =>
            diff.Type === 'Removed' && diff.Context?.Type === 'Tags' && diff.Context.Value.includes('Deprecated'))).toBe(true);
    });

    it('rejects invalid metadata rather than treating it as an empty archive', () => {
        expect(() => parseReflectionMetadata('<roblox>')).toThrow('Invalid ReflectionMetadata.xml');
    });

    it('shows the historical summary without requesting modern documentation', async () => {
        vi.stubGlobal('ResizeObserver', class {
            observe() {}
            unobserve() {}
            disconnect() {}
        });
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        const database = historicalDatabase();
        applyReflectionMetadata(database, parseReflectionMetadata(readFileSync(`${archive}/ReflectionMetadata.xml`, 'utf8')));
        const clone = database.Classes.get('Instance')!.Members.find(member => member.Name === 'clone')!;

        render(<DescriptorView desc={clone} />);
        fireEvent.focus(screen.getByRole('link', { name: 'clone' }));

        expect(await screen.findByText("Returns a copy of this Object and all its children. The copy's Parent is nil")).toBeTruthy();
        expect(fetch).not.toHaveBeenCalled();
    });

    it('does not replace a missing historical summary with conflicting modern documentation', () => {
        vi.stubGlobal('ResizeObserver', class {
            observe() {}
            unobserve() {}
            disconnect() {}
        });
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        const database = historicalDatabase();
        applyReflectionMetadata(database, parseReflectionMetadata(readFileSync(`${archive}/ReflectionMetadata.xml`, 'utf8')));
        const children = database.Classes.get('Instance')!.Members.find(member => member.Name === 'children')!;

        render(<DescriptorView desc={children} />);
        fireEvent.focus(screen.getByRole('link', { name: 'children' }));

        expect(fetch).not.toHaveBeenCalled();
    });
});
