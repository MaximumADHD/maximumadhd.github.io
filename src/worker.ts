import { compareDatabases } from "./differ";
import { parseJson } from "./apiDumpV1";
import { enrichJson } from "./apiDumpV2";
import type { Database } from "./apiDumpV1";
import type { Diff } from "./differ";

export interface CompareRequest {
    oldFile: File;
    newFile: File;
    // Optional v2 dumps that enrich the matching v1 dump.
    oldV2File?: File | null;
    newV2File?: File | null;
}

export type CompareResponse =
    { ok: true; diffs: Diff[] } | { ok: false; error: string };

export interface DumpRequest {
    file: File;
    v2File?: File | null;
}

export type DumpResponse =
    { ok: true; database: Database } | { ok: false; error: string };

export async function parseFile({ file, v2File }: DumpRequest): Promise<Database> {
    const database = parseJson(await file.text(), file.name);

    if (v2File)
        enrichJson(database, await v2File.text(), file.name);

    return database;
}

export async function compareFiles({
    oldFile,
    newFile,
    oldV2File,
    newV2File,
}: CompareRequest): Promise<Diff[]> {
    const [oldDatabase, newDatabase] = await Promise.all([
        parseFile({ file: oldFile, v2File: oldV2File }),
        parseFile({ file: newFile, v2File: newV2File }),
    ]);

    return compareDatabases(oldDatabase, newDatabase);
}
