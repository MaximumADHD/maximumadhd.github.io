import { compareDatabases } from "./differ";
import { parseJson } from "./apiDumpV1";
import { enrichJson } from "./apiDumpV2";
import { applyReflectionMetadata } from "./rmd";
import type { Database, LuauType } from "./apiDumpV1";
import type { Diff } from "./differ";
import type { ReflectionMetadata } from "./rmd";

export type CompareResponse =
    { ok: true; diffs: Diff[] } | { ok: false; error: string };

export interface DumpRequest {
    file: File;
    v2File?: File | null;
    fullFile?: File | null;
    reflection?: ReflectionMetadata | null;
    legacyContentTypes?: boolean;
}

export interface CompareRequest {
    old: DumpRequest;
    new: DumpRequest;
}

export type DumpResponse =
    | { ok: true; database: Database }
    | { ok: false; error: string };

export async function parseFile({ file, v2File, fullFile, reflection, legacyContentTypes }: DumpRequest): Promise<Database> {
    const database = parseJson(await file.text(), file.name);

    if (legacyContentTypes) {
        const normalize = (type: LuauType): void => {
            if (type.Category === "DataType" && (type.Name === "Content" || type.Name === "Content?"))
                type.Name = type.Name.replace("Content", "ContentId");

            type.SubTypes.forEach(normalize);
        };

        for (const descriptor of database.Classes.values()) {
            for (const member of descriptor.Members) {
                if (member.DescriptorType === "Property") {
                    normalize(member.ValueType);
                } else {
                    member.Parameters.forEach(parameter => normalize(parameter.Type));
                    if (member.DescriptorType !== "Event")
                        normalize(member.ReturnType);
                }
            }
        }
    }

    if (fullFile) {
        const full = parseJson(await fullFile.text(), fullFile.name);

        for (const [name, descriptor] of database.Classes) {
            const members = new Map(full.Classes.get(name)?.Members.map(member => [member.Name, member]));

            for (const member of descriptor.Members) {
                const source = members.get(member.Name);

                if (member.DescriptorType === "Property" && source?.DescriptorType === "Property"
                    && member.Default === null) {
                    member.Default = source.Default;
                }
            }
        }
    }

    if (v2File)
        enrichJson(database, await v2File.text(), file.name);

    if (reflection)
        applyReflectionMetadata(database, reflection);

    return database;
}

export async function compareFiles({ old, new: newer }: CompareRequest): Promise<Diff[]> {
    const [oldDatabase, newDatabase] = await Promise.all([
        parseFile(old),
        parseFile(newer),
    ]);

    return compareDatabases(oldDatabase, newDatabase);
}
