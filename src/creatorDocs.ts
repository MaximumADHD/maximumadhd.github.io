const DOCS_URL = "https://raw.githubusercontent.com/MaximumADHD/Roblox-Client-Tracker/refs/heads/roblox/api-docs/mini/en-us.json";
const ENGINE_DOCS_PATH = /\/docs\/reference\/engine\/(classes|datatypes|enums)\/([^/#?]+)(?:#(.+))?$/;

interface DocsEntry {
    documentation?: string;
    params?: { name: string, documentation: string }[] | null;
}

const PARAMETER_KEY = /^(.*)\/param\/(.+)$/;

let docs: Promise<Record<string, DocsEntry> | null> | null = null;

// Maps a creator docs reference URL to its key in the docs file.
export function docsKeyFromUrl(url: string): string | undefined {
    const match = ENGINE_DOCS_PATH.exec(url);

    if (!match)
        return undefined;

    const [, kind, name, member] = match;

    if (kind === "enums")
        return member ? enumItemDocsKey(name, member) : `@roblox/global/Enum.${name}`;

    return `@roblox/globaltype/${name}${member ? `.${member}` : ""}`;
}

export function enumItemDocsKey(enumName: string, itemName: string): string {
    return `@roblox/enum/${enumName}.${itemName}`;
}

export function memberDocsKey(className: string, memberName: string): string {
    return `@roblox/globaltype/${className}.${memberName}`;
}

// The docs file keys parameters by index, which is resolved by name through the member's params list.
export function parameterDocsKey(memberKey: string, name: string): string {
    return `${memberKey}/param/${name}`;
}

// The docs are HTML snippets, while tooltips render markdown.
export function docsMarkdown(html: string): string {
    return html
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<li>/gi, "\n* ")
        .replace(/<\/?code>/gi, "`")
        .replace(/<\/?strong>/gi, "**")
        .replace(/<\/?em>/gi, "*")
        .replace(/<[^>]+>/g, "")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, "\"")
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, "&")
        .trim();
}

// The docs file is large, so it's only downloaded once a tooltip first asks for a summary.
// Resolves to null when the docs have no summary, or undefined when the docs couldn't be loaded.
export async function fetchDocsSummary(key: string): Promise<string | null | undefined> {
    if (!docs) {
        docs = fetch(DOCS_URL)
            .then(response => response.ok ? response.json() as Promise<Record<string, DocsEntry>> : null)
            .catch(error => {
                console.warn("Could not load the creator docs:", error);
                return null;
            });
    }

    const entries = await docs;

    if (!entries)
        return undefined;

    let entry: DocsEntry | undefined = entries[key];
    const parameter = PARAMETER_KEY.exec(key);

    if (!entry && parameter) {
        const ref = entries[parameter[1]]?.params?.find(p => p.name === parameter[2])?.documentation;
        entry = ref ? entries[ref] : undefined;
    }

    const documentation = entry?.documentation;
    return documentation ? docsMarkdown(documentation) || null : null;
}
