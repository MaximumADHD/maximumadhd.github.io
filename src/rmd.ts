import type { Database } from "./apiDumpV1";
import { docsMarkdown } from "./creatorDocs";

interface MetadataEntry {
    summary?: string;
}

interface ClassMetadata extends MetadataEntry {
    members: Map<string, MetadataEntry>;
}

export interface ReflectionMetadata {
    classes: Map<string, ClassMetadata>;
}

function getProps(item: Element): MetadataEntry & { name: string } {
    const props = Array.from(item.children).find(child => child.tagName === "Properties");

    const get = (name: string) => Array.from(props?.children ?? [])
        .find(child => child.getAttribute("name") === name)?.textContent?.trim();

    const summary = get("summary");

    return {
        name: get("Name") ?? "",
        summary: summary ? docsMarkdown(summary) : undefined,
    };
}

export function parseReflectionMetadata(xml: string): ReflectionMetadata {
    const document = new DOMParser().parseFromString(xml, "application/xml");
    const root = document.documentElement;
    
    const container = Array.from(root.children).find(item =>
        item.tagName === "Item" && item.getAttribute("class") === "ReflectionMetadataClasses");

    if (root.tagName !== "roblox" || !container || document.querySelector("parsererror"))
        throw new Error("Invalid ReflectionMetadata.xml: missing ReflectionMetadataClasses.");

    const classes = new Map<string, ClassMetadata>();

    const memberTypes: Record<string, string> = {
        ReflectionMetadataProperties: "Property",
        ReflectionMetadataFunctions: "Function",
        ReflectionMetadataEvents: "Event",
        ReflectionMetadataCallbacks: "Callback",
    };

    for (const item of Array.from(container.children)) {
        if (item.getAttribute("class") !== "ReflectionMetadataClass")
            continue;

        const info = getProps(item);
        const members = new Map<string, MetadataEntry>();

        for (const group of Array.from(item.children)) {
            const type = memberTypes[group.getAttribute("class") ?? ""];
            if (!type)
                continue;

            for (const member of Array.from(group.children)) {
                if (member.getAttribute("class") !== "ReflectionMetadataMember")
                    continue;

                const entry = getProps(member);
                
                if (entry.name) {
                    members.set(`${type}:${entry.name}`, entry);
                }
            }
        }

        if (info.name) {
            classes.set(info.name, { ...info, members });
        }
    }

    return { classes };
}

export function applyReflectionMetadata(database: Database, metadata: ReflectionMetadata): void {
    for (const descriptor of database.Classes.values()) {
        const info = metadata.classes.get(descriptor.Name);
        descriptor.ReflectionSummary = info?.summary ?? null;

        for (const member of descriptor.Members) {
            const name = member.Tags.includes("Duplicate") ? member.Name.replace(/_+$/, "") : member.Name;
            const key = `${member.MemberType}:${name}`;
            let entry = info?.members.get(key);

            if (!entry && info) {
                const matches = [...info.members].filter(([candidate]) => candidate.toLowerCase() === key.toLowerCase());

                const equivalentMembers = descriptor.Members.filter(candidate =>
                    candidate.MemberType === member.MemberType && candidate.Name.toLowerCase() === name.toLowerCase());

                if (matches.length === 1 && equivalentMembers.length === 1) {
                    entry = matches[0][1];
                }
            }

            member.ReflectionSummary = entry?.summary ?? null;
        }
    }
}
