// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { parseDatabase } from '../apiDumpV1';
import { DescriptorView } from '../Components/DescriptorViews';
import { DiffView } from '../Components/DiffView';
import { DumpView } from '../Components/DumpView';
import { compareDatabases } from '../differ';

function database(includeDeprecated: boolean) {
    const member = (name: string, tags: string[] = []) => ({
        MemberType: 'Function',
        Name: name,
        Tags: tags,
        Parameters: [{ Name: 'value', Type: { Category: 'Primitive', Name: 'string' } }],
        ReturnType: { Category: 'Primitive', Name: 'bool' },
    });

    return parseDatabase({
        Classes: [{
            Name: 'Instance',
            Superclass: '<<<ROOT>>>',
            Members: [
                member('modernCall'),
                ...(includeDeprecated ? [member('legacyCall', ['Deprecated'])] : []),
            ],
        }],
        Enums: [],
    });
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it('marks only deprecated member signatures in rich views and diffs', () => {
    const current = database(true);
    const members = current.Classes.get('Instance')!.Members;
    const legacy = members.find(member => member.Name === 'legacyCall')!;
    const modern = members.find(member => member.Name === 'modernCall')!;

    const { container } = render(<div className="diff-output">
        <DescriptorView desc={legacy} detailed />
        <DescriptorView desc={modern} detailed />
        <DescriptorView desc={current.Classes.get('Instance')!} detailed />
        <DiffView diffs={compareDatabases(database(false), current)} />
    </div>);

    const deprecated = container.querySelectorAll('span.Function.deprecated');
    expect(deprecated).toHaveLength(2);
    expect(deprecated[0].textContent).toContain('legacyCall');
    expect(deprecated[0].textContent).toContain('value');
    expect(deprecated[0].querySelector('a[href$="#legacyCall"]')).not.toBeNull();
    expect(container.querySelector('.diff-output > span.Function:not(.deprecated)')?.textContent).toContain('modernCall');
    expect(container.querySelector('span.Class.deprecated')).toBeNull();
});

it('styles tag changes according to current member deprecation', () => {
    const previous = database(true);
    previous.Classes.get('Instance')!.Members.find(member => member.Name === 'legacyCall')!.Tags = [];
    const current = database(true);
    const added = compareDatabases(previous, current);
    const removed = compareDatabases(current, previous);

    const { container, rerender } = render(<div className="diff-output"><DiffView diffs={added} /></div>);
    expect(container.querySelector('span.Function.deprecated')?.textContent).toContain('legacyCall');

    rerender(<div className="diff-output"><DiffView diffs={removed} /></div>);
    expect(container.querySelector('span.Function.deprecated')).toBeNull();
    expect(container.querySelector('a[href$="#legacyCall"]')).not.toBeNull();
});

it('keeps deprecated styling when lazy dump rows upgrade', async () => {
    const observed: Element[] = [];
    let callback: IntersectionObserverCallback | undefined;
    vi.stubGlobal('IntersectionObserver', class {
        constructor(onIntersection: IntersectionObserverCallback) { callback = onIntersection; }
        observe(element: Element) { observed.push(element); }
        unobserve() {}
        disconnect() {}
    });

    const { container } = render(<div className="diff-output"><DumpView database={database(true)} /></div>);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show hidden APIs' }));
    expect(container.querySelector('span.Function.deprecated')?.textContent).toContain('legacyCall');
    expect(container.querySelector('span.Function:not(.deprecated)')?.textContent).toContain('modernCall');

    act(() => {
        callback?.(observed.map(target => ({
            target, isIntersecting: true, boundingClientRect: target.getBoundingClientRect(),
        } as IntersectionObserverEntry)),
            {} as IntersectionObserver);
    });

    await waitFor(() => {
        const legacy = container.querySelector('span.Function.deprecated');
        expect(legacy?.querySelector('a[href$="#legacyCall"]')).not.toBeNull();
        expect(container.querySelector('span.Function:not(.deprecated) a[href$="#modernCall"]')).not.toBeNull();
    });
});
