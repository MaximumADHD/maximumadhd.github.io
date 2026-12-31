// Where the visitor is in the archive, kept in the URL as ?year=2015#<version>.
function replaceUrl(change: (url: URL) => void): void {
    const url = new URL(window.location.href);
    change(url);
    window.history.replaceState(window.history.state, "", url);
}

export function urlYear(): number | null {
    const year = Number(new URLSearchParams(window.location.search).get("year"));
    return Number.isInteger(year) && year > 0 ? year : null;
}

export function setUrlYear(year: number): void {
    replaceUrl(url => url.searchParams.set("year", String(year)));
}

export function urlVersion(): string {
    return window.location.hash.slice(1);
}

export function selectUrlVersion(version: string): void {
    replaceUrl(url => url.hash = version);
}

export function clearUrlVersion(version?: string): void {
    if (version === undefined || urlVersion() === version) {
        replaceUrl(url => url.hash = "");
    }
}

// The year and version travel with the dump page's link, so it can link back to them.
export function dumpHref(guid: string, version: string): string {
    const year = urlYear();
    const params = new URLSearchParams(year ? { year: String(year) } : {});
    params.set("dump", guid);
    return `?${params}#${version}`;
}

export function archiveHref(): string {
    const year = urlYear();
    return year ? `?year=${year}${window.location.hash}` : "?";
}
