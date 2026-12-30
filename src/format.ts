import type {
    LuauType,
    Parameter,
    Descriptor,
    Capabilities,
    SecurityType,
    Serialization,
    DescriptorType,
    MemberDescriptor,
    PropertySecurity,
} from "./apiDumpV1";

import {
    cleanTags,
    isMember,
} from "./apiDumpV1";

import { enumItemDocsKey } from "./creatorDocs";

export const LUAU_TYPES: Record<string, string> = {
    Dictionary: "{ [string]: any }",
    User: "(number | User)",
    Map: "{ [any]: any }",
    Array: "{ any }",
    Objects: "{ Instance }",
    Instances: "{ Instance }",
    Function: "((...any) -> ...any)",
    OptionalCoordinateFrame: "CFrame?",
    CoordinateFrame: "CFrame",
    ProtectedString: "string",
    ContentId: "string",
    null: "()",
    void: "()",
    int: "number",
    int64: "number",
    float: "number",
    double: "number",
    bool: "boolean",
    Variant: "any",
};

export const DOCS_URL_BASE = "https://create.roblox.com/docs/";
export const ANCHOR_PREFIX = "Click to view full docs for ";
export const ROOT_CLASS_NAME = "<<<ROOT>>>";

export const ROOT_CLASS_DESCRIPTION =
    "`<<<ROOT>>>`\n"
    + "--\n"
    + "`<<<ROOT>>>` is the static default name used for Roblox's reflection "
    + "class descriptor, and it's also the root static entry point to the "
    + "class tree on the C++ side of things.\n\n"
    + "Its existence is confirmed by calling `object:IsA(\"<<<ROOT>>>\")` "
    + "on any `Object` or `Instance`, which will always return true.";

export function absoluteName(type: LuauType) {
    return type.Name.replaceAll("?", "");
}

export function luauType(type: LuauType): string {
    const name = absoluteName(type);
    
    if (LUAU_TYPES[name])
        return LUAU_TYPES[name];

    if (name === "Tuple")
        return type.SubTypes.length
            ? `(${type.SubTypes.map(t => luauType(t)
                .replaceAll("?", ""))
                .join(", ")
            })`
            : "...any";
    
    return type.Name;
}

export function isOptional(type: LuauType) {
    return type.Name.endsWith("?") || luauType(type).endsWith("?");
}

export function typeText(type: LuauType) {
    let text = type.Category === "Enum" ? `Enum.${type.Name}` : luauType(type);

    if (isOptional(type) && !text.endsWith("?"))
        text += "?";
    else if (!isOptional(type) && type.Name === "Function")
        text = "(...any) -> ...any";

    return text;
}

export function inQuotes(text: string) {
    if (text.length >= 2 && text.startsWith('"') && text.endsWith('"'))
        return text;
    
    return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

export function parametersText(params: Parameter[]) {
    return `(${params.map((p) => {
        let result = `${p.Name}: ${typeText(p.Type)}`;

        if (p.Default !== null && p.Type.Category !== "DataType") {
            const def = absoluteName(p.Type) === "string" 
                || p.Type.Category === "Enum"
                    ? inQuotes(p.Default)
                    : p.Default;
            
            result += ` = ${def}`;
        }

        return result;
    }).join(", ")})`;
}

export function securityText(sec: string, prefix = "🔒", displayNone = false) {
    if (!displayNone && sec === "None")
        return "";
    else if (sec == "RobloxSecurity")
        sec = "RobloxEngine";
    else
        sec = sec.replace("Security", "");

    return `{${prefix}${sec}}`;
}

export function readWriteText(sec: PropertySecurity, displayNone = false) {
    const merged = sec.Read === sec.Write;

    return [
        securityText(sec.Read, merged ? "🔒" : "🔍", displayNone),
        merged ? "" : securityText(sec.Write, "✏️", displayNone),
    ].filter(Boolean).join(" ");
}

export function capabilitiesText(caps: Capabilities, displayUndefined = false) {
    const read = [...new Set(caps.Read.filter(x => !caps.Write.includes(x)))]
        .sort().join(" | ");
    
    const write = [...new Set(caps.Write.filter(x => !caps.Read.includes(x)))]
        .sort().join(" | ");
    
    if (read || write) {
        return [
            read ? `{🚧${write ? "🔎" : ""}${read}}` : "",
            write ? `{🚧✏️${write}}` : "",
        ].filter(Boolean).join(" ");
    }

    const union = [...new Set([...caps.Read, ...caps.Write])]
        .sort().join(" | ");
    
    return union ? `{🚧${union}}` : displayUndefined ? "{🚧Undefined}" : "";
}

export function threadSafetyText(safety: string, type?: DescriptorType) {
    if (type !== undefined) {
        if (safety === "Unknown")
            return "";

        const isProperty = (type === "Property");
        const isUnsafe = (safety === "Unsafe");

        if (isProperty !== isUnsafe) {
            return "";
        }
    }

    return `{🧬${safety}}`;
}

export function simulationAccessText(access: boolean | null, diff = false): string {
    if (access)
        return "{🚀SimAccess}";

    return diff && access === false ? "{🚀None}" : "";
}

export function serializationText(
    serial: Serialization,
    diff = false,
): string {
    if (!diff && (serial.CanSave || !serial.CanLoad))
        return "";

    const index = Number(serial.CanSave) | (Number(serial.CanLoad) << 1);
    return `[${["🚫None", "💾SaveOnly", "📁LoadOnly", "💾|📁Serialized"][index]}]`;
}

export function tagsText(tags: string[]): string {
    let result = cleanTags(tags)
        .map((t) => `[${t}]`)
        .join(" ");

    return result;
}

export function linkText(name: string, url: string): string {
    return `[${name}](${url})`;
}

interface TypeValue<T extends string, V> {
    Type: T;
    Value: V;
};

export type Value =
    | TypeValue<"string", string>
    | TypeValue<"Default", string>
    | TypeValue<"number", number | bigint>
    | TypeValue<"boolean", boolean>
    | TypeValue<"Enum", string> & { EnumName: string }
    | TypeValue<"nil", null>
    | TypeValue<"Content", string | null>
    | TypeValue<"Color3", [number, number, number]> & { ShowComponents?: boolean }
    | TypeValue<"Serialization", string>
    | TypeValue<"ReadWrite", PropertySecurity>
    | TypeValue<"Security", SecurityType> & { Prefix: string }
    | TypeValue<"Capabilities", Capabilities>
    | TypeValue<"Parameters", Parameter[]>
    | TypeValue<"ThreadSafety", string>
    | TypeValue<"SimulationAccess", boolean>
    | TypeValue<"Type", LuauType>
    | TypeValue<"Tags", string[]>

const NUMBER_TYPES = new Set(["int", "int64", "float", "double", "number"]);
const INTEGER_TYPES = new Set(["int", "int64"]);
const NUMERIC_DEFAULT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function color3Hex(channels: readonly number[]): string {
    return "#" + channels.map(channel => Math.round(channel * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}

function contentDefault(value: string): Value | null {
    const match = /^\s*<Content(?:\s+name=(?:"[^"]*"|'[^']*'))?\s*>\s*(?:<uri>([^<]*)<\/uri>|<null\s*\/>|<null>\s*<\/null>)\s*<\/Content>\s*$/.exec(value);

    if (!match)
        return null;

    if (match[1] === undefined)
        return { Type: "Content", Value: null };

    const text = match[1];
    if (/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/.test(text))
        return null;

    const entities: Record<string, string> = {
        amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
    };
    let valid = true;
    const uri = text.replace(/&([^;]+);/g, (entity, name: string) => {
        if (name in entities)
            return entities[name];

        const code = name.startsWith("#x")
            ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
        if (!Number.isInteger(code) || !(code === 9 || code === 10 || code === 13
            || (code >= 0x20 && code <= 0xD7FF) || (code >= 0xE000 && code <= 0xFFFD)
            || (code >= 0x10000 && code <= 0x10FFFF))) {
            valid = false;
            return entity;
        }

        return String.fromCodePoint(code);
    });

    return valid ? { Type: "Content", Value: uri } : null;
}

export function propertyDefaultValue(value: string, type: LuauType): Value {
    const name = absoluteName(type);

    if (type.Category === "Primitive" && NUMBER_TYPES.has(name)) {
        if (INTEGER_TYPES.has(name) && /^[+-]?\d+$/.test(value)) {
            const integer = BigInt(value);

            if (integer > BigInt(Number.MAX_SAFE_INTEGER) || integer < BigInt(Number.MIN_SAFE_INTEGER)) {
                return { Type: "number", Value: integer };
            }
        }

        if (/^[+-]?inf(?:inity)?$/i.test(value))
            return { Type: "number", Value: value.startsWith("-") ? -Infinity : Infinity };

        if (NUMERIC_DEFAULT.test(value) && Number.isFinite(Number(value)))
            return { Type: "number", Value: Number(value) };

        console.warn(`Invalid numeric default for ${name}:`, value);
    } else if (type.Category === "Primitive" && (name === "bool" || name === "boolean")) {
        if (value === "true" || value === "false")
            return { Type: "boolean", Value: value === "true" };

        console.warn(`Invalid boolean default for ${name}:`, value);
    } else if (type.Category === "Enum") {
        return { Type: "Enum", EnumName: name, Value: value };
    } else if (type.Category === "Class" && value === "nullptr") {
        return { Type: "nil", Value: null };
    } else if (type.Category === "DataType" && name === "Content") {
        const content = contentDefault(value);
        if (content)
            return content;
    } else if (type.Category === "DataType" && name === "Color3") {
        const parts = value.split(",").map(part => part.trim());
        if (parts.length === 3 && parts.every(part => NUMERIC_DEFAULT.test(part))) {
            const [red, green, blue] = parts.map(Number);
            if ([red, green, blue].every(channel => Number.isFinite(channel) && channel >= 0 && channel <= 1))
                return { Type: "Color3", Value: [red, green, blue] };
        }

        console.warn("Cannot render Color3 default as hex:", value);
    }

    return { Type: "Default", Value: value };
}

export function valueText(target: Value) {
    switch (target.Type) {
        case "Default": {
            return JSON.stringify(target.Value);
        }
        case "Enum": {
            return `Enum.${target.EnumName}.${target.Value}`;
        }
        case "nil": {
            return "nil";
        }
        case "Content": {
            return target.Value === null ? "Content.none" : `Content.fromUri(${JSON.stringify(target.Value)})`;
        }
        case "Color3": {
            const hex = color3Hex(target.Value);
            return target.ShowComponents ? `${hex} (${target.Value.join(", ")})` : hex;
        }
        case "SimulationAccess": {
            return simulationAccessText(target.Value, true);
        }
        case "string":
        case "number":
        case "boolean":
        case "Serialization": {
            return String(target.Value);
        }
        case "Type": {
            return typeText(target.Value);
        }
        case "Parameters": {
            return parametersText(target.Value);
        }
        case "Security": {
            return securityText(target.Value, target.Prefix);
        }
        case "ReadWrite": {
            return readWriteText(target.Value);
        }
        case "Capabilities": {
            return capabilitiesText(target.Value);
        }
        case "ThreadSafety": {
            return threadSafetyText(target.Value);
        }
    }
}

// Old dumps give members that duplicate another member's name a trailing underscore and a Duplicate tag.
// The underscore keeps them distinct for diffing, but isn't part of the name scripts use.
export function memberName(desc: MemberDescriptor): string {
    return desc.Tags.includes("Duplicate") ? desc.Name.replace(/_+$/, "") : desc.Name;
}

export type Token =
    | TypeValue<"Tags", string[]>
    | TypeValue<"Type", LuauType>
    | TypeValue<"Parameters", Parameter[]>
    | TypeValue<"Capabilities", Capabilities>
    | TypeValue<"Text", string> & { Name: string }
    | TypeValue<"Link", string> & { Name: string; Url?: string, Description?: string, DocsKey?: string }

export function descriptorTokens(desc: Descriptor, detailed: boolean): Token[] {
    const tokens: Token[] = [
        { Type: "Text", Name: "DescriptorType", Value: desc.DescriptorType },
        { Type: "Text", Name: "symbol", Value: " " },
    ];

    let descType = desc.DescriptorType;
    let isEnum = descType === "EnumItem";
    const name = isMember(desc) ? memberName(desc) : desc.Name;

    if ("Parent" in desc) {
        let parentUrl = DOCS_URL_BASE
            + "reference/engine/"
            + (isEnum ? "enums/" : "classes/")
            + desc.Parent.Name;
        
        tokens.push({
            Type: "Link",
            Name: isEnum ? "EnumName" : "ClassName",
            Value: desc.Parent.Name,
            Url: parentUrl,
        });

        tokens.push({
            Type: "Text",
            Name: "symbol",
            Value: descType === "Function" ? ":" : ".",
        });

        // Enum doc pages are plain tables with no per-item headers to
        // anchor to, so enum item names only show their docs summary.
        if (isEnum) {
            tokens.push({
                Type: "Link",
                Name: "Name",
                Value: desc.Name,
                Description: "`Enum." + desc.Parent.Name + "." + desc.Name + "`",
                DocsKey: enumItemDocsKey(desc.Parent.Name, desc.Name),
            });
        } else {
            tokens.push({
                Name: "Name",
                Type: "Link",
                Url: parentUrl + '#' + name,
                
                Description: ANCHOR_PREFIX
                    + descType.toLowerCase()
                    + ": `"
                    + desc.Parent.Name 
                    + (descType === "Function" ? ":" : ".")
                    + name
                    + "`",
                
                Value: name,
            });
        }
    } else if (descType == "Class" || descType == "Enum") {
        tokens.push({
            Type: "Link",
            Name: "Name",
            Value: desc.Name,
            Url: DOCS_URL_BASE + "reference/engine/" + (descType === "Class" ? "classes/" : "enums/") + desc.Name,
        })
    } else {
        tokens.push({
            Type: "Text",
            Name: `Name ${descType}`,
            Value: desc.Name,
        });
    }

    if (!detailed) 
        return tokens;

    const symbol = (value: string) => tokens.push({
        Type: "Text",
        Name: "symbol",
        Value: value
    });
    
    if (desc.DescriptorType === "Class") {
        if (desc.Superclass === "<<<ROOT>>>") {
            symbol(" : ");    

            tokens.push({
                Type: "Link",
                Name: "Superclass",
                Value: desc.Superclass,
                Description: ROOT_CLASS_DESCRIPTION,
            });
        } else {
            tokens.push({
                Type: "Link",
                Name: "symbol",
                Value: " : ",
                Description: `\`${desc.Name}\` inherits the members of \`${desc.Superclass}\``,
            });

            tokens.push({
                Type: "Link",
                Name: "Superclass",
                Value: desc.Superclass,
                Url: DOCS_URL_BASE + "reference/engine/classes/" + desc.Superclass,
            });
        }
   
        symbol(" ");

        tokens.push({
            Type: "Text",
            Name: "Security",
            Value: securityText(desc.Security),
        });
    } else if (desc.DescriptorType === "EnumItem") {
        symbol(" : ");

        tokens.push({
            Type: "Text",
            Name: "Value",
            Value: String(desc.Value),
        });
    } else if (desc.DescriptorType !== "Enum") {
        if (desc.DescriptorType === "Property") {
            symbol(": ");

            tokens.push({
                Type: "Type",
                Value: desc.ValueType
            });
        } else {
            tokens.push({
                Type: "Parameters",
                Value: desc.Parameters
            });

            if (desc.DescriptorType !== "Event") {
                symbol(" -> ");
                tokens.push({ Type: "Type", Value: desc.ReturnType });
            }
        }
    }

    symbol(" ");

    if (desc.Tags.length) {
        tokens.push({ 
            Type: "Tags", 
            Value: desc.Tags 
        });
    }
    
    if (isMember(desc)) {
        symbol(" ");

        tokens.push({
            Type: "Capabilities",
            Value: desc.Capabilities
        });

        symbol(" ");

        tokens.push({
            Value: desc.DescriptorType === "Property"
                ? readWriteText(desc.Security)
                : securityText(desc.Security),

            Type: "Text",
            Name: "Security",
        });

        if (desc.DescriptorType === "Property") {
            symbol(" ");

            tokens.push({
                Type: "Text",
                Name: "Serialization",
                Value: serializationText(desc.Serialization),
            });
        }

        symbol(" ");

        tokens.push({
            Type: "Text",
            Name: "ThreadSafety",
            Value: threadSafetyText(desc.ThreadSafety, desc.DescriptorType),
        });
        
        if (desc.DescriptorType === "Function" || desc.DescriptorType === "Property") {
            symbol(" ");

            tokens.push({
                Type: "Text",
                Name: "SimulationAccess",
                Value: simulationAccessText(desc.SimulationAccess),
            });
        }
    }
    return tokens;
}

export function descriptorText(desc: Descriptor, detailed = false): string {
    let result = descriptorTokens(desc, detailed)
        .map(t => {
            switch (t.Type) {
                case "Text": {
                    return t.Value;
                }
                case "Link": {
                    return t.Value;
                }
                case "Tags": {
                    return tagsText(t.Value);
                }
                case "Type": {
                    return typeText(t.Value);
                }
                case "Parameters": {
                    return parametersText(t.Value);
                }
                case "Capabilities": {
                    return capabilitiesText(t.Value);
                }
            }
        })
        .join("")
        .replace(/ {2,}/g, " ")
        .trim();
    
    return result;
}
