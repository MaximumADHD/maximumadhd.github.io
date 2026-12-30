import type { Database, SecurityType } from "./apiDumpV1";
import { propertyDefault } from "./apiDumpV1";

const V2_SECURITY: Record<string, SecurityType> = {
    None: "None",
    Plugin: "PluginSecurity",
    LocalUser: "LocalUserSecurity",
    WritePlayer: "WritePlayerSecurity",
    RobloxScript: "RobloxScriptSecurity",
    RobloxEngine: "RobloxSecurity",
    NotAccessible: "NotAccessibleSecurity",
};

function maybeObject(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return null;

    return value as Record<string, unknown>;
}

// The v2 schema adds class security, simulation access and property defaults, but is missing other data v1 has.
// Valid v2 defaults take precedence; malformed or unavailable entries leave the v1 data intact.
export function enrichDatabase(database: Database, value: unknown): void {
    const classes = maybeObject(value)?.classes;

    if (!Array.isArray(classes))
        throw new Error("API dump v2 must have a classes array.");

    for (const item of classes) {
        const raw = maybeObject(item);
        const target = typeof raw?.name === "string" ? database.Classes.get(raw.name) : undefined;

        if (!raw || !target)
            continue;

        const sec = typeof raw.security === "string" ? V2_SECURITY[raw.security] : undefined;

        if (sec) {
            target.Security = sec;
            target.SecurityKnown = true;
        }

        if (!Array.isArray(raw.members))
            continue;

        const members = new Map(target.Members.map(m => [m.Name, m]));

        for (const entry of raw.members) {
            const rawMember = maybeObject(entry);
            const member = typeof rawMember?.name === "string" ? members.get(rawMember.name) : undefined;

            if (member && member.DescriptorType === rawMember?.memberType && typeof rawMember.simulationAccess === "boolean") {
                member.SimulationAccess = rawMember.simulationAccess;
            }

            const defaultValue = maybeObject(rawMember?.type)?.defaultValue;

            if (member?.DescriptorType === "Property" && rawMember?.memberType === "Property"
                && typeof defaultValue === "string") {
                const value = propertyDefault(defaultValue);

                if (value !== null)
                    member.Default = value;
            }
        }
    }
}

// A v2 dump that can't be read is skipped, leaving the v1 dump as it was.
export function enrichJson(database: Database, text: string, label: string): void {
    try {
        enrichDatabase(database, JSON.parse(text.replace(/^\uFEFF/, "")) as unknown);
    } catch (error) {
        console.warn(`Could not read the v2 dump for ${label}:`, error);
    }
}
