import { compareDatabases } from "./differ";
import { parseJson } from "./apiDumpV1";
import { enrichJson } from "./apiDumpV2";
import { applyReflectionMetadata } from "./rmd";
import type { Database } from "./apiDumpV1";
import type { Diff } from "./differ";
import type { ReflectionMetadata } from "./rmd";

export interface CompareRequest {
    oldFile: File;
    newFile: File;
    // Optional v2 dumps that enrich the matching v1 dump.
    oldV2File?: File | null;
    newV2File?: File | null;
    oldFullFile?: File | null;
    newFullFile?: File | null;
    oldReflection?: ReflectionMetadata | null;
    newReflection?: ReflectionMetadata | null;
}

export type CompareResponse =
    { ok: true; diffs: Diff[] } | { ok: false; error: string };

export interface DumpRequest {
    file: File;
    v2File?: File | null;
    fullFile?: File | null;
    reflection?: ReflectionMetadata | null;
}

export type DumpResponse =
    { ok: true; database: Database } | { ok: false; error: string };

export async function parseFile({ file, v2File, fullFile, reflection }: DumpRequest): Promise<Database> {
    const database = parseJson(await file.text(), file.name);

    if (fullFile) {
        const full = parseJson(await fullFile.text(), fullFile.name);

        for (const [name, descriptor] of database.Classes) {
            const members = new Map(full.Classes.get(name)?.Members.map(member => [member.Name, member]));

            for (const member of descriptor.Members) {
                const source = members.get(member.Name);

                if (member.DescriptorType === "Property" && source?.DescriptorType === "Property"
                    && member.Default === null)
                    member.Default = source.Default;
            }
        }
    }

    if (v2File)
        enrichJson(database, await v2File.text(), file.name);

    if (reflection)
        applyReflectionMetadata(database, reflection);

    return database;
}

export async function compareFiles({
    oldFile,
    newFile,
    oldV2File,
    newV2File,
    oldFullFile,
    newFullFile,
    oldReflection,
    newReflection,
}: CompareRequest): Promise<Diff[]> {
    const [oldDatabase, newDatabase] = await Promise.all([
        parseFile({ file: oldFile, v2File: oldV2File, fullFile: oldFullFile, reflection: oldReflection }),
        parseFile({ file: newFile, v2File: newV2File, fullFile: newFullFile, reflection: newReflection }),
    ]);

    return compareDatabases(oldDatabase, newDatabase);
}
