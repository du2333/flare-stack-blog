/**
 * Whether a drag is a file drop from outside the page is decided in one place,
 * src/hooks/use-external-file-drop.ts. A drag that began in our own page (an
 * `<img>` dragged from a Moment card) carries "Files" too, so a drop zone that
 * reads `dataTransfer.files` or tests `types` for "Files" itself uploads a
 * second copy of a picture the blog already has; it happened in two features.
 * This fails when a source file outside that module does either.
 *
 *   bun run lint:file-drops
 *
 * An exception goes on the offending line, or the line above, with its reason:
 *   // file-drops:allow <why this read is not a drop zone's>
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "@typescript/typescript6";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHARED_PIECE = "src/hooks/use-external-file-drop.ts";
const ALLOW = /file-drops:allow\s+\S/;

export interface Read {
  line: number;
  what: string;
}

/** The name an expression ends in: `a.b.dataTransfer` and `dataTransfer` both give "dataTransfer". */
function lastName(node: ts.Expression): string | null {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node)) {
    return lastName(node.expression);
  }
  return null;
}

/** Reads of a drag's files or of its "Files" type in a source text, without a written exception. */
export function findFileDropReads(fileName: string, text: string): Array<Read> {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lines = text.split("\n");
  const reads: Array<Read> = [];
  const add = (node: ts.Node, what: string) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line;
    if (ALLOW.test(lines[line] ?? "") || ALLOW.test(lines[line - 1] ?? "")) {
      return;
    }
    reads.push({ line: line + 1, what });
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === "files" &&
      lastName(node.expression) === "dataTransfer"
    ) {
      add(node, "dataTransfer.files");
    } else if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      node.argumentExpression.text === "files" &&
      lastName(node.expression) === "dataTransfer"
    ) {
      add(node, 'dataTransfer["files"]');
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer &&
      lastName(node.initializer) === "dataTransfer" &&
      node.name.elements.some(
        (element) =>
          (element.propertyName ?? element.name).getText() === "files",
      )
    ) {
      add(node, "files taken out of dataTransfer");
    } else if (ts.isStringLiteralLike(node) && node.text === "Files") {
      add(node, 'the "Files" drag type');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return reads;
}

function sourceFiles(dir: string): Array<string> {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts") &&
      !/\.test\.tsx?$/.test(entry.name)
      ? [full]
      : [];
  });
}

export const MESSAGE = `lint:file-drops: a drop zone must not decide by itself whether a drag is a file drop from outside the page. A picture dragged from inside our own page carries "Files" too, so reading dataTransfer.files or testing for "Files" here uploads a second copy of a picture the blog already has.
Use \`useExternalFileDrop\` (a React drop zone) or \`externalDropFiles\` (a plain handler, such as a ProseMirror plugin) from "@/hooks/use-external-file-drop"; ${SHARED_PIECE} is the only code that may read them.
A read that is truly not a drop zone's is allowed with \`// file-drops:allow <reason>\` on that line or the line above.`;

function main() {
  const found: Array<string> = [];
  for (const file of sourceFiles(path.join(root, "src")).sort()) {
    const relative = path.relative(root, file).split(path.sep).join("/");
    if (relative === SHARED_PIECE || relative.startsWith("src/paraglide/")) {
      continue;
    }
    for (const read of findFileDropReads(
      relative,
      readFileSync(file, "utf8"),
    )) {
      found.push(`  ${relative}:${read.line}: ${read.what}`);
    }
  }
  if (found.length) {
    console.error(`${MESSAGE}\n${found.join("\n")}`);
    process.exit(1);
  }
  console.log("lint:file-drops: ok");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
